#!/usr/bin/env python3
"""
全链路调试追踪（QueryDebugTraceResp / TraceNode）解析、统计与 Markdown 渲染工具。
仅使用 Python 3 标准库。
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional


STATUS_ICON = {
    "SUCCESS": "✅",
    "FAILED": "❌",
    "SKIPPED": "⏭️",
    "FALLBACK": "⚠️",
    "INTERCEPTED": "🛑",
}


@dataclass
class TraceStats:
    overall_status: str = "EMPTY"
    total_cost_ms: int = 0
    phase_count: int = 0
    node_count: int = 0
    llm_call_count: int = 0
    llm_cost_ms: int = 0
    sql_node_count: int = 0
    failed_nodes: List[str] = field(default_factory=list)
    fallback_nodes: List[str] = field(default_factory=list)
    intercepted_nodes: List[str] = field(default_factory=list)
    stages: List[str] = field(default_factory=list)


def summarize_debug_trace(debug_trace: Optional[Dict[str, Any]]) -> TraceStats:
    """递归遍历 QueryDebugTraceResp，提取关键统计指标与异常节点清单。"""
    stats = TraceStats()
    if not isinstance(debug_trace, dict):
        return stats

    stats.overall_status = str(debug_trace.get("status") or "EMPTY")
    stats.total_cost_ms = int(debug_trace.get("totalCostMs") or 0)
    phases = debug_trace.get("phases") or []
    stats.phase_count = len(phases)

    def walk(node: Dict[str, Any], path_prefix: str = "") -> None:
        if not isinstance(node, dict):
            return
        stats.node_count += 1
        stage = str(node.get("stage") or "")
        name = str(node.get("name") or stage or node.get("id") or "unknown")
        kind = str(node.get("kind") or "").upper()
        status = str(node.get("status") or "").upper()
        cost_ms = int(node.get("costMs") or 0)
        label = f"{path_prefix}/{name}" if path_prefix else name

        if kind == "LLM":
            stats.llm_call_count += 1
            stats.llm_cost_ms += cost_ms
        elif kind == "SQL":
            stats.sql_node_count += 1

        if status == "FAILED":
            err = str(node.get("error") or "").strip()
            stats.failed_nodes.append(f"{label}: {err}" if err else label)
        elif status == "FALLBACK":
            stats.fallback_nodes.append(label)
        elif status == "INTERCEPTED":
            stats.intercepted_nodes.append(label)

        for child in node.get("children") or []:
            walk(child, label)

    for phase in phases:
        if isinstance(phase, dict):
            stage_name = str(phase.get("stage") or phase.get("name") or "PHASE")
            stats.stages.append(stage_name)
            walk(phase, "")

    return stats


def _format_json_block(data: Any, max_chars: int = 8000) -> str:
    try:
        rendered = json.dumps(data, ensure_ascii=False, indent=2)
    except Exception:
        rendered = str(data)
    if len(rendered) > max_chars:
        rendered = rendered[:max_chars] + f"\n... (truncated, total {len(rendered)} chars)"
    return rendered


def _code_fence(text: str, lang: str = "") -> List[str]:
    """根据正文内容动态选择安全的代码围栏长度，避免正文内含 ``` 破坏 Markdown 结构。"""
    max_run = 0
    cur = 0
    for ch in text:
        if ch == "`":
            cur += 1
            if cur > max_run:
                max_run = cur
        else:
            cur = 0
    fence = "`" * max(3, max_run + 1)
    lines = [f"{fence}{lang}"]
    lines.extend(text.splitlines() if text else [""])
    lines.append(fence)
    return lines


def _append_fenced(lines: List[str], indent: str, text: str, lang: str = "") -> None:
    for fl in _code_fence(text, lang):
        lines.append(f"{indent}{fl}")


