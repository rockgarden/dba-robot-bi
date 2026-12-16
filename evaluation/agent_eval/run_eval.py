#!/usr/bin/env python3
"""
智能助理（Agent）批量测试评估与全链路日志采集工具。

特点：
- 仅使用 Python 3 标准库（零第三方依赖），可直接运行；
- 支持按智能助理名称（如「多数据集查询助手」）或 ID 指定目标助理，并支持可选的 `--agent-version` 固定不可变版本评估；
- 支持用户按数据集灵活配置问题清单（JSON 分组/扁平格式、纯文本按行格式、或 CLI `--question` 参数）；
- 完整模拟 Web 端真实问答链路（/api/chat/query/parse -> /api/chat/query/execute 或 /executeDecomposed -> 可选轮询 /getExecuteSummary）；
- 自动拉取每个问题的后端全链路调试追踪（GET /api/chat/query/{queryId}/debugTrace），导出结构化 JSON 与可读 Markdown 全链路日志及汇总评估报告。

示例：
  # 查看所有可用智能助理
  python3 evaluation/agent_eval/run_eval.py --list-agents --username admin --password admin

  # 使用示例问题清单批量评估「多数据集查询助手」
  python3 evaluation/agent_eval/run_eval.py \
    --base-url http://localhost:9080 \
    --username admin --password admin \
    --agent-name "多数据集查询助手" \
    --questions evaluation/agent_eval/questions.multi_dataset.example.json

  # 固定不可变配置版本 v2 进行离线回归评估
  python3 evaluation/agent_eval/run_eval.py \
    --username admin --password admin \
    --agent-name "多数据集查询助手" --agent-version 2 \
    --questions evaluation/agent_eval/questions.multi_dataset.example.json

  # 离线冒烟验证配置与报告格式（不连接服务）
  python3 evaluation/agent_eval/run_eval.py --dry-run \
    --questions evaluation/agent_eval/questions.multi_dataset.example.json
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
EVAL_DIR = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from trace_formatter import render_case_trace_markdown, summarize_debug_trace  # noqa: E402


SHORT_CIRCUIT_BIZ_STATUSES = {"NON_DATA_QUERY", "OUT_OF_SCOPE", "NEED_CLARIFICATION"}


@dataclass
class QuestionCase:
    case_id: str
    question: str
    dataset: str = ""
    dataset_id: Optional[int] = None
    tags: List[str] = field(default_factory=list)
    note: str = ""
    expected: Dict[str, Any] = field(default_factory=dict)


@dataclass
class LoadedQuestionSet:
    cases: List[QuestionCase]
    agent_id: Optional[int] = None
    agent_name: Optional[str] = None
    agent_version: Optional[int] = None
    source_path: Optional[str] = None


class SupersonicClient:
    def __init__(self, base_url: str, token: Optional[str] = None, timeout: int = 120):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.token = self._normalize_token(token)

    @staticmethod
    def _normalize_token(token: Optional[str]) -> Optional[str]:
        if not token:
            return None
        token = token.strip()
        return token if token.lower().startswith("bearer ") else f"Bearer {token}"

    def _request(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        params: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        url = f"{self.base_url}{path}"
        if params:
            filtered = {k: v for k, v in params.items() if v is not None}
            if filtered:
                url = f"{url}?{urllib.parse.urlencode(filtered)}"
        headers = {"Accept": "application/json"}
        data_bytes = None
        if payload is not None:
            headers["Content-Type"] = "application/json; charset=utf-8"
            data_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if self.token:
            headers["Authorization"] = self.token
        req = urllib.request.Request(url=url, data=data_bytes, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                body = resp.read().decode("utf-8", errors="replace")
                return json.loads(body) if body else {}
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"HTTP {e.code} {method} {path}: {body[:500]}") from e
        except urllib.error.URLError as e:
            raise RuntimeError(f"Network error {method} {path}: {e}") from e

    @staticmethod
    def _unwrap(resp: Any, action: str) -> Any:
        if isinstance(resp, dict) and "code" in resp:
            if resp.get("code") != 200:
                raise RuntimeError(f"{action} failed: {resp}")
            return resp.get("data")
        return resp

    def login(self, username: str, password: str) -> str:
        resp = self._request("POST", "/api/auth/user/login", {"name": username, "password": password})
        data = self._unwrap(resp, "login")
        if not data:
            raise RuntimeError(f"login returned empty token: {resp}")
        self.token = self._normalize_token(str(data))
        return self.token or ""

    def get_agents(self) -> List[Dict[str, Any]]:
        resp = self._request("GET", "/api/chat/agent/getAgentList")
        data = self._unwrap(resp, "getAgentList")
        return data if isinstance(data, list) else []

    def get_agent_versions(self, agent_id: int) -> List[Dict[str, Any]]:
        resp = self._request("GET", "/api/chat/agent/versions", params={"agentId": agent_id})
        data = self._unwrap(resp, "listVersions")
        return data if isinstance(data, list) else []

    def create_chat(self, chat_name: str, agent_id: int) -> int:
        resp = self._request(
            "POST",
            "/api/chat/manage/save",
            params={"chatName": chat_name, "agentId": agent_id},
        )
        data = self._unwrap(resp, "createChat")
        if data is None:
            raise RuntimeError(f"createChat returned null chatId: {resp}")
        return int(data)

    def delete_chat(self, chat_id: int) -> None:
        try:
            self._request("POST", "/api/chat/manage/delete", params={"chatId": chat_id})
        except Exception:
            pass

    def parse(
        self,
        agent_id: int,
        chat_id: int,
        query_text: str,
        agent_version: Optional[int] = None,
        dataset_id: Optional[int] = None,
    ) -> Tuple[Dict[str, Any], int]:
        payload: Dict[str, Any] = {
            "agentId": agent_id,
            "chatId": chat_id,
            "queryText": query_text,
        }
        if agent_version is not None:
            payload["agentVersion"] = agent_version
        if dataset_id is not None:
            payload["dataSetId"] = dataset_id
        start = time.monotonic()
        resp = self._request("POST", "/api/chat/query/parse", payload)
        cost_ms = int((time.monotonic() - start) * 1000)
        data = self._unwrap(resp, "parse")
        return (data if isinstance(data, dict) else {}), cost_ms

    def execute(
        self,
        agent_id: int,
        chat_id: int,
        query_id: int,
        parse_id: int,
        query_text: str,
        agent_version: Optional[int] = None,
        streaming_result: bool = False,
    ) -> Tuple[Dict[str, Any], int]:
        payload: Dict[str, Any] = {
            "agentId": agent_id,
            "chatId": chat_id,
            "queryId": query_id,
            "parseId": parse_id,
            "queryText": query_text,
            "streamingResult": streaming_result,
        }
        if agent_version is not None:
            payload["agentVersion"] = agent_version
        start = time.monotonic()
        resp = self._request("POST", "/api/chat/query/execute", payload)
        cost_ms = int((time.monotonic() - start) * 1000)
        data = self._unwrap(resp, "execute")
        return (data if isinstance(data, dict) else {}), cost_ms

    def execute_decomposed(
        self,
        agent_id: int,
        chat_id: int,
        query_id: int,
        query_text: str,
        agent_version: Optional[int] = None,
    ) -> Tuple[Dict[str, Any], int]:
        payload: Dict[str, Any] = {
            "agentId": agent_id,
            "chatId": chat_id,
            "queryId": query_id,
            "queryText": query_text,
        }
        if agent_version is not None:
            payload["agentVersion"] = agent_version
        start = time.monotonic()
        resp = self._request("POST", "/api/chat/query/executeDecomposed", payload)
        cost_ms = int((time.monotonic() - start) * 1000)
        data = self._unwrap(resp, "executeDecomposed")
        return (data if isinstance(data, dict) else {}), cost_ms

    def get_execute_summary(self, query_id: int) -> Dict[str, Any]:
        resp = self._request("POST", "/api/chat/query/getExecuteSummary", {"queryId": query_id})
        data = self._unwrap(resp, "getExecuteSummary")
        return data if isinstance(data, dict) else {}

    def get_debug_trace(self, query_id: int) -> Dict[str, Any]:
        resp = self._request("GET", f"/api/chat/query/{query_id}/debugTrace")
        data = self._unwrap(resp, "getDebugTrace")
        return data if isinstance(data, dict) else {}


def read_default_base_url() -> str:
    config_yaml = EVAL_DIR / "config" / "config.yaml"
    if config_yaml.exists():
        for raw_line in config_yaml.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if line.startswith("url:"):
                val = line.split(":", 1)[1].strip().strip('"').strip("'")
                if val:
                    return val
    return "http://localhost:9080"


def is_agent_debug_enabled(agent: Dict[str, Any]) -> bool:
    """与后端 Agent.isDebugEnabled() 保持完全一致的判定逻辑。"""
    visual = agent.get("visualConfig")
    if isinstance(visual, str) and visual.strip():
        try:
            visual = json.loads(visual)
        except Exception:
            visual = None
    if isinstance(visual, dict) and visual.get("enableSimpleMode") is True:
        return False

    tool_cfg = agent.get("toolConfig")
    tool_map = None
    if isinstance(tool_cfg, str) and tool_cfg.strip():
        try:
            tool_map = json.loads(tool_cfg)
        except Exception:
            tool_map = None
    elif isinstance(tool_cfg, dict):
        tool_map = tool_cfg

    if isinstance(tool_map, dict) and tool_map.get("simpleMode") is True:
        return False
    if isinstance(visual, dict) and visual.get("showDebugInfo") is not None:
        return bool(visual.get("showDebugInfo"))
    if isinstance(tool_map, dict) and isinstance(tool_map.get("debugMode"), bool):
        return bool(tool_map.get("debugMode"))
    return True


def resolve_agent(
    agents: List[Dict[str, Any]],
    agent_id: Optional[int],
    agent_name: Optional[str],
) -> Dict[str, Any]:
    if agent_id is not None:
        for a in agents:
            if a.get("id") == agent_id:
                return a
        raise RuntimeError(f"未找到 ID={agent_id} 的智能助理，可使用 --list-agents 查看可用列表。")

    if agent_name:
        target = agent_name.strip()
        exact = [a for a in agents if str(a.get("name") or "").strip() == target]
        if len(exact) == 1:
            return exact[0]
        if len(exact) > 1:
            ids = [a.get("id") for a in exact]
            raise RuntimeError(f"存在多个名为「{target}」的智能助理（IDs={ids}），请改用 --agent-id 指定。")
        fuzzy = [a for a in agents if target.lower() in str(a.get("name") or "").lower()]
        if len(fuzzy) == 1:
            return fuzzy[0]
        if len(fuzzy) > 1:
            names = [f"{a.get('id')}:{a.get('name')}" for a in fuzzy]
            raise RuntimeError(f"模糊匹配到多个智能助理（{', '.join(names)}），请精确指定 --agent-name 或 --agent-id。")
        available = [f"{a.get('id')}:{a.get('name')}" for a in agents]
        raise RuntimeError(f"未找到名为「{target}」的智能助理。当前可用：{', '.join(available) or '无'}")

    raise RuntimeError("必须通过 --agent-id / --agent-name 或问题清单配置指定目标智能助理。")


def _normalize_case_item(
    raw: Any,
    index: int,
    default_dataset: str = "",
    default_dataset_id: Optional[int] = None,
) -> QuestionCase:
    if isinstance(raw, str):
        q = raw.strip()
        if not q:
            raise ValueError(f"第 {index} 条问题不能为空字符串")
        return QuestionCase(
            case_id=f"Q{index:03d}",
            question=q,
            dataset=default_dataset,
            dataset_id=default_dataset_id,
        )
    if not isinstance(raw, dict):
        raise ValueError(f"第 {index} 条问题格式非法，需为字符串或对象：{raw!r}")
    q = str(raw.get("question") or raw.get("query") or raw.get("queryText") or "").strip()
    if not q:
        raise ValueError(f"第 {index} 条问题缺少 question 字段：{raw!r}")
    cid = str(raw.get("id") or raw.get("case_id") or f"Q{index:03d}").strip()
    dataset = str(raw.get("dataset") or raw.get("datasetName") or default_dataset or "").strip()
    raw_ds_id = raw.get("dataSetId", raw.get("datasetId", raw.get("dataset_id", default_dataset_id)))
    ds_id = int(raw_ds_id) if raw_ds_id is not None and str(raw_ds_id).strip() != "" else None
    tags = [str(t).strip() for t in (raw.get("tags") or []) if str(t).strip()]
    note = str(raw.get("note") or raw.get("description") or "").strip()
    expected = raw.get("expected") if isinstance(raw.get("expected"), dict) else {}
    return QuestionCase(
        case_id=cid,
        question=q,
        dataset=dataset,
        dataset_id=ds_id,
        tags=tags,
        note=note,
        expected=expected,
    )


def load_question_set(
    questions_path: Optional[str],
    inline_questions: Optional[List[str]] = None,
) -> LoadedQuestionSet:
    cases: List[QuestionCase] = []
    agent_id: Optional[int] = None
    agent_name: Optional[str] = None
    agent_version: Optional[int] = None

    if questions_path:
        path = Path(questions_path)
        if not path.exists():
            raise FileNotFoundError(f"问题清单文件不存在: {path}")
        raw_text = path.read_text(encoding="utf-8")
        suffix = path.suffix.lower()
        if suffix == ".json":
            data = json.loads(raw_text)
            if isinstance(data, list):
                for idx, item in enumerate(data, start=1):
                    cases.append(_normalize_case_item(item, idx))
            elif isinstance(data, dict):
                if data.get("agentId") is not None:
                    agent_id = int(data["agentId"])
                if data.get("agentName"):
                    agent_name = str(data["agentName"]).strip()
                if data.get("agentVersion") is not None:
                    agent_version = int(data["agentVersion"])

                seq = 1
                if isinstance(data.get("datasets"), list):
                    for group in data["datasets"]:
                        if not isinstance(group, dict):
                            continue
                        ds_name = str(group.get("dataset") or group.get("name") or "").strip()
                        raw_ds_id = group.get("dataSetId", group.get("datasetId"))
                        ds_id = int(raw_ds_id) if raw_ds_id is not None else None
                        for item in group.get("questions") or []:
                            cases.append(_normalize_case_item(item, seq, ds_name, ds_id))
                            seq += 1
                if isinstance(data.get("questions"), list):
                    for item in data["questions"]:
                        cases.append(_normalize_case_item(item, seq))
                        seq += 1
            else:
                raise ValueError("JSON 问题清单根节点必须为对象或数组")
        else:
            current_dataset = ""
            seq = 1
            for raw_line in raw_text.splitlines():
                line = raw_line.strip()
                if not line or line.startswith("//"):
                    continue
                if line.startswith("#"):
                    header = line.lstrip("#").strip()
                    if header:
                        current_dataset = header
                    continue
                if line.startswith("- ") or line.startswith("* "):
                    line = line[2:].strip()
                if not line:
                    continue
                cases.append(_normalize_case_item(line, seq, default_dataset=current_dataset))
                seq += 1

    if inline_questions:
        seq = len(cases) + 1
        for q in inline_questions:
            if q and q.strip():
                cases.append(_normalize_case_item(q.strip(), seq))
                seq += 1

    if not cases:
        raise ValueError("问题清单为空，请通过 --questions 或 --question 提供至少一个测试问题。")

    # 确保 case_id 唯一且文件系统安全（禁止路径穿越或点号前缀）
    seen: Dict[str, int] = {}
    for c in cases:
        safe_id = re.sub(r"[^A-Za-z0-9_-]+", "_", c.case_id).strip("_-") or "Q"
        if safe_id in seen:
            seen[safe_id] += 1
            c.case_id = f"{safe_id}_{seen[safe_id]}"
        else:
            seen[safe_id] = 1
            c.case_id = safe_id

    return LoadedQuestionSet(
        cases=cases,
        agent_id=agent_id,
        agent_name=agent_name,
        agent_version=agent_version,
        source_path=questions_path,
    )


def _is_short_circuit(parse_resp: Dict[str, Any]) -> bool:
    if parse_resp.get("shortCircuited") is True:
        return True
    biz = str(parse_resp.get("bizStatus") or "NONE").upper()
    if biz in ("NON_DATA_QUERY", "OUT_OF_SCOPE"):
        return True
    if biz == "NEED_CLARIFICATION":
        clar = parse_resp.get("clarification")
        if isinstance(clar, dict) and str(clar.get("question") or "").strip():
            return True
    return False


def _extract_matched_datasets(
    parse_resp: Dict[str, Any],
    execute_resp: Optional[Dict[str, Any]],
) -> Tuple[List[str], List[int]]:
    names: List[str] = []
    ids: List[int] = []

    def add_ds(ds_id: Any, ds_name: Any) -> None:
        if ds_id is not None:
            try:
                val = int(ds_id)
                if val not in ids:
                    ids.append(val)
            except Exception:
                pass
        if ds_name:
            name_str = str(ds_name).strip()
            if name_str and name_str not in names:
                names.append(name_str)

    for p in parse_resp.get("selectedParses") or []:
        if isinstance(p, dict):
            ds_obj = p.get("dataSet") if isinstance(p.get("dataSet"), dict) else {}
            add_ds(p.get("dataSetId") or ds_obj.get("id"), ds_obj.get("name"))

    for grp in parse_resp.get("subQuestionGroups") or []:
        if isinstance(grp, dict):
            add_ds(grp.get("dataSetId"), grp.get("dataSetName"))
            for cand in grp.get("candidateParses") or []:
                if isinstance(cand, dict):
                    cand_ds = cand.get("dataSet") if isinstance(cand.get("dataSet"), dict) else {}
                    add_ds(cand.get("dataSetId") or cand_ds.get("id"), cand_ds.get("name"))

    if isinstance(execute_resp, dict):
        ctx = execute_resp.get("chatContext") if isinstance(execute_resp.get("chatContext"), dict) else {}
        ds_obj = ctx.get("dataSet") if isinstance(ctx.get("dataSet"), dict) else {}
        add_ds(
            execute_resp.get("subQuestionDataSetId") or ctx.get("dataSetId") or ds_obj.get("id"),
            ds_obj.get("name"),
        )
        for rel in execute_resp.get("relatedResults") or []:
            if isinstance(rel, dict):
                rel_ctx = rel.get("chatContext") if isinstance(rel.get("chatContext"), dict) else {}
                rel_ds = rel_ctx.get("dataSet") if isinstance(rel_ctx.get("dataSet"), dict) else {}
                add_ds(
                    rel.get("subQuestionDataSetId") or rel_ctx.get("dataSetId") or rel_ds.get("id"),
                    rel_ds.get("name"),
                )

    return names, ids


def _extract_sub_results(
    execute_resp: Optional[Dict[str, Any]],
    decomposed: bool = False,
) -> List[Dict[str, Any]]:
    """提取拆解执行的全部子问题结果（包含 primary 主结果与 relatedResults）。"""
    if not isinstance(execute_resp, dict):
        return []
    related = [r for r in (execute_resp.get("relatedResults") or []) if isinstance(r, dict)]
    include_primary = decomposed or bool(related) or execute_resp.get("subQuestionId") is not None
    if not include_primary:
        return []

    raw_items: List[Dict[str, Any]] = []
    # 当 execute_resp 本身代表第一个子问题结果（后端 executeSubQuestionGroups 返回 primary + relatedResults）时纳入统计
    if (
        execute_resp.get("subQuestionId") is not None
        or execute_resp.get("querySql")
        or isinstance(execute_resp.get("queryResults"), list)
        or not related
    ):
        raw_items.append(execute_resp)
    raw_items.extend(related)

    sub_list: List[Dict[str, Any]] = []
    for item in raw_items:
        rows = item.get("queryResults") if isinstance(item.get("queryResults"), list) else []
        sub_list.append(
            {
                "sub_question_id": item.get("subQuestionId"),
                "sub_question_text": item.get("subQuestionText"),
                "dataset_id": item.get("subQuestionDataSetId"),
                "query_mode": item.get("queryMode"),
                "query_state": item.get("queryState"),
                "query_sql": item.get("querySql"),
                "row_count": len(rows),
                "error_msg": item.get("errorMsg"),
            }
        )
    sub_list.sort(key=lambda x: (x["sub_question_id"] is None, x["sub_question_id"] or 0))
    return sub_list


def evaluate_case_outcome(case: QuestionCase, record: Dict[str, Any]) -> Tuple[bool, List[str]]:
    """根据默认健康基线及用户可选的 expected 断言判定用例是否通过。"""
    failures: List[str] = []
    expected = case.expected or {}

    if record.get("error"):
        failures.append(f"调用异常: {record['error']}")
        return False, failures

    short_circuited = bool(record.get("short_circuited"))
    parse_state = str(record.get("parse_state") or "")
    query_state = str(record.get("query_state") or "")
    biz_status = str(record.get("biz_status") or "NONE")
    query_mode = str(record.get("query_mode") or "")
    decomposed = bool(record.get("decomposed"))
    decomposition_status = str(record.get("decomposition_status") or "")
    row_count = int(record.get("row_count") or 0)
    trace_status = str(record.get("trace_status") or "")
    allow_trace_failed = bool(expected.get("allow_trace_failed"))

    # 1. 状态与健康基线检查
    exp_state_raw = expected.get("query_state")
    exp_biz_raw = expected.get("biz_status")
    expect_short_circuit = (
        (exp_state_raw is not None and str(exp_state_raw).upper() == "SHORT_CIRCUIT")
        or (exp_state_raw is None and exp_biz_raw is not None and str(exp_biz_raw).upper() in SHORT_CIRCUIT_BIZ_STATUSES)
    )

    if expect_short_circuit:
        if not short_circuited:
            failures.append(
                f"期望触发前置短路拦截，实际未拦截 (bizStatus={biz_status}, queryState={query_state or 'NONE'})"
            )
    else:
        target_state = str(exp_state_raw).upper() if exp_state_raw else "SUCCESS"
        if short_circuited:
            failures.append(
                f"触发了非预期的前置拦截短路: bizStatus={biz_status}（若预期拦截请配置 expected.query_state=\"SHORT_CIRCUIT\"）"
            )
        else:
            if target_state == "SUCCESS" and parse_state and parse_state.upper() != "COMPLETED":
                failures.append(f"解析未完成: parseState={parse_state}")
            if query_state.upper() != target_state:
                err = record.get("execute_error_msg") or ""
                if not query_state and not (record.get("parse_response") or {}).get("selectedParses") and not decomposed:
                    failures.append(f"期望 queryState={target_state}，但 parse 未产出可执行候选（selectedParses 为空）")
                else:
                    failures.append(
                        f"期望 queryState={target_state}，实际={query_state or 'NONE'}" + (f" ({err})" if err else "")
                    )
            if target_state == "SUCCESS" and decomposed:
                if decomposition_status.upper() == "PARTIAL":
                    failed_subs = [
                        f"#{s.get('sub_question_id')}:{s.get('query_state') or 'NONE'}"
                        for s in (record.get("sub_results") or [])
                        if str(s.get("query_state") or "").upper() != "SUCCESS"
                    ]
                    detail = f"（失败子问题: {', '.join(failed_subs)}）" if failed_subs else ""
                    failures.append(f"多数据集拆解仅部分成功: decompositionStatus=PARTIAL{detail}")
            if target_state == "SUCCESS" and not allow_trace_failed and trace_status.upper() == "FAILED":
                failures.append(
                    f"全链路调试日志存在失败节点: {', '.join(record.get('trace_failed_nodes') or ['FAILED'])}"
                )

    # 2. 可选精细断言
    if "biz_status" in expected and expected["biz_status"] is not None:
        exp_biz = str(expected["biz_status"]).upper()
        if biz_status.upper() != exp_biz:
            failures.append(f"期望 bizStatus={exp_biz}，实际={biz_status}")

    if "query_mode" in expected and expected["query_mode"]:
        exp_mode = str(expected["query_mode"]).upper()
        if query_mode.upper() != exp_mode:
            failures.append(f"期望 queryMode={exp_mode}，实际={query_mode or 'NONE'}")

    if "decomposed" in expected and expected["decomposed"] is not None:
        exp_dec = bool(expected["decomposed"])
        if decomposed != exp_dec:
            failures.append(f"期望 decomposed={exp_dec}，实际={decomposed}")

    if "dataset_id" in expected and expected["dataset_id"] is not None:
        exp_ds_id = int(expected["dataset_id"])
        matched_ids = record.get("matched_dataset_ids") or []
        if exp_ds_id not in matched_ids:
            failures.append(f"期望命中数据集 ID={exp_ds_id}，实际命中={matched_ids}")

    if "dataset_contains" in expected and expected["dataset_contains"]:
        kw = str(expected["dataset_contains"]).lower()
        matched_names = [str(n).lower() for n in (record.get("matched_datasets") or [])]
        if not any(kw in n for n in matched_names):
            failures.append(f"期望命中数据集名称包含「{expected['dataset_contains']}」，实际={record.get('matched_datasets')}")

    if "min_rows" in expected and expected["min_rows"] is not None:
        if row_count < int(expected["min_rows"]):
            failures.append(f"期望返回行数 >= {expected['min_rows']}，实际={row_count}")

    if "max_rows" in expected and expected["max_rows"] is not None:
        if row_count > int(expected["max_rows"]):
            failures.append(f"期望返回行数 <= {expected['max_rows']}，实际={row_count}")

    if expected.get("sql_contains"):
        all_sqls = [str(record.get("query_sql") or "")]
        for sub in record.get("sub_results") or []:
            if sub.get("query_sql"):
                all_sqls.append(str(sub["query_sql"]))
        combined_sql = "\n".join(all_sqls).lower()
        for kw in expected["sql_contains"]:
            if str(kw).lower() not in combined_sql:
                failures.append(f"期望生成 SQL 包含「{kw}」，实际未命中")

    if expected.get("text_contains"):
        combined_text = "\n".join(
            str(x)
            for x in (
                record.get("text_summary") or "",
                record.get("text_result") or "",
                (record.get("parse_response") or {}).get("agentIntro") or "",
                (record.get("parse_response") or {}).get("dataScopeIntro") or "",
            )
            if x
        ).lower()
        for kw in expected["text_contains"]:
            if str(kw).lower() not in combined_text:
                failures.append(f"期望文本回复包含「{kw}」，实际未命中")

    return len(failures) == 0, failures


def _build_dry_run_result(
    case: QuestionCase,
    agent_id: int,
    agent_name: str,
    agent_version: Optional[int],
    idx: int,
) -> Dict[str, Any]:
    query_id = 900000 + idx
    chat_id = 800000 + idx
    ds_name = case.dataset or "示例数据集"
    ds_id = case.dataset_id or 1
    fake_sql = f"SELECT * FROM demo_table /* {case.question} */ LIMIT 10"
    parse_resp = {
        "queryId": query_id,
        "state": "COMPLETED",
        "bizStatus": "NONE",
        "shortCircuited": False,
        "selectedParses": [
            {
                "id": 1,
                "dataSetId": ds_id,
                "dataSet": {"id": ds_id, "name": ds_name},
                "queryMode": "LLM_S2SQL",
                "sqlInfo": {"parsedS2SQL": fake_sql, "correctedS2SQL": fake_sql, "querySQL": fake_sql},
            }
        ],
        "subQuestionGroups": [],
    }
    execute_resp = {
        "queryId": query_id,
        "queryMode": "LLM_S2SQL",
        "querySql": fake_sql,
        "queryState": "SUCCESS",
        "queryColumns": [{"name": "dimension"}, {"name": "metric"}],
        "queryResults": [{"dimension": "sample", "metric": 100}],
        "textSummary": f"[DRY-RUN] 已模拟执行问题：{case.question}",
        "interpretStreaming": False,
    }
    debug_trace = {
        "queryId": query_id,
        "agentId": agent_id,
        "queryText": case.question,
        "totalCostMs": 320,
        "status": "SUCCESS",
        "phases": [
            {
                "id": f"parse-{idx}",
                "stage": "PARSE",
                "name": "问答解析",
                "kind": "PHASE",
                "status": "SUCCESS",
                "costMs": 200,
                "summary": "解析完成（dry-run 模拟）",
                "attrs": {"agentId": agent_id, "agentVersion": agent_version or 1, "queryText": case.question},
                "children": [
                    {
                        "id": f"mapper-{idx}",
                        "stage": "SCHEMA_MAP",
                        "name": "Schema 映射",
                        "kind": "RULE",
                        "status": "SUCCESS",
                        "costMs": 35,
                        "summary": f"命中数据集 {ds_name}",
                    },
                    {
                        "id": f"nl2sql-{idx}",
                        "stage": "NL2SQL",
                        "name": "LLM SQL 生成",
                        "kind": "LLM",
                        "status": "SUCCESS",
                        "costMs": 165,
                        "summary": "生成候选 S2SQL",
                        "artifacts": [{"title": "Generated S2SQL", "type": "sql", "data": fake_sql}],
                    },
                ],
            },
            {
                "id": f"exec-{idx}",
                "stage": "EXECUTE",
                "name": "查询执行",
                "kind": "PHASE",
                "status": "SUCCESS",
                "costMs": 120,
                "summary": "执行成功，返回 1 行",
                "children": [
                    {
                        "id": f"sql-{idx}",
                        "stage": "SQL_EXECUTE",
                        "name": "物理 SQL 执行",
                        "kind": "SQL",
                        "status": "SUCCESS",
                        "costMs": 120,
                        "summary": "返回 1 行",
                        "artifacts": [{"title": "Physical SQL", "type": "sql", "data": fake_sql}],
                    }
                ],
            },
        ],
    }
    return _assemble_case_record(
        case=case,
        agent_id=agent_id,
        agent_name=agent_name,
        agent_version=agent_version,
        chat_id=chat_id,
        parse_resp=parse_resp,
        execute_resp=execute_resp,
        debug_trace=debug_trace,
        parse_ms=200,
        execute_ms=120,
        trace_warning=None,
        error=None,
    )


def _assemble_case_record(
    case: QuestionCase,
    agent_id: int,
    agent_name: str,
    agent_version: Optional[int],
    chat_id: Optional[int],
    parse_resp: Optional[Dict[str, Any]],
    execute_resp: Optional[Dict[str, Any]],
    debug_trace: Optional[Dict[str, Any]],
    parse_ms: int,
    execute_ms: int,
    trace_warning: Optional[str],
    error: Optional[str],
) -> Dict[str, Any]:
    parse_resp = parse_resp or {}
    short_circuited = _is_short_circuit(parse_resp) if parse_resp else False
    sub_groups = parse_resp.get("subQuestionGroups") or []
    decomposed = len(sub_groups) > 0
    matched_names, matched_ids = _extract_matched_datasets(parse_resp, execute_resp)
    sub_results = _extract_sub_results(execute_resp, decomposed=decomposed)

    rows: List[Any] = []
    if isinstance(execute_resp, dict):
        if isinstance(execute_resp.get("queryResults"), list):
            rows.extend(execute_resp["queryResults"])
        for rel in execute_resp.get("relatedResults") or []:
            if isinstance(rel, dict) and isinstance(rel.get("queryResults"), list):
                rows.extend(rel["queryResults"])

    query_mode = None
    if isinstance(execute_resp, dict) and execute_resp.get("queryMode"):
        query_mode = execute_resp.get("queryMode")
    elif parse_resp.get("selectedParses"):
        first_parse = parse_resp["selectedParses"][0]
        if isinstance(first_parse, dict):
            query_mode = first_parse.get("queryMode")

    query_sql = None
    if isinstance(execute_resp, dict) and execute_resp.get("querySql"):
        query_sql = execute_resp.get("querySql")
    elif parse_resp.get("selectedParses"):
        first_parse = parse_resp["selectedParses"][0]
        if isinstance(first_parse, dict):
            sql_info = first_parse.get("sqlInfo") or {}
            if isinstance(sql_info, dict):
                query_sql = sql_info.get("querySQL") or sql_info.get("correctedS2SQL") or sql_info.get("parsedS2SQL")

    trace_stats = summarize_debug_trace(debug_trace)

    record: Dict[str, Any] = {
        "case_id": case.case_id,
        "dataset": case.dataset,
        "dataset_id": case.dataset_id,
        "tags": case.tags,
        "note": case.note,
        "question": case.question,
        "expected": case.expected,
        "agent_id": agent_id,
        "agent_name": agent_name,
        "agent_version": agent_version,
        "chat_id": chat_id,
        "query_id": parse_resp.get("queryId"),
        "parse_state": parse_resp.get("state"),
        "biz_status": parse_resp.get("bizStatus"),
        "detected_biz_status": parse_resp.get("detectedBizStatus"),
        "short_circuited": short_circuited,
        "decomposed": decomposed,
        "decomposition_status": (execute_resp or {}).get("decompositionStatus")
        if isinstance(execute_resp, dict)
        else parse_resp.get("decompositionStatus"),
        "sub_question_count": len(sub_groups),
        "query_mode": query_mode,
        "query_state": (execute_resp or {}).get("queryState") if isinstance(execute_resp, dict) else None,
        "execute_error_msg": (execute_resp or {}).get("errorMsg") if isinstance(execute_resp, dict) else None,
        "matched_datasets": matched_names,
        "matched_dataset_ids": matched_ids,
        "query_sql": query_sql,
        "row_count": len(rows),
        "sample_rows": rows[:5],
        "sub_results": sub_results,
        "text_summary": (execute_resp or {}).get("textSummary") if isinstance(execute_resp, dict) else None,
        "text_result": (execute_resp or {}).get("textResult") if isinstance(execute_resp, dict) else None,
        "interpret_status": (execute_resp or {}).get("interpretStatus") if isinstance(execute_resp, dict) else None,
        "parse_ms": parse_ms,
        "execute_ms": execute_ms,
        "total_ms": parse_ms + execute_ms,
        "trace_status": trace_stats.overall_status,
        "trace_total_cost_ms": trace_stats.total_cost_ms,
        "trace_phase_count": trace_stats.phase_count,
        "trace_node_count": trace_stats.node_count,
        "trace_llm_calls": trace_stats.llm_call_count,
        "trace_llm_cost_ms": trace_stats.llm_cost_ms,
        "trace_failed_nodes": trace_stats.failed_nodes,
        "trace_fallback_nodes": trace_stats.fallback_nodes,
        "trace_intercepted_nodes": trace_stats.intercepted_nodes,
        "trace_stages": trace_stats.stages,
        "trace_warning": trace_warning,
        "error": error,
        "parse_response": parse_resp,
        "execute_response": execute_resp,
        "debug_trace": debug_trace,
    }
    passed, failures = evaluate_case_outcome(case, record)
    record["passed"] = passed
    record["failures"] = failures
    return record


def run_single_case(
    client: SupersonicClient,
    case: QuestionCase,
    agent_id: int,
    agent_name: str,
    agent_version: Optional[int],
    shared_chat_id: Optional[int],
    keep_chat: bool,
    wait_summary: bool,
    summary_poll_max: int,
    debug_enabled_hint: bool,
) -> Dict[str, Any]:
    chat_id = shared_chat_id
    created_temp_chat = False
    parse_resp: Optional[Dict[str, Any]] = None
    execute_resp: Optional[Dict[str, Any]] = None
    debug_trace: Optional[Dict[str, Any]] = None
    parse_ms = 0
    execute_ms = 0
    trace_warning: Optional[str] = None
    error: Optional[str] = None

    try:
        if chat_id is None:
            chat_id = client.create_chat(f"eval-{case.case_id}-{int(time.time())}", agent_id)
            created_temp_chat = True

        parse_resp, parse_ms = client.parse(
            agent_id=agent_id,
            chat_id=chat_id,
            query_text=case.question,
            agent_version=agent_version,
            dataset_id=case.dataset_id,
        )
        query_id = parse_resp.get("queryId")

        if not _is_short_circuit(parse_resp):
            sub_groups = parse_resp.get("subQuestionGroups") or []
            selected_parses = parse_resp.get("selectedParses") or []
            if sub_groups and query_id is not None:
                execute_resp, execute_ms = client.execute_decomposed(
                    agent_id=agent_id,
                    chat_id=chat_id,
                    query_id=int(query_id),
                    query_text=case.question,
                    agent_version=agent_version,
                )
            elif selected_parses and query_id is not None:
                first_parse = selected_parses[0]
                parse_id = int(first_parse.get("id") or 1)
                execute_resp, execute_ms = client.execute(
                    agent_id=agent_id,
                    chat_id=chat_id,
                    query_id=int(query_id),
                    parse_id=parse_id,
                    query_text=case.question,
                    agent_version=agent_version,
                    streaming_result=False,
                )

            if (
                wait_summary
                and query_id is not None
                and isinstance(execute_resp, dict)
                and execute_resp.get("interpretStreaming") is True
            ):
                for _ in range(summary_poll_max):
                    time.sleep(1.0)
                    summary_payload = client.get_execute_summary(int(query_id))
                    if not summary_payload:
                        break
                    if summary_payload.get("textSummary") is not None:
                        execute_resp["textSummary"] = summary_payload.get("textSummary")
                    if summary_payload.get("interpretStatus") is not None:
                        execute_resp["interpretStatus"] = summary_payload.get("interpretStatus")
                    if summary_payload.get("interpretWarning") is not None:
                        execute_resp["interpretWarning"] = summary_payload.get("interpretWarning")
                    if summary_payload.get("interpretStreaming") is False:
                        execute_resp["interpretStreaming"] = False
                        break

        if query_id is not None:
            try:
                debug_trace = client.get_debug_trace(int(query_id))
                if not (debug_trace.get("phases") or []):
                    if not debug_enabled_hint:
                        trace_warning = "目标智能助理未开启调试模式（或已开启极简模式），后端未记录全链路 Trace。"
                    else:
                        trace_warning = "后端返回的 debugTrace phases 为空。"
            except Exception as te:
                trace_warning = f"获取 debugTrace 失败: {te}"
        else:
            trace_warning = "parse 响应缺少 queryId，无法获取 debugTrace。"
    except Exception as exc:
        error = str(exc)
    finally:
        if created_temp_chat and chat_id is not None and not keep_chat:
            client.delete_chat(chat_id)

    return _assemble_case_record(
        case=case,
        agent_id=agent_id,
        agent_name=agent_name,
        agent_version=agent_version,
        chat_id=chat_id,
        parse_resp=parse_resp,
        execute_resp=execute_resp,
        debug_trace=debug_trace,
        parse_ms=parse_ms,
        execute_ms=execute_ms,
        trace_warning=trace_warning,
        error=error,
    )


def _percentile(values: List[int], p: float) -> int:
    if not values:
        return 0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((p / 100.0) * (len(ordered) - 1)))))
    return ordered[idx]


def build_summary_metrics(records: List[Dict[str, Any]]) -> Dict[str, Any]:
    total = len(records)
    passed = sum(1 for r in records if r.get("passed"))
    failed = total - passed
    latencies = [int(r.get("total_ms") or 0) for r in records]
    parse_latencies = [int(r.get("parse_ms") or 0) for r in records]
    exec_latencies = [int(r.get("execute_ms") or 0) for r in records]
    trace_available = sum(1 for r in records if (r.get("trace_phase_count") or 0) > 0)
    total_llm_calls = sum(int(r.get("trace_llm_calls") or 0) for r in records)

    return {
        "total": total,
        "passed": passed,
        "failed": failed,
        "pass_rate": round(passed / total, 4) if total else 0.0,
        "trace_captured": trace_available,
        "total_llm_calls": total_llm_calls,
        "avg_total_ms": int(sum(latencies) / total) if total else 0,
        "p50_total_ms": _percentile(latencies, 50),
        "p95_total_ms": _percentile(latencies, 95),
        "avg_parse_ms": int(sum(parse_latencies) / total) if total else 0,
        "avg_execute_ms": int(sum(exec_latencies) / total) if total else 0,
    }


def _md_escape(text: Any, max_len: int = 80) -> str:
    s = str(text or "").replace("\n", " ").replace("|", "\\|").strip()
    if len(s) > max_len:
        s = s[: max_len - 1] + "…"
    return s or "-"


def render_summary_markdown(
    meta: Dict[str, Any],
    metrics: Dict[str, Any],
    records: List[Dict[str, Any]],
) -> str:
    lines: List[str] = []
    lines.append(f"# 智能助理批量评估报告：{meta['agent_name']}")
    lines.append("")
    lines.append("## 基本信息")
    lines.append("")
    lines.append(f"- **运行时间**: `{meta['started_at']}`")
    lines.append(f"- **服务地址**: `{meta['base_url']}`" + (" *(DRY-RUN)*" if meta.get("dry_run") else ""))
    lines.append(
        f"- **智能助理**: {meta['agent_name']} (ID: `{meta['agent_id']}`, "
        f"Config Version: `{meta.get('agent_version') if meta.get('agent_version') is not None else 'active'}`, "
        f"Active Version: `{meta.get('agent_active_version')}`)"
    )
    lines.append(f"- **调试追踪状态**: `{'已启用' if meta.get('debug_enabled') else '未启用（Trace 可能为空）'}`")
    if meta.get("questions_source"):
        lines.append(f"- **问题清单**: `{meta['questions_source']}`")
    lines.append("")
    lines.append("## 汇总指标")
    lines.append("")
    lines.append("| 指标 | 数值 |")
    lines.append("| --- | --- |")
    lines.append(f"| 问题总数 | {metrics['total']} |")
    lines.append(f"| 通过数 / 失败数 | {metrics['passed']} / {metrics['failed']} |")
    lines.append(f"| 通过率 | {metrics['pass_rate'] * 100:.1f}% |")
    lines.append(f"| 全链路日志采集覆盖 | {metrics['trace_captured']} / {metrics['total']} |")
    lines.append(f"| LLM 调用总次数（Trace 统计） | {metrics['total_llm_calls']} |")
    lines.append(
        f"| 端到端耗时 (Avg / P50 / P95) | "
        f"{metrics['avg_total_ms']}ms / {metrics['p50_total_ms']}ms / {metrics['p95_total_ms']}ms |"
    )
    lines.append(
        f"| 分阶段平均耗时 (Parse / Execute) | "
        f"{metrics['avg_parse_ms']}ms / {metrics['avg_execute_ms']}ms |"
    )
    lines.append("")
    lines.append("## 逐题评估结果与全链路日志")
    lines.append("")
    lines.append("| ID | 配置数据集 | 问题 | 结果 | 命中数据集 | 模式/状态 | 行数 | 耗时 | Trace 节点/LLM | 全链路日志 |")
    lines.append("| --- | --- | --- | --- | --- | --- | ---: | ---: | --- | --- |")
    for r in records:
        cid = r["case_id"]
        status = "✅ PASS" if r.get("passed") else "❌ FAIL"
        matched_ds = ", ".join(r.get("matched_datasets") or []) or "-"
        mode_state = f"{r.get('query_mode') or '-'} / {r.get('query_state') or r.get('biz_status') or '-'}"
        if r.get("decomposed"):
            dec_st = r.get("decomposition_status")
            suffix = f"/{dec_st}" if dec_st and str(dec_st).upper() != "SUCCEEDED" else ""
            mode_state += f" (拆解×{r.get('sub_question_count')}{suffix})"
        trace_col = f"{r.get('trace_node_count', 0)} 节点 / {r.get('trace_llm_calls', 0)} LLM ({r.get('trace_status', 'EMPTY')})"
        links = f"[MD](traces/{cid}.md) · [JSON](traces/{cid}.json)"
        lines.append(
            f"| `{cid}` | {_md_escape(r.get('dataset'), 24)} | {_md_escape(r.get('question'), 46)} | "
            f"{status} | {_md_escape(matched_ds, 24)} | {_md_escape(mode_state, 32)} | "
            f"{r.get('row_count', 0)} | {r.get('total_ms', 0)}ms | {trace_col} | {links} |"
        )

    failed_records = [r for r in records if not r.get("passed")]
    if failed_records:
        lines.append("")
        lines.append("## 失败问题明细")
        lines.append("")
        for r in failed_records:
            lines.append(f"- **`{r['case_id']}`** {r['question']}")
            for fail in r.get("failures") or []:
                lines.append(f"  - ❌ {fail}")
            lines.append(f"  - 全链路日志: [traces/{r['case_id']}.md](traces/{r['case_id']}.md)")

    lines.append("")
    return "\n".join(lines)


def write_outputs(
    outdir: Path,
    meta: Dict[str, Any],
    records: List[Dict[str, Any]],
    include_llm_io: bool,
) -> Tuple[Path, Path]:
    traces_dir = outdir / "traces"
    traces_dir.mkdir(parents=True, exist_ok=True)

    for rec in records:
        cid = rec["case_id"]
        trace_json_path = traces_dir / f"{cid}.json"
        trace_md_path = traces_dir / f"{cid}.md"
        trace_json_path.write_text(json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8")
        trace_md_path.write_text(
            render_case_trace_markdown(rec, include_llm_io=include_llm_io),
            encoding="utf-8",
        )

    metrics = build_summary_metrics(records)
    compact_cases = [
        {k: v for k, v in rec.items() if k not in ("parse_response", "execute_response", "debug_trace")}
        for rec in records
    ]
    summary_payload = {
        "meta": meta,
        "metrics": metrics,
        "cases": compact_cases,
    }
    summary_json_path = outdir / "summary.json"
    summary_md_path = outdir / "summary.md"
    summary_json_path.write_text(
        json.dumps(summary_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    summary_md_path.write_text(
        render_summary_markdown(meta, metrics, records),
        encoding="utf-8",
    )
    return summary_md_path, summary_json_path


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="SuperSonic 智能助理批量测试评估与全链路日志采集工具",
    )
    parser.add_argument("--base-url", default=read_default_base_url(), help="SuperSonic 服务地址（默认读取 evaluation/config/config.yaml）")
    parser.add_argument("--username", default=os.environ.get("SUPERSONIC_USERNAME"), help="登录用户名（也可通过环境变量 SUPERSONIC_USERNAME 设置）")
    parser.add_argument("--password", default=os.environ.get("SUPERSONIC_PASSWORD"), help="登录密码（也可通过环境变量 SUPERSONIC_PASSWORD 设置）")
    parser.add_argument("--token", default=os.environ.get("SUPERSONIC_TOKEN"), help="JWT Token（优先于用户名密码）")
    parser.add_argument("--timeout", type=int, default=120, help="单次 HTTP 请求超时秒数（默认 120）")

    parser.add_argument("--agent-id", type=int, default=None, help="目标智能助理 ID")
    parser.add_argument("--agent-name", default=None, help="目标智能助理名称（如：多数据集查询助手）")
    parser.add_argument("--agent-version", type=int, default=None, help="可选：固定不可变配置版本号（s2_agent_version），留空使用当前激活版本")
    parser.add_argument("--list-agents", action="store_true", help="列出服务中所有智能助理后退出")
    parser.add_argument("--list-versions", action="store_true", help="列出指定智能助理的所有不可变配置版本后退出")

    parser.add_argument("--questions", default=None, help="问题清单文件路径（支持 .json / .txt / .md）")
    parser.add_argument("--question", action="append", default=None, help="命令行直接追加单个测试问题（可重复指定）")
    parser.add_argument("--cases", default=None, help="仅运行指定 case_id，逗号分隔")
    parser.add_argument("--datasets", default=None, help="仅运行指定数据集分组，逗号分隔")
    parser.add_argument("--tags", default=None, help="仅运行包含指定标签的问题，逗号分隔")

    parser.add_argument("--concurrency", type=int, default=1, help="并发数（默认 1，顺序执行最稳妥）")
    parser.add_argument("--shared-chat", action="store_true", help="所有问题共享同一个会话（用于测试多轮上下文；默认每题独立临时会话）")
    parser.add_argument("--keep-chat", action="store_true", help="保留评估创建的临时会话（便于在 Web 界面继续查看）")
    parser.add_argument("--no-wait-summary", action="store_true", help="不轮询等待异步流式数据解读完成")
    parser.add_argument("--summary-poll-max", type=int, default=30, help="等待流式数据解读的最大轮询次数（每次 1 秒，默认 30）")
    parser.add_argument("--omit-llm-io", action="store_true", help="在 Markdown 全链路日志中省略大段 LLM Prompt/Response（JSON 日志中仍完整保留）")
    parser.add_argument("--outdir", default=None, help="结果输出目录（默认 evaluation/agent_eval/outputs/run_<agent>_<timestamp>）")
    parser.add_argument("--dry-run", action="store_true", help="离线模拟运行（不访问服务，用于校验问题清单和输出格式）")
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)

    client = SupersonicClient(base_url=args.base_url, token=args.token, timeout=args.timeout)
    if not args.dry_run and not client.token:
        if args.username and args.password:
            client.login(args.username, args.password)

    if args.list_agents:
        agents = client.get_agents()
        print(f"共找到 {len(agents)} 个智能助理：")
        for a in agents:
            dbg = "ON" if is_agent_debug_enabled(a) else "OFF"
            print(
                f"  - ID={a.get('id')} | 名称={a.get('name')} | "
                f"configVersion={a.get('configVersion')} | debug={dbg} | status={a.get('status')}"
            )
        return 0

    if args.list_versions:
        agents = client.get_agents()
        agent = resolve_agent(agents, args.agent_id, args.agent_name)
        versions = client.get_agent_versions(int(agent["id"]))
        print(f"智能助理「{agent.get('name')}」(ID={agent.get('id')}) 共 {len(versions)} 个配置版本：")
        for v in versions:
            remark = v.get("remark") or v.get("comment") or "-"
            print(
                f"  - v{v.get('version')} | status={v.get('status')} | "
                f"createdBy={v.get('createdBy')} | createdAt={v.get('createdAt') or '-'} | remark={remark}"
            )
        return 0

    question_set = load_question_set(args.questions, args.question)

    # 过滤用例
    cases = question_set.cases
    if args.cases:
        want_ids = {x.strip() for x in args.cases.split(",") if x.strip()}
        cases = [c for c in cases if c.case_id in want_ids]
    if args.datasets:
        want_ds = {x.strip().lower() for x in args.datasets.split(",") if x.strip()}
        cases = [c for c in cases if c.dataset.lower() in want_ds]
    if args.tags:
        want_tags = {x.strip().lower() for x in args.tags.split(",") if x.strip()}
        cases = [c for c in cases if any(t.lower() in want_tags for t in c.tags)]

    if not cases:
        print("过滤后没有可执行的测试问题。", file=sys.stderr)
        return 2

    target_agent_id = args.agent_id if args.agent_id is not None else question_set.agent_id
    target_agent_name = args.agent_name or question_set.agent_name
    target_agent_version = args.agent_version if args.agent_version is not None else question_set.agent_version

    if args.dry_run:
        agent_id = target_agent_id or 1
        agent_name = target_agent_name or "多数据集查询助手"
        agent_active_version = target_agent_version or 1
        debug_enabled = True
    else:
        agents = client.get_agents()
        agent = resolve_agent(agents, target_agent_id, target_agent_name)
        agent_id = int(agent["id"])
        agent_name = str(agent.get("name") or f"agent-{agent_id}")
        agent_active_version = agent.get("configVersion")
        debug_enabled = is_agent_debug_enabled(agent)
        if not debug_enabled:
            print(
                f"[WARN] 智能助理「{agent_name}」(ID={agent_id}) 当前未启用调试模式（或开启了极简模式），"
                f"全链路 debugTrace 可能为空。",
                file=sys.stderr,
            )

    started_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    ts_slug = datetime.now().strftime("%Y%m%d_%H%M%S")
    agent_slug = re.sub(r"[^A-Za-z0-9\u4e00-\u9fff_-]+", "_", agent_name).strip("_") or f"agent_{agent_id}"
    outdir = Path(args.outdir) if args.outdir else (SCRIPT_DIR / "outputs" / f"run_{agent_slug}_{ts_slug}")

    print(
        f"开始批量评估智能助理「{agent_name}」(ID={agent_id}, "
        f"version={target_agent_version if target_agent_version is not None else 'active'}), "
        f"共 {len(cases)} 个问题..."
    )

    records: List[Dict[str, Any]] = []
    if args.dry_run:
        for idx, case in enumerate(cases, start=1):
            rec = _build_dry_run_result(case, agent_id, agent_name, target_agent_version, idx)
            records.append(rec)
            print(f"  [{'PASS' if rec['passed'] else 'FAIL'}] {case.case_id} ({rec['total_ms']}ms) {case.question}")
    else:
        shared_chat_id: Optional[int] = None
        if args.shared_chat:
            shared_chat_id = client.create_chat(f"eval-batch-{ts_slug}", agent_id)
        try:
            concurrency = max(1, int(args.concurrency))
            if args.shared_chat or concurrency == 1:
                for case in cases:
                    rec = run_single_case(
                        client=client,
                        case=case,
                        agent_id=agent_id,
                        agent_name=agent_name,
                        agent_version=target_agent_version,
                        shared_chat_id=shared_chat_id,
                        keep_chat=args.keep_chat,
                        wait_summary=not args.no_wait_summary,
                        summary_poll_max=args.summary_poll_max,
                        debug_enabled_hint=debug_enabled,
                    )
                    records.append(rec)
                    tag = "PASS" if rec["passed"] else "FAIL"
                    print(
                        f"  [{tag}] {case.case_id} | {rec['total_ms']}ms | "
                        f"rows={rec['row_count']} | trace={rec['trace_status']}({rec['trace_node_count']}节点) | "
                        f"{case.question}"
                    )
            else:
                indexed_results: Dict[int, Dict[str, Any]] = {}
                with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
                    fut_map = {
                        pool.submit(
                            run_single_case,
                            client,
                            case,
                            agent_id,
                            agent_name,
                            target_agent_version,
                            None,
                            args.keep_chat,
                            not args.no_wait_summary,
                            args.summary_poll_max,
                            debug_enabled,
                        ): idx
                        for idx, case in enumerate(cases)
                    }
                    for fut in concurrent.futures.as_completed(fut_map):
                        idx = fut_map[fut]
                        rec = fut.result()
                        indexed_results[idx] = rec
                        tag = "PASS" if rec["passed"] else "FAIL"
                        print(
                            f"  [{tag}] {rec['case_id']} | {rec['total_ms']}ms | "
                            f"rows={rec['row_count']} | trace={rec['trace_status']}({rec['trace_node_count']}节点) | "
                            f"{rec['question']}"
                        )
                records = [indexed_results[i] for i in range(len(cases))]
        finally:
            if shared_chat_id is not None and not args.keep_chat:
                client.delete_chat(shared_chat_id)

    meta = {
        "started_at": started_at,
        "base_url": args.base_url,
        "dry_run": args.dry_run,
        "agent_id": agent_id,
        "agent_name": agent_name,
        "agent_version": target_agent_version,
        "agent_active_version": agent_active_version,
        "debug_enabled": debug_enabled,
        "questions_source": question_set.source_path,
        "concurrency": 1 if (args.shared_chat or args.dry_run) else max(1, int(args.concurrency)),
        "shared_chat": args.shared_chat,
    }
    summary_md, summary_json = write_outputs(
        outdir=outdir,
        meta=meta,
        records=records,
        include_llm_io=not args.omit_llm_io,
    )
    metrics = build_summary_metrics(records)
    print("")
    print(
        f"评估完成：{metrics['passed']}/{metrics['total']} 通过 ({metrics['pass_rate'] * 100:.1f}%)，"
        f"全链路日志已采集 {metrics['trace_captured']}/{metrics['total']} 条。"
    )
    print(f"  - 汇总报告 (MD):   {summary_md}")
    print(f"  - 汇总数据 (JSON): {summary_json}")
    print(f"  - 逐题全链路日志:   {outdir / 'traces'}")
    return 0 if metrics["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
