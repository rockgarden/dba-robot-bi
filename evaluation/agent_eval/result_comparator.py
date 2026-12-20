#!/usr/bin/env python3
"""
确定性结果集与数值校验工具（Layer 2 Ground Truth Comparator）。
仅使用 Python 3 标准库，零第三方依赖。
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple


_NUM_RE = re.compile(r"^[+-]?(?:\d+(?:,\d{3})*|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?$")
_PCT_RE = re.compile(r"^([+-]?(?:\d+(?:,\d{3})*|\d+)(?:\.\d+)?)%$")
_MIDNIGHT_DT_RE = re.compile(
    r"^(\d{4}-\d{2}-\d{2})[ T]00:00:00(?:\.0+)?(?:Z|[+-]\d{2}:?\d{2})?$"
)
_MAX_DIFF_ITEMS = 5


@dataclass
class CompareOptions:
    mode: str = "auto"  # auto | exact_columns | values_only
    ordered: bool = False
    subset: bool = False
    allow_extra_columns: bool = True
    abs_tol: float = 1e-4
    rel_tol: float = 1e-3
    case_sensitive: bool = False
    column_mapping: Dict[str, str] = field(default_factory=dict)
    ignore_columns: List[str] = field(default_factory=list)

    @classmethod
    def from_dict(cls, raw: Optional[Dict[str, Any]]) -> "CompareOptions":
        if not isinstance(raw, dict):
            return cls()
        mode = str(raw.get("mode") or "auto").strip().lower()
        if mode not in ("auto", "exact_columns", "values_only"):
            mode = "auto"
        mapping = raw.get("column_mapping")
        col_map = {str(k): str(v) for k, v in mapping.items()} if isinstance(mapping, dict) else {}
        ignore = raw.get("ignore_columns")
        ignore_cols = [str(c) for c in ignore] if isinstance(ignore, list) else []
        allow_extra = raw.get("allow_extra_columns")
        return cls(
            mode=mode,
            ordered=bool(raw.get("ordered", False)),
            subset=bool(raw.get("subset", False)),
            allow_extra_columns=True if allow_extra is None else bool(allow_extra),
            abs_tol=float(raw.get("abs_tol", 1e-4)),
            rel_tol=float(raw.get("rel_tol", 1e-3)),
            case_sensitive=bool(raw.get("case_sensitive", False)),
            column_mapping=col_map,
            ignore_columns=ignore_cols,
        )


def _norm_col_name(col: str) -> str:
    return str(col or "").strip().strip("`").strip('"').strip().lower()


def normalize_cell(val: Any, case_sensitive: bool = False) -> Tuple[str, Any]:
    """将单元格值归一化为 (类型标签, 规范化值)。"""
    # 注意：bool 是 int 的子类，必须最先判断
    if isinstance(val, bool):
        return ("bool", val)

    if val is None:
        return ("null", None)

    if isinstance(val, (int, float)):
        fval = float(val)
        if math.isnan(fval) or math.isinf(fval):
            return ("null", None)
        return ("num", fval)

    text = str(val).strip()
    if not text or text.lower() in ("null", "none", "nan"):
        return ("null", None)

    # 午夜时间戳归一为日期，例如 "2024-01-01 00:00:00" / "2024-01-01T00:00:00.000Z" -> "2024-01-01"
    m_dt = _MIDNIGHT_DT_RE.match(text)
    if m_dt:
        return ("str", m_dt.group(1))

    # 纯数值字符串（含千分位逗号），避免将 "2024-01-01" 误解析为数字
    if _NUM_RE.match(text):
        cleaned = text.replace(",", "")
        try:
            fval = float(cleaned)
            if math.isnan(fval) or math.isinf(fval):
                return ("null", None)
            return ("num", fval)
        except ValueError:
            pass

    # 百分比字符串，例如 "12.5%" -> ("num", 0.125)
    m_pct = _PCT_RE.match(text)
    if m_pct:
        try:
            fval = float(m_pct.group(1).replace(",", "")) / 100.0
            if not (math.isnan(fval) or math.isinf(fval)):
                return ("num", fval)
        except ValueError:
            pass

    if not case_sensitive:
        text = text.lower()
    return ("str", text)


def cells_equal(a: Any, b: Any, options: CompareOptions) -> bool:
    """按容差与类型规则比较两个单元格值。"""
    ta, va = normalize_cell(a, case_sensitive=options.case_sensitive)
    tb, vb = normalize_cell(b, case_sensitive=options.case_sensitive)
    if ta != tb:
        return False
    if ta == "null":
        return True
    if ta == "num":
        return math.isclose(va, vb, rel_tol=options.rel_tol, abs_tol=options.abs_tol)
    return va == vb


def _extract_columns(rows: List[Dict[str, Any]], ignore_columns: List[str]) -> List[str]:
    ignore_norm = {_norm_col_name(c) for c in ignore_columns}
    cols: List[str] = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            continue
        for k in row.keys():
            if k in seen or _norm_col_name(k) in ignore_norm:
                continue
            seen.add(k)
            cols.append(k)
    return cols


def _value_overlap_score(
    gold_rows: List[Dict[str, Any]],
    actual_rows: List[Dict[str, Any]],
    g_col: str,
    a_col: str,
    options: CompareOptions,
) -> float:
    sample_g = [r.get(g_col) for r in gold_rows[:50] if isinstance(r, dict)]
    sample_a = [r.get(a_col) for r in actual_rows[:50] if isinstance(r, dict)]
    if not sample_g or not sample_a:
        return 0.0

    matched_a = set()
    matched_count = 0
    for gv in sample_g:
        for ai, av in enumerate(sample_a):
            if ai in matched_a:
                continue
            if cells_equal(gv, av, options):
                matched_a.add(ai)
                matched_count += 1
                break
    denom = max(len(sample_g), len(sample_a))
    return matched_count / denom if denom else 0.0


def align_columns(
    gold_rows: List[Dict[str, Any]],
    actual_rows: List[Dict[str, Any]],
    options: CompareOptions,
) -> Tuple[List[Tuple[str, str]], Optional[str]]:
    """
    对齐标准结果列与实际结果列。
    返回 ([(gold_col, actual_col), ...], error_message)。
    """
    gold_cols = _extract_columns(gold_rows, options.ignore_columns)
    actual_cols = _extract_columns(actual_rows, options.ignore_columns)
    if options.mode == "values_only":
        return [], None

    actual_by_norm: Dict[str, str] = {}
    for col in actual_cols:
        actual_by_norm.setdefault(_norm_col_name(col), col)

    used_actual: set[str] = set()
    matched_by_gold: Dict[str, str] = {}

    # 1. 优先应用手动 column_mapping，其次按规范化列名匹配
    norm_mapping = {_norm_col_name(k): v for k, v in options.column_mapping.items()}
    unmatched_gold: List[str] = []
    for g_col in gold_cols:
        g_norm = _norm_col_name(g_col)
        target = options.column_mapping.get(g_col) or norm_mapping.get(g_norm)
        a_col: Optional[str] = None
        if target is not None:
            if target in actual_cols and target not in used_actual:
                a_col = target
            else:
                cand = actual_by_norm.get(_norm_col_name(target))
                if cand and cand not in used_actual:
                    a_col = cand
        elif g_norm in actual_by_norm and actual_by_norm[g_norm] not in used_actual:
            a_col = actual_by_norm[g_norm]

        if a_col is not None:
            matched_by_gold[g_col] = a_col
            used_actual.add(a_col)
        else:
            unmatched_gold.append(g_col)

    if options.mode == "exact_columns":
        if unmatched_gold:
            return [], f"缺少期望列: {unmatched_gold}（实际列: {actual_cols}）"
        extra_actual = [c for c in actual_cols if c not in used_actual]
        if extra_actual:
            return [], f"存在多余实际列: {extra_actual}（exact_columns 模式不允许）"
        return [(g, matched_by_gold[g]) for g in gold_cols], None

    # 2. auto 模式：对未按名命中的列基于前 50 行值 multiset 重叠度进行贪心最大匹配
    if unmatched_gold:
        rem_actual = [c for c in actual_cols if c not in used_actual]
        scored_pairs: List[Tuple[float, int, int, str, str]] = []
        for gi, g_col in enumerate(unmatched_gold):
            for ai, a_col in enumerate(rem_actual):
                score = _value_overlap_score(gold_rows, actual_rows, g_col, a_col, options)
                scored_pairs.append((score, -abs(gi - ai), -gi, g_col, a_col))
        scored_pairs.sort(reverse=True)

        assigned_gold: set[str] = set()
        for score, _, _, g_col, a_col in scored_pairs:
            if score <= 0.0:
                break
            if g_col in assigned_gold or a_col in used_actual:
                continue
            matched_by_gold[g_col] = a_col
            assigned_gold.add(g_col)
            used_actual.add(a_col)

        still_unmatched_gold = [g for g in unmatched_gold if g not in assigned_gold]
        still_rem_actual = [a for a in actual_cols if a not in used_actual]
        # 若列数完全相同且未按名命中，重叠度全为 0 时按位置兜底对齐
        if (
            still_unmatched_gold
            and len(matched_by_gold) == 0
            and len(gold_cols) == len(actual_cols)
            and len(still_unmatched_gold) == len(still_rem_actual)
        ):
            for g_col, a_col in zip(still_unmatched_gold, still_rem_actual):
                matched_by_gold[g_col] = a_col
                assigned_gold.add(g_col)
                used_actual.add(a_col)
            still_unmatched_gold = []

        if still_unmatched_gold:
            return [], f"无法对齐期望列: {still_unmatched_gold}（实际列: {actual_cols}）"

    if not options.allow_extra_columns:
        extra_actual = [c for c in actual_cols if c not in used_actual]
        if extra_actual:
            return [], f"存在未允许的额外列: {extra_actual}"

    return [(g, matched_by_gold[g]) for g in gold_cols], None


def _row_sort_key(item: Tuple[str, Any]) -> Tuple[int, str]:
    t, v = item
    if t == "null":
        return (0, "")
    if t == "bool":
        return (1, "1" if v else "0")
    if t == "num":
        return (2, f"{v:+.12e}")
    return (3, str(v))


def _canonical_values_tuple(row: Dict[str, Any], cols: List[str], options: CompareOptions) -> List[Any]:
    vals = [(row.get(c), normalize_cell(row.get(c), options.case_sensitive)) for c in cols]
    vals.sort(key=lambda pair: _row_sort_key(pair[1]))
    return [pair[0] for pair in vals]


def _rows_equal_projected(
    g_vals: List[Any],
    a_vals: List[Any],
    options: CompareOptions,
) -> bool:
    if len(g_vals) != len(a_vals):
        return False
    return all(cells_equal(gv, av, options) for gv, av in zip(g_vals, a_vals))


def _row_exact_bucket_key(vals: List[Any], options: CompareOptions) -> Tuple[Any, ...]:
    """仅对离散值（非 num）构建分桶键，避免浮点容差边界导致漏匹配。"""
    key_parts: List[Any] = []
    for v in vals:
        t, nv = normalize_cell(v, options.case_sensitive)
        if t == "num":
            key_parts.append(("num", None))
        else:
            key_parts.append((t, nv))
    return tuple(key_parts)


def _format_projected_row(cols: List[str], vals: List[Any]) -> Dict[str, Any]:
    return {col: val for col, val in zip(cols, vals)}


def _base_result(
    status: str,
    gold_count: int,
    actual_count: int,
    matched_columns: List[Dict[str, str]],
    reason: str,
    missing_rows: Optional[List[Dict[str, Any]]] = None,
    extra_rows: Optional[List[Dict[str, Any]]] = None,
    value_diffs: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    return {
        "status": status,
        "gold_row_count": gold_count,
        "actual_row_count": actual_count,
        "matched_columns": matched_columns,
        "missing_rows": missing_rows or [],
        "extra_rows": extra_rows or [],
        "value_diffs": value_diffs or [],
        "reason": reason,
    }


def compare_result_sets(
    gold_rows: List[Dict[str, Any]],
    actual_rows: List[Dict[str, Any]],
    options: Optional[CompareOptions] = None,
) -> Dict[str, Any]:
    """比对标准结果集与实际查询结果集。"""
    opts = options or CompareOptions()
    gold_list = [r for r in (gold_rows or []) if isinstance(r, dict)]
    actual_list = [r for r in (actual_rows or []) if isinstance(r, dict)]
    gold_count = len(gold_list)
    actual_count = len(actual_list)

    if gold_count == 0 and actual_count == 0:
        return _base_result("PASS", 0, 0, [], "标准结果与实际结果均为空（0 行）")
    if gold_count == 0:
        return _base_result(
            "FAIL",
            0,
            actual_count,
            [],
            f"标准结果为空（0 行），但实际返回 {actual_count} 行",
            extra_rows=actual_list[:_MAX_DIFF_ITEMS],
        )
    if actual_count == 0:
        return _base_result(
            "FAIL",
            gold_count,
            0,
            [],
            f"标准结果有 {gold_count} 行，但实际返回为空（0 行）",
            missing_rows=gold_list[:_MAX_DIFF_ITEMS],
        )

    aligned_pairs, align_err = align_columns(gold_list, actual_list, opts)
    if align_err:
        return _base_result("FAIL", gold_count, actual_count, [], align_err)

    matched_cols_meta = [{"gold": g, "actual": a} for g, a in aligned_pairs]

    if opts.mode == "values_only":
        gold_cols = _extract_columns(gold_list, opts.ignore_columns)
        actual_cols = _extract_columns(actual_list, opts.ignore_columns)
        if len(gold_cols) != len(actual_cols):
            return _base_result(
                "FAIL",
                gold_count,
                actual_count,
                [],
                f"values_only 模式下非忽略列数不一致: gold={len(gold_cols)}, actual={len(actual_cols)}",
            )
        g_proj_cols = gold_cols
        a_proj_cols = actual_cols
        g_projected = [_canonical_values_tuple(r, gold_cols, opts) for r in gold_list]
        a_projected = [_canonical_values_tuple(r, actual_cols, opts) for r in actual_list]
    else:
        g_proj_cols = [g for g, _ in aligned_pairs]
        a_proj_cols = [a for _, a in aligned_pairs]
        g_projected = [[r.get(g) for g in g_proj_cols] for r in gold_list]
        a_projected = [[r.get(a) for a in a_proj_cols] for r in actual_list]

    if opts.ordered:
        if opts.subset:
            ai = 0
            for gi, g_vals in enumerate(g_projected):
                found = False
                while ai < actual_count:
                    if _rows_equal_projected(g_vals, a_projected[ai], opts):
                        found = True
                        ai += 1
                        break
                    ai += 1
                if not found:
                    missing = [_format_projected_row(g_proj_cols, gv) for gv in g_projected[gi : gi + _MAX_DIFF_ITEMS]]
                    return _base_result(
                        "FAIL",
                        gold_count,
                        actual_count,
                        matched_cols_meta,
                        f"有序子集匹配失败：标准第 {gi + 1} 行未能按顺序在实际结果中匹配",
                        missing_rows=missing,
                    )
            return _base_result(
                "PASS",
                gold_count,
                actual_count,
                matched_cols_meta,
                f"有序子集匹配通过（匹配 {gold_count} 行，实际 {actual_count} 行）",
            )

        # ordered=True, subset=False
        value_diffs: List[Dict[str, Any]] = []
        min_len = min(gold_count, actual_count)
        for idx in range(min_len):
            g_vals = g_projected[idx]
            a_vals = a_projected[idx]
            if not _rows_equal_projected(g_vals, a_vals, opts):
                diff_fields: List[Dict[str, Any]] = []
                for col_idx, (gv, av) in enumerate(zip(g_vals, a_vals)):
                    if not cells_equal(gv, av, opts):
                        diff_fields.append(
                            {
                                "gold_col": g_proj_cols[col_idx],
                                "actual_col": a_proj_cols[col_idx],
                                "gold_val": gv,
                                "actual_val": av,
                            }
                        )
                if len(value_diffs) < _MAX_DIFF_ITEMS:
                    value_diffs.append(
                        {
                            "row_index": idx,
                            "gold_row": _format_projected_row(g_proj_cols, g_vals),
                            "actual_row": _format_projected_row(a_proj_cols, a_vals),
                            "diff_fields": diff_fields,
                        }
                    )

        if gold_count != actual_count or value_diffs:
            missing_rows = (
                [_format_projected_row(g_proj_cols, gv) for gv in g_projected[actual_count : actual_count + _MAX_DIFF_ITEMS]]
                if gold_count > actual_count
                else []
            )
            extra_rows = (
                [_format_projected_row(a_proj_cols, av) for av in a_projected[gold_count : gold_count + _MAX_DIFF_ITEMS]]
                if actual_count > gold_count
                else []
            )
            parts: List[str] = []
            if gold_count != actual_count:
                parts.append(f"行数不一致（期望 {gold_count}，实际 {actual_count}）")
            if value_diffs:
                parts.append(f"存在 {len(value_diffs)} 处（前 {_MAX_DIFF_ITEMS} 条采样）行值/顺序差异")
            return _base_result(
                "FAIL",
                gold_count,
                actual_count,
                matched_cols_meta,
                "；".join(parts),
                missing_rows=missing_rows,
                extra_rows=extra_rows,
                value_diffs=value_diffs,
            )

        return _base_result(
            "PASS",
            gold_count,
            actual_count,
            matched_cols_meta,
            f"有序结果集完全匹配（共 {gold_count} 行）",
        )

    # ordered=False：基于离散分桶加速的 multiset 一对一容差匹配
    buckets: Dict[Tuple[Any, ...], List[int]] = {}
    for ai, a_vals in enumerate(a_projected):
        key = _row_exact_bucket_key(a_vals, opts)
        buckets.setdefault(key, []).append(ai)

    matched_actual = set()
    missing_indices: List[int] = []
    for gi, g_vals in enumerate(g_projected):
        key = _row_exact_bucket_key(g_vals, opts)
        candidates = buckets.get(key) or []
        matched_ai: Optional[int] = None
        for ai in candidates:
            if ai in matched_actual:
                continue
            if _rows_equal_projected(g_vals, a_projected[ai], opts):
                matched_ai = ai
                break
        if matched_ai is not None:
            matched_actual.add(matched_ai)
        else:
            missing_indices.append(gi)

    extra_indices = [ai for ai in range(actual_count) if ai not in matched_actual]
    if opts.subset:
        if not missing_indices:
            return _base_result(
                "PASS",
                gold_count,
                actual_count,
                matched_cols_meta,
                f"无序子集匹配通过（匹配 {gold_count} 行，实际 {actual_count} 行）",
            )
        missing_rows = [_format_projected_row(g_proj_cols, g_projected[i]) for i in missing_indices[:_MAX_DIFF_ITEMS]]
        return _base_result(
            "FAIL",
            gold_count,
            actual_count,
            matched_cols_meta,
            f"无序子集匹配失败：缺少 {len(missing_indices)} 行",
            missing_rows=missing_rows,
        )

    if not missing_indices and not extra_indices:
        return _base_result(
            "PASS",
            gold_count,
            actual_count,
            matched_cols_meta,
            f"无序结果集完全匹配（共 {gold_count} 行）",
        )

    missing_rows = [_format_projected_row(g_proj_cols, g_projected[i]) for i in missing_indices[:_MAX_DIFF_ITEMS]]
    extra_rows = [_format_projected_row(a_proj_cols, a_projected[i]) for i in extra_indices[:_MAX_DIFF_ITEMS]]
    parts = []
    if gold_count != actual_count:
        parts.append(f"行数不一致（期望 {gold_count}，实际 {actual_count}）")
    if missing_indices:
        parts.append(f"缺失 {len(missing_indices)} 行")
    if extra_indices:
        parts.append(f"多余 {len(extra_indices)} 行")
    return _base_result(
        "FAIL",
        gold_count,
        actual_count,
        matched_cols_meta,
        "；".join(parts),
        missing_rows=missing_rows,
        extra_rows=extra_rows,
    )