def _render_artifact(artifact: Dict[str, Any], indent: str, include_llm_io: bool) -> List[str]:
    lines: List[str] = []
    title = str(artifact.get("title") or "Artifact")
    art_type = str(artifact.get("type") or "text").lower()
    data = artifact.get("data")

    if art_type == "llm_io" and not include_llm_io:
        lines.append(f"{indent}- **[{art_type}] {title}**: *(已省略详细 Prompt/Response，可在 JSON 全链路日志或关闭 `--omit-llm-io` 后查看)*")
        return lines

    lines.append(f"{indent}- **[{art_type}] {title}**")
    if data is None:
        return lines

    if art_type == "sql":
        sql_text = data if isinstance(data, str) else _format_json_block(data)
        _append_fenced(lines, indent + "  ", str(sql_text), "sql")
    elif art_type == "sql_diff" and isinstance(data, dict):
        before = str(data.get("before") or data.get("origin") or "")
        after = str(data.get("after") or data.get("corrected") or "")
        lines.append(f"{indent}  - Before:")
        _append_fenced(lines, indent + "    ", before, "sql")
        lines.append(f"{indent}  - After:")
        _append_fenced(lines, indent + "    ", after, "sql")
    elif art_type == "llm_io" and isinstance(data, dict):
        inline_keys = ("promptMeta", "model", "queryText")
        block_keys = ("request", "prompt", "systemPrompt", "userPrompt", "input", "response", "output")
        for key in inline_keys:
            if key in data and data[key] not in (None, ""):
                val = str(data[key]).replace("\n", " ")
                if len(val) > 500:
                    val = val[:500] + "…"
                lines.append(f"{indent}  - `{key}`: `{val}`")
        for key in block_keys:
            if key in data and data[key] not in (None, ""):
                val = str(data[key])
                if len(val) > 6000:
                    val = val[:6000] + f"\n... (truncated, total {len(val)} chars)"
                lines.append(f"{indent}  - `{key}`:")
                _append_fenced(lines, indent + "    ", val, "text")
        known_keys = set(inline_keys) | set(block_keys)
        extra = {
            k: v
            for k, v in data.items()
            if k not in known_keys and v not in (None, "")
        }
        if extra:
            lines.append(f"{indent}  - `meta`:")
            _append_fenced(lines, indent + "    ", _format_json_block(extra, max_chars=2000), "json")
    elif art_type in ("kv", "json") or isinstance(data, (dict, list)):
        _append_fenced(lines, indent + "  ", _format_json_block(data), "json")
    else:
        text = str(data)
        if len(text) > 6000:
            text = text[:6000] + f"\n... (truncated, total {len(text)} chars)"
        _append_fenced(lines, indent + "  ", text, "text")
    return lines


def _render_trace_node(
    node: Dict[str, Any],
    depth: int,
    include_llm_io: bool,
) -> List[str]:
    lines: List[str] = []
    indent = "  " * depth
    stage = str(node.get("stage") or "")
    name = str(node.get("name") or stage or "Node")
    kind = str(node.get("kind") or "")
    status = str(node.get("status") or "UNKNOWN").upper()
    icon = STATUS_ICON.get(status, "•")
    cost_ms = int(node.get("costMs") or 0)
    summary = str(node.get("summary") or "").strip()
    error = str(node.get("error") or "").strip()

    meta_parts = []
    if stage and stage != name:
        meta_parts.append(stage)
    if kind:
        meta_parts.append(kind)
    meta_parts.append(status)
    meta_parts.append(f"{cost_ms}ms")
    meta_str = " | ".join(meta_parts)

    header = f"{indent}- {icon} **{name}** (`{meta_str}`)"
    if summary:
        header += f" — {summary}"
    lines.append(header)

    if error:
        lines.append(f"{indent}  - **Error**: `{error}`")

    attrs = node.get("attrs")
    if isinstance(attrs, dict) and attrs:
        compact_attrs = ", ".join(
            f"`{k}={json.dumps(v, ensure_ascii=False)}`" for k, v in attrs.items()
        )
        lines.append(f"{indent}  - **Attrs**: {compact_attrs}")

    for artifact in node.get("artifacts") or []:
        if isinstance(artifact, dict):
            lines.extend(_render_artifact(artifact, indent + "  ", include_llm_io))

    for child in node.get("children") or []:
        if isinstance(child, dict):
            lines.extend(_render_trace_node(child, depth + 1, include_llm_io))

    return lines


