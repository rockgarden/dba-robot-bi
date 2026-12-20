#!/usr/bin/env python3
"""
LLM-as-a-Judge 语义与回答忠实度自动裁判（Layer 3）。
仅使用 Python 3 标准库，兼容 OpenAI chat/completions 接口格式。
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


VALID_VERDICTS = ("PASS", "PARTIAL", "FAIL", "UNCERTAIN")
DIMENSION_KEYS = (
    "intent_and_dataset",
    "sql_semantics",
    "numerical_and_result",
    "answer_faithfulness",
)

JUDGE_SYSTEM_PROMPT = """你是 SuperSonic 智能问数系统的严苛、客观的质量评估裁判。
请结合参考日期、用户问题、候选/执行 SQL、查询返回数据、文本回复/数据解读，以及（如有）确定性 Ground Truth 比对结果，从以下 4 个维度评估本次回答是否正确：

1. intent_and_dataset（意图与数据集）：是否正确理解意图，命中正确的数据集（或多数据集拆解是否合理，有无误拒答/误澄清）。
2. sql_semantics（SQL 语义口径）：生成的 S2SQL / 物理 SQL 是否忠实表达问题的时间范围（结合参考日期）、筛选条件、指标计算口径（如“人均”=总量/人数而非简单 AVG）、分组维度与排序方向（如“从高到低”应为 DESC）。
3. numerical_and_result（数值与结果合理性）：返回列、行数、数值量级及（如有）Ground Truth 比对结果是否一致合理，无明显计算错误、量级单位错误或异常空结果。
4. answer_faithfulness（回答忠实度）：自然语言总结/数据解读是否严格忠实于查询结果，有无编造数字、张冠李戴或与表格数据矛盾。

评分标准：
- 90-100（PASS）：语义与口径完全准确，结果与解读忠实无误。
- 80-89（PASS）：核心意图、SQL 语义与数值正确，仅存在不影响结论的轻微瑕疵（如列名不够友好、解读略简略）。
- 50-79（PARTIAL）：部分正确，存在次要筛选/排序/解读偏差或信息缺失。
- 0-49（FAIL）：存在明显错误（选错数据集/指标、时间范围错误、排序方向错误、数值与 GT 不符、严重幻觉等）。
- 若缺少关键信息导致无法客观判断，verdict 请给 UNCERTAIN。

特殊场景判定规则：
- 超范围 / 非数据查询合理拒答（OUT_OF_SCOPE / NON_DATA_QUERY）：当用户问题确实超出接入数据集范围（或非数据查询），且系统正确触发前置短路拒答、未强行兜底编造幻觉 SQL 时，intent_and_dataset、sql_semantics、numerical_and_result、answer_faithfulness 四个维度均应判 PASS（给 90-100 分）。
- 合法空结果（0 行）或聚合全 NULL 结果：当 SQL 筛选条件/年份/实体口径正确，因底层确实无该年份或实体数据而返回 0 行或 1 行 NULL，且文本解读如实说明未查到数据/结果为空值（未把 NULL 误表述为 0、未编造数据）时，四个维度均应判 PASS。

注意：必须严格只输出一个合法 JSON 对象，不要包含 Markdown 代码围栏或任何额外文字。格式如下：
{
  "verdict": "PASS | PARTIAL | FAIL | UNCERTAIN",
  "score": 0,
  "dimensions": {
    "intent_and_dataset": {"status": "PASS | PARTIAL | FAIL | UNCERTAIN", "reason": "简短依据"},
    "sql_semantics": {"status": "PASS | PARTIAL | FAIL | UNCERTAIN", "reason": "简短依据"},
    "numerical_and_result": {"status": "PASS | PARTIAL | FAIL | UNCERTAIN", "reason": "简短依据"},
    "answer_faithfulness": {"status": "PASS | PARTIAL | FAIL | UNCERTAIN", "reason": "简短依据"}
  },
  "issues": ["发现的问题列表，无问题可为空数组"],
  "summary": "一句客观总结"
}"""


def load_judge_config(config_path: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """加载裁判模型配置（JSON 文件 + 环境变量覆盖/补充）。未配置时返回 None。"""
    cfg: Dict[str, Any] = {}
    if config_path:
        path = Path(config_path)
        if not path.exists():
            raise FileNotFoundError(f"裁判模型配置文件不存在: {path}")
        loaded = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(loaded, dict):
            raise ValueError(f"裁判模型配置必须为 JSON 对象: {path}")
        cfg.update(loaded)

    env_base_url = os.environ.get("EVAL_JUDGE_BASE_URL")
    env_api_key = os.environ.get("EVAL_JUDGE_API_KEY")
    env_model = os.environ.get("EVAL_JUDGE_MODEL")
    if env_base_url:
        cfg["baseUrl"] = env_base_url.strip()
    if env_api_key:
        cfg["apiKey"] = env_api_key.strip()
    if env_model:
        cfg["modelName"] = env_model.strip()

    if not cfg:
        return None
    if not (cfg.get("baseUrl") and cfg.get("apiKey") and cfg.get("modelName")):
        return None
    return cfg


def sanitize_judge_meta(config: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """返回可安全写入日志/报告的裁判配置元信息（绝不包含 apiKey 或 requestHeaders）。"""
    if not isinstance(config, dict):
        return None
    return {
        "provider": config.get("provider") or "OPEN_AI",
        "baseUrl": config.get("baseUrl") or "",
        "modelName": config.get("modelName") or "",
    }


def _truncate_text(text: Any, max_chars: int) -> str:
    s = str(text or "")
    if len(s) > max_chars:
        return s[:max_chars] + f"\n... (truncated, total {len(s)} chars)"
    return s


def _collect_sql_context(record: Dict[str, Any]) -> Dict[str, Any]:
    parse_resp = record.get("parse_response") if isinstance(record.get("parse_response"), dict) else {}
    sql_info: Dict[str, Any] = {}
    selected = parse_resp.get("selectedParses") or []
    if selected and isinstance(selected[0], dict):
        raw_info = selected[0].get("sqlInfo")
        if isinstance(raw_info, dict):
            for k in ("parsedS2SQL", "correctedS2SQL", "querySQL"):
                if raw_info.get(k):
                    sql_info[k] = raw_info[k]
    if record.get("query_sql"):
        sql_info["finalQuerySql"] = record["query_sql"]

    sub_sqls: List[Dict[str, Any]] = []
    for sub in record.get("sub_results") or []:
        if isinstance(sub, dict):
            sub_sqls.append(
                {
                    "sub_question_id": sub.get("sub_question_id"),
                    "sub_question_text": sub.get("sub_question_text"),
                    "dataset_id": sub.get("dataset_id"),
                    "query_state": sub.get("query_state"),
                    "query_sql": sub.get("query_sql"),
                    "row_count": sub.get("row_count"),
                    "error_msg": sub.get("error_msg"),
                }
            )
    if sub_sqls:
        sql_info["sub_results"] = sub_sqls
    return sql_info


def _collect_result_preview(record: Dict[str, Any]) -> Dict[str, Any]:
    exec_resp = record.get("execute_response") if isinstance(record.get("execute_response"), dict) else {}
    cols = []
    for c in exec_resp.get("queryColumns") or []:
        if isinstance(c, dict):
            cols.append(c.get("name") or c.get("bizName") or str(c))
        else:
            cols.append(str(c))

    all_rows: List[Any] = []
    if isinstance(exec_resp.get("queryResults"), list):
        all_rows.extend(exec_resp["queryResults"])
    for rel in exec_resp.get("relatedResults") or []:
        if isinstance(rel, dict) and isinstance(rel.get("queryResults"), list):
            all_rows.extend(rel["queryResults"])
    if not all_rows and isinstance(record.get("sample_rows"), list):
        all_rows = record["sample_rows"]

    preview_rows = all_rows[:20]
    preview_json = _truncate_text(json.dumps(preview_rows, ensure_ascii=False, indent=2), 4000)
    return {
        "columns": cols,
        "total_rows": record.get("row_count", len(all_rows)),
        "preview_rows_count": len(preview_rows),
        "preview_json": preview_json,
    }


def build_judge_messages(
    case: Any,
    record: Dict[str, Any],
    reference_date: str,
) -> Tuple[str, str]:
    """构建 LLM 裁判的 (system_prompt, user_message)。"""
    expected = getattr(case, "expected", None) or {}
    dataset = getattr(case, "dataset", "") or "-"
    note = getattr(case, "note", "") or ""
    question = getattr(case, "question", "") or record.get("question") or ""
    semantic_rubric = expected.get("semantic_rubric") or expected.get("rubric") or ""

    parse_resp = record.get("parse_response") if isinstance(record.get("parse_response"), dict) else {}
    sql_ctx = _collect_sql_context(record)
    res_preview = _collect_result_preview(record)

    text_parts: List[str] = []
    if record.get("text_summary"):
        text_parts.append(f"[textSummary] {record['text_summary']}")
    if record.get("text_result"):
        text_parts.append(f"[textResult] {record['text_result']}")
    if parse_resp.get("agentIntro"):
        text_parts.append(f"[agentIntro] {parse_resp['agentIntro']}")
    if parse_resp.get("dataScopeIntro"):
        text_parts.append(f"[dataScopeIntro] {parse_resp['dataScopeIntro']}")
    answer_text = _truncate_text("\n".join(text_parts), 2000) if text_parts else "(无文本回复)"

    route_summary = {
        "matched_datasets": record.get("matched_datasets") or [],
        "matched_dataset_ids": record.get("matched_dataset_ids") or [],
        "query_mode": record.get("query_mode"),
        "parse_state": record.get("parse_state"),
        "query_state": record.get("query_state"),
        "biz_status": record.get("biz_status"),
        "short_circuited": record.get("short_circuited"),
        "decomposed": record.get("decomposed"),
        "decomposition_status": record.get("decomposition_status"),
        "execute_error_msg": record.get("execute_error_msg"),
    }
    trace_summary = {
        "trace_status": record.get("trace_status"),
        "trace_failed_nodes": record.get("trace_failed_nodes") or [],
        "trace_fallback_nodes": record.get("trace_fallback_nodes") or [],
    }

    sections = [
        f"## 基本信息\n- 当前参考日期：{reference_date}\n- 用户问题：{question}\n- 配置数据集：{dataset}",
    ]
    if note:
        sections.append(f"- 用例备注：{note}")
    if semantic_rubric:
        sections.append(f"## 业务语义评分要点（semantic_rubric）\n{semantic_rubric}")

    contract_keys = ("query_state", "biz_status", "decomposed", "min_rows", "max_rows")
    contract = {k: expected[k] for k in contract_keys if k in expected and expected[k] is not None}
    if contract:
        sections.append(
            "## 用例预期契约\n```json\n"
            + json.dumps(contract, ensure_ascii=False, indent=2)
            + "\n```"
        )

    sections.append("## 执行路由摘要\n```json\n" + json.dumps(route_summary, ensure_ascii=False, indent=2) + "\n```")
    sections.append(
        "## 生成与执行的 SQL\n```json\n"
        + _truncate_text(json.dumps(sql_ctx, ensure_ascii=False, indent=2), 3000)
        + "\n```"
    )
    sections.append(
        f"## 查询结果预览（总行数：{res_preview['total_rows']}，展示前 {res_preview['preview_rows_count']} 行）\n"
        f"- 列名：{res_preview['columns']}\n"
        "```json\n" + res_preview["preview_json"] + "\n```"
    )
    sections.append("## 文本回复 / 数据解读\n" + answer_text)
    sections.append("## 全链路 Trace 摘要\n```json\n" + json.dumps(trace_summary, ensure_ascii=False, indent=2) + "\n```")

    gt_eval = record.get("gt_eval")
    if isinstance(gt_eval, dict) and gt_eval.get("status") not in (None, "SKIPPED"):
        gt_brief = {
            "status": gt_eval.get("status"),
            "source": gt_eval.get("source"),
            "reason": gt_eval.get("reason"),
            "gold_row_count": gt_eval.get("gold_row_count"),
            "actual_row_count": gt_eval.get("actual_row_count"),
            "value_diffs": (gt_eval.get("value_diffs") or [])[:3],
            "missing_rows": (gt_eval.get("missing_rows") or [])[:3],
            "extra_rows": (gt_eval.get("extra_rows") or [])[:3],
        }
        sections.append(
            "## 确定性 Ground Truth 数值比对结果\n```json\n"
            + _truncate_text(json.dumps(gt_brief, ensure_ascii=False, indent=2), 2000)
            + "\n```"
        )

    user_message = "\n\n".join(sections)
    return JUDGE_SYSTEM_PROMPT, user_message


def _strip_json_fences(raw_text: str) -> str:
    text = (raw_text or "").strip()
    m = re.search(r"```(?:json)?\s*(.*?)\s*```", text, flags=re.IGNORECASE | re.DOTALL)
    if m:
        text = m.group(1).strip()
    if text.startswith("{") and text.endswith("}"):
        return text
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        return text[start : end + 1]
    return text


def parse_judge_response(raw_text: str) -> Dict[str, Any]:
    """容错解析裁判模型返回的 JSON 评分结果。"""
    cleaned = _strip_json_fences(raw_text)
    try:
        parsed = json.loads(cleaned)
    except Exception as exc:
        return {
            "status": "ERROR",
            "verdict": "ERROR",
            "score": 0,
            "dimensions": {},
            "issues": [],
            "summary": "",
            "reason": f"无法解析裁判 JSON 输出: {exc}",
            "raw_output": _truncate_text(raw_text, 1000),
        }

    if not isinstance(parsed, dict):
        return {
            "status": "ERROR",
            "verdict": "ERROR",
            "score": 0,
            "dimensions": {},
            "issues": [],
            "summary": "",
            "reason": f"裁判输出不是 JSON 对象: {type(parsed).__name__}",
            "raw_output": _truncate_text(raw_text, 1000),
        }

    verdict = str(parsed.get("verdict") or "").strip().upper()
    if verdict not in VALID_VERDICTS:
        return {
            "status": "ERROR",
            "verdict": "ERROR",
            "score": 0,
            "dimensions": {},
            "issues": [],
            "summary": "",
            "reason": f"非法 verdict 值: {verdict!r}（需为 {VALID_VERDICTS} 之一）",
            "raw_output": _truncate_text(raw_text, 1000),
        }

    raw_score = parsed.get("score")
    try:
        score = int(round(float(raw_score)))
    except Exception:
        score = {"PASS": 90, "PARTIAL": 65, "FAIL": 25, "UNCERTAIN": 50}[verdict]
    score = max(0, min(100, score))

    raw_dims = parsed.get("dimensions") if isinstance(parsed.get("dimensions"), dict) else {}
    dimensions: Dict[str, Dict[str, str]] = {}
    for dk in DIMENSION_KEYS:
        item = raw_dims.get(dk)
        if isinstance(item, dict):
            d_status = str(item.get("status") or "UNCERTAIN").strip().upper()
            if d_status not in VALID_VERDICTS:
                d_status = "UNCERTAIN"
            dimensions[dk] = {
                "status": d_status,
                "reason": str(item.get("reason") or "").strip(),
            }
        elif isinstance(item, str):
            dimensions[dk] = {"status": "UNCERTAIN", "reason": item.strip()}

    raw_issues = parsed.get("issues")
    issues = [str(x).strip() for x in raw_issues if str(x).strip()] if isinstance(raw_issues, list) else []
    summary = str(parsed.get("summary") or "").strip()

    return {
        "status": verdict,
        "verdict": verdict,
        "score": score,
        "dimensions": dimensions,
        "issues": issues,
        "summary": summary,
        "reason": summary,
    }


class LLMJudgeClient:
    """OpenAI 兼容 chat/completions 裁判客户端（仅使用标准库）。"""

    def __init__(self, config: Dict[str, Any]):
        self.provider = str(config.get("provider") or "OPEN_AI")
        self.base_url = str(config.get("baseUrl") or "").rstrip("/")
        self.api_key = str(config.get("apiKey") or "")
        self.model_name = str(config.get("modelName") or "")
        self.temperature = float(config.get("temperature", 0.0))
        self.timeout = int(config.get("timeOut") or 60)
        self.max_retries = int(config.get("maxRetries") if config.get("maxRetries") is not None else 2)
        self.extra_headers = config.get("requestHeaders") if isinstance(config.get("requestHeaders"), dict) else {}

    def _endpoint(self) -> str:
        if self.base_url.endswith("/chat/completions"):
            return self.base_url
        return f"{self.base_url}/chat/completions"

    def complete(self, system_prompt: str, user_message: str) -> str:
        if not self.base_url or not self.api_key or not self.model_name:
            raise RuntimeError("裁判模型配置不完整：需要 baseUrl / apiKey / modelName")
        payload = {
            "model": self.model_name,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
            ],
            "temperature": self.temperature,
        }
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.api_key}",
        }
        headers.update({str(k): str(v) for k, v in self.extra_headers.items()})
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")

        last_err: Optional[Exception] = None
        for attempt in range(self.max_retries + 1):
            try:
                req = urllib.request.Request(self._endpoint(), data=body, headers=headers, method="POST")
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    result = json.loads(resp.read().decode("utf-8", errors="replace"))
                return str(result["choices"][0]["message"]["content"])
            except (
                urllib.error.URLError,
                urllib.error.HTTPError,
                KeyError,
                IndexError,
                json.JSONDecodeError,
                OSError,
            ) as exc:
                last_err = exc
                if attempt < self.max_retries:
                    time.sleep(min(2 ** attempt, 8))
        raise RuntimeError(f"LLM 裁判调用失败（已重试 {self.max_retries} 次）: {last_err}")


class StubJudgeClient:
    """确定性桩裁判：用于 --dry-run 与离线单元测试，不访问外部网络。"""

    model_name = "stub-judge"

    def __init__(self, forced_result: Optional[Dict[str, Any]] = None):
        self.forced_result = forced_result

    def complete(self, system_prompt: str, user_message: str) -> str:
        if self.forced_result is not None:
            return json.dumps(self.forced_result, ensure_ascii=False)

        # 基于传入 user_message 中的 GT 状态和查询状态做确定性响应
        gt_failed = '"status": "FAIL"' in user_message and "Ground Truth" in user_message
        exec_failed = '"query_state": "INVALID"' in user_message or '"trace_status": "FAILED"' in user_message
        if gt_failed or exec_failed:
            payload = {
                "verdict": "FAIL",
                "score": 35,
                "dimensions": {
                    "intent_and_dataset": {"status": "PASS", "reason": "桩裁判：意图识别正常"},
                    "sql_semantics": {"status": "PARTIAL", "reason": "桩裁判：存在口径偏差"},
                    "numerical_and_result": {"status": "FAIL", "reason": "桩裁判：GT 比对或执行未通过"},
                    "answer_faithfulness": {"status": "PARTIAL", "reason": "桩裁判：基于异常结果生成"},
                },
                "issues": ["GT 数值校验或执行状态失败（stub-judge 模拟）"],
                "summary": "[STUB] 判定不通过：数值校验或执行存在错误。",
            }
        else:
            payload = {
                "verdict": "PASS",
                "score": 95,
                "dimensions": {
                    "intent_and_dataset": {"status": "PASS", "reason": "桩裁判：数据集匹配合理"},
                    "sql_semantics": {"status": "PASS", "reason": "桩裁判：SQL 语义模拟通过"},
                    "numerical_and_result": {"status": "PASS", "reason": "桩裁判：结果结构正常"},
                    "answer_faithfulness": {"status": "PASS", "reason": "桩裁判：解读与结果一致"},
                },
                "issues": [],
                "summary": "[STUB] 模拟语义与数值检查通过。",
            }
        return json.dumps(payload, ensure_ascii=False)


def evaluate_with_judge(
    judge_client: Any,
    case: Any,
    record: Dict[str, Any],
    reference_date: str,
) -> Dict[str, Any]:
    """调用裁判模型评估单条记录并记录耗时与模型名。"""
    model_name = str(getattr(judge_client, "model_name", "unknown"))
    system_prompt, user_message = build_judge_messages(case, record, reference_date)
    start = time.monotonic()
    try:
        raw_output = judge_client.complete(system_prompt, user_message)
        cost_ms = int((time.monotonic() - start) * 1000)
        parsed = parse_judge_response(raw_output)
        parsed["model"] = model_name
        parsed["cost_ms"] = cost_ms
        return parsed
    except Exception as exc:
        cost_ms = int((time.monotonic() - start) * 1000)
        return {
            "status": "ERROR",
            "verdict": "ERROR",
            "score": 0,
            "dimensions": {},
            "issues": [],
            "summary": "",
            "reason": f"裁判调用异常: {exc}",
            "model": model_name,
            "cost_ms": cost_ms,
        }