def render_case_trace_markdown(case_record: Dict[str, Any], include_llm_io: bool = True) -> str:
    """将单条问题的评估结果与全链路 DebugTrace 渲染为可读 Markdown 日志。"""
    lines: List[str] = []
    case_id = case_record.get("case_id", "unknown")
    question = case_record.get("question", "")
    dataset = case_record.get("dataset") or "-"
    agent_name = case_record.get("agent_name") or "-"
    agent_id = case_record.get("agent_id")
    agent_version = case_record.get("agent_version")
    passed = case_record.get("passed", False)
    status_badge = "✅ PASS" if passed else "❌ FAIL"

    lines.append(f"# [{case_id}] {question}")
    lines.append("")
    lines.append("## 概览")
    lines.append("")
    lines.append(f"- **状态**: {status_badge}")
    lines.append(f"- **智能助理**: {agent_name} (ID: `{agent_id}`, Version: `{agent_version if agent_version is not None else 'active'}`)")
    lines.append(f"- **配置数据集**: {dataset}")
    lines.append(f"- **Query ID**: `{case_record.get('query_id')}` | **Chat ID**: `{case_record.get('chat_id')}`")
    lines.append(
        f"- **路由/执行**: parseState=`{case_record.get('parse_state')}` | "
        f"bizStatus=`{case_record.get('biz_status')}` | "
        f"queryMode=`{case_record.get('query_mode')}` | "
        f"queryState=`{case_record.get('query_state')}` | "
        f"decomposed=`{case_record.get('decomposed')}`"
    )
    lines.append(
        f"- **耗时**: total=`{case_record.get('total_ms')}ms` "
        f"(parse=`{case_record.get('parse_ms')}ms`, execute=`{case_record.get('execute_ms')}ms`, "
        f"trace=`{case_record.get('trace_total_cost_ms')}ms`)"
    )
    if case_record.get("matched_datasets"):
        lines.append(f"- **命中数据集**: {', '.join(str(x) for x in case_record['matched_datasets'])}")
    lines.append(f"- **返回行数**: `{case_record.get('row_count')}`")

    if case_record.get("error"):
        lines.append(f"- **异常信息**: `{case_record['error']}`")

    failures = case_record.get("failures") or []
    if failures:
        lines.append("")
        lines.append("### 断言失败项")
        for f in failures:
            lines.append(f"- ❌ {f}")

    query_sql = case_record.get("query_sql")
    if query_sql:
        lines.append("")
        lines.append("## 最终执行 SQL")
        lines.append("")
        lines.append("```sql")
        lines.append(str(query_sql))
        lines.append("```")

    sub_results = case_record.get("sub_results") or []
    if sub_results:
        lines.append("")
        lines.append(f"## 拆解子问题执行结果（共 {len(sub_results)} 条）")
        lines.append("")
        for idx, sub in enumerate(sub_results, start=1):
            lines.append(
                f"### 子问题 {idx}: {sub.get('sub_question_text') or '-'}"
            )
            lines.append(
                f"- datasetId=`{sub.get('dataset_id')}` | queryMode=`{sub.get('query_mode')}` | "
                f"queryState=`{sub.get('query_state')}` | rows=`{sub.get('row_count')}`"
            )
            if sub.get("query_sql"):
                lines.append("```sql")
                lines.append(str(sub["query_sql"]))
                lines.append("```")
            if sub.get("error_msg"):
                lines.append(f"- errorMsg: `{sub['error_msg']}`")

    sample_rows = case_record.get("sample_rows") or []
    if sample_rows:
        lines.append("")
        lines.append(f"## 查询结果预览（前 {len(sample_rows)} 行）")
        lines.append("")
        lines.append("```json")
        lines.append(_format_json_block(sample_rows, max_chars=4000))
        lines.append("```")

    text_summary = case_record.get("text_summary") or case_record.get("text_result")
    if text_summary:
        lines.append("")
        lines.append("## 文本回复 / 数据解读")
        lines.append("")
        lines.append(str(text_summary))

    gt_eval = case_record.get("gt_eval")
    if isinstance(gt_eval, dict) and str(gt_eval.get("status") or "SKIPPED").upper() != "SKIPPED":
        gt_status = str(gt_eval.get("status") or "").upper()
        gt_icon = {"PASS": "✅", "FAIL": "❌", "ERROR": "⚠️"}.get(gt_status, "•")
        lines.append("")
        lines.append("## 数值/结果集自动校验（Ground Truth）")
        lines.append("")
        lines.append(
            f"- **校验状态**: {gt_icon} `{gt_status}` | **来源**: `{gt_eval.get('source') or '-'}`"
        )
        if gt_eval.get("gold_row_count") is not None or gt_eval.get("actual_row_count") is not None:
            lines.append(
                f"- **行数对比**: 标准 `{gt_eval.get('gold_row_count')}` 行 vs 实际 `{gt_eval.get('actual_row_count')}` 行"
            )
        if gt_eval.get("reason"):
            lines.append(f"- **说明**: {gt_eval['reason']}")
        matched_cols = gt_eval.get("matched_columns") or []
        if matched_cols:
            col_pairs = ", ".join(f"`{m.get('gold')}`→`{m.get('actual')}`" for m in matched_cols if isinstance(m, dict))
            lines.append(f"- **列对齐映射**: {col_pairs}")
        if gt_eval.get("gold_sql_executed"):
            lines.append("- **执行的标准 SQL**:")
            _append_fenced(lines, "  ", str(gt_eval["gold_sql_executed"]), "sql")
        value_diffs = gt_eval.get("value_diffs") or []
        if value_diffs:
            lines.append(f"- **行值/顺序差异（采样前 {len(value_diffs)} 条）**:")
            _append_fenced(lines, "  ", _format_json_block(value_diffs, max_chars=4000), "json")
        missing_rows = gt_eval.get("missing_rows") or []
        if missing_rows:
            lines.append(f"- **缺失的标准行（采样前 {len(missing_rows)} 条）**:")
            _append_fenced(lines, "  ", _format_json_block(missing_rows, max_chars=3000), "json")
        extra_rows = gt_eval.get("extra_rows") or []
        if extra_rows:
            lines.append(f"- **多余的实际行（采样前 {len(extra_rows)} 条）**:")
            _append_fenced(lines, "  ", _format_json_block(extra_rows, max_chars=3000), "json")

    judge_eval = case_record.get("judge_eval")
    if isinstance(judge_eval, dict) and str(judge_eval.get("status") or "SKIPPED").upper() != "SKIPPED":
        j_status = str(judge_eval.get("status") or "").upper()
        j_icon = {"PASS": "✅", "PARTIAL": "⚠️", "FAIL": "❌", "UNCERTAIN": "❓", "ERROR": "⚠️"}.get(j_status, "•")
        lines.append("")
        lines.append("## 语义自动裁判（LLM-as-a-Judge）")
        lines.append("")
        lines.append(
            f"- **裁判结论**: {j_icon} `{j_status}` | **得分**: `{judge_eval.get('score')}` / 100 | "
            f"**模型**: `{judge_eval.get('model') or '-'}` | **耗时**: `{judge_eval.get('cost_ms', 0)}ms`"
        )
        summary_text = judge_eval.get("summary") or judge_eval.get("reason")
        if summary_text:
            lines.append(f"- **总结**: {summary_text}")
        dims = judge_eval.get("dimensions") or {}
        if isinstance(dims, dict) and dims:
            lines.append("")
            lines.append("| 评估维度 | 结论 | 依据 |")
            lines.append("| --- | --- | --- |")
            for dk, dval in dims.items():
                if isinstance(dval, dict):
                    dst = str(dval.get("status") or "-").upper()
                    dre = str(dval.get("reason") or "-").replace("\n", " ").replace("|", "\\|")
                    lines.append(f"| `{dk}` | `{dst}` | {dre} |")
        issues = judge_eval.get("issues") or []
        if issues:
            lines.append("")
            lines.append("**发现的问题**：")
            for issue in issues:
                lines.append(f"- {issue}")

    lines.append("")
    lines.append("## 全链路调试日志（Debug Trace）")
    lines.append("")
    debug_trace = case_record.get("debug_trace")
    if not isinstance(debug_trace, dict) or not (debug_trace.get("phases") or []):
        note = case_record.get("trace_warning") or "未获取到全链路调试日志（请确认目标智能助理未开启极简模式且已启用调试模式）。"
        lines.append(f"> ⚠️ {note}")
    else:
        trace_stats = asdict(summarize_debug_trace(debug_trace))
        lines.append(
            f"- **Trace 状态**: `{trace_stats['overall_status']}` | "
            f"**阶段数**: `{trace_stats['phase_count']}` ({', '.join(trace_stats['stages'])}) | "
            f"**节点数**: `{trace_stats['node_count']}` | "
            f"**LLM 调用**: `{trace_stats['llm_call_count']}` ({trace_stats['llm_cost_ms']}ms)"
        )
        if trace_stats["failed_nodes"]:
            lines.append(f"- **失败节点**: {'; '.join(trace_stats['failed_nodes'])}")
        if trace_stats["fallback_nodes"]:
            lines.append(f"- **降级节点**: {'; '.join(trace_stats['fallback_nodes'])}")
        if trace_stats["intercepted_nodes"]:
            lines.append(f"- **拦截节点**: {'; '.join(trace_stats['intercepted_nodes'])}")
        lines.append("")
        for phase in debug_trace.get("phases") or []:
            if isinstance(phase, dict):
                lines.extend(_render_trace_node(phase, depth=0, include_llm_io=include_llm_io))

    lines.append("")
    return "\n".join(lines)
