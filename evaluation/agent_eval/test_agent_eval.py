#!/usr/bin/env python3
"""agent_eval 单元测试（零第三方依赖，可在离线环境运行）。"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import run_eval  # noqa: E402
from llm_judge import (  # noqa: E402
    StubJudgeClient,
    build_judge_messages,
    parse_judge_response,
    sanitize_judge_meta,
)
from result_comparator import CompareOptions, compare_result_sets  # noqa: E402
from trace_formatter import render_case_trace_markdown, summarize_debug_trace  # noqa: E402


class FakeSupersonicClient(run_eval.SupersonicClient):
    """内存桩客户端，完整记录调用轨迹与 agentVersion 透传。"""

    def __init__(self) -> None:
        super().__init__(base_url="http://mock.local", token="mock-token")
        self.calls: List[Tuple[str, Dict[str, Any]]] = []
        self.deleted_chats: List[int] = []
        self._next_chat_id = 100
        self._next_query_id = 1000

    def create_chat(self, chat_name: str, agent_id: int) -> int:
        self._next_chat_id += 1
        self.calls.append(("create_chat", {"chatName": chat_name, "agentId": agent_id}))
        return self._next_chat_id

    def delete_chat(self, chat_id: int) -> None:
        self.deleted_chats.append(chat_id)

    def get_my_datasets(self) -> List[Dict[str, Any]]:
        self.calls.append(("get_my_datasets", {}))
        return [
            {"id": 1, "name": "超音数数据集"},
            {"id": 2, "name": "企业财报/收入数据集"},
        ]

    def get_databases(self) -> List[Dict[str, Any]]:
        self.calls.append(("get_databases", {}))
        return [{"id": 10, "name": "demo_db"}]

    def execute_s2sql(self, dataset_id: int, sql: str, limit: int = 1000) -> Dict[str, Any]:
        self.calls.append(("execute_s2sql", {"datasetId": dataset_id, "sql": sql, "limit": limit}))
        return {
            "resultList": [
                {"department": "hr", "pv": 80},
                {"department": "sales", "pv": 120},
            ]
        }

    def execute_database_sql(self, database_id: int, sql: str, limit: int = 1000) -> Dict[str, Any]:
        self.calls.append(("execute_database_sql", {"databaseId": database_id, "sql": sql, "limit": limit}))
        return {
            "resultList": [
                {"dept": "sales", "visits": 120.001},
                {"dept": "hr", "visits": 80},
            ]
        }

    def parse(
        self,
        agent_id: int,
        chat_id: int,
        query_text: str,
        agent_version: Optional[int] = None,
        dataset_id: Optional[int] = None,
    ) -> Tuple[Dict[str, Any], int]:
        self._next_query_id += 1
        qid = self._next_query_id
        self.calls.append(
            (
                "parse",
                {
                    "agentId": agent_id,
                    "chatId": chat_id,
                    "queryText": query_text,
                    "agentVersion": agent_version,
                    "dataSetId": dataset_id,
                },
            )
        )
        if "拆解" in query_text:
            return (
                {
                    "queryId": qid,
                    "state": "COMPLETED",
                    "bizStatus": "NONE",
                    "shortCircuited": False,
                    "selectedParses": [],
                    "subQuestionGroups": [
                        {
                            "subQuestionId": 1,
                            "dataSetId": 1,
                            "status": "SUCCEEDED",
                            "candidateParses": [{"id": 1, "dataSetId": 1, "dataSet": {"id": 1, "name": "超音数数据集"}}],
                        },
                        {
                            "subQuestionId": 2,
                            "dataSetId": 2,
                            "status": "SUCCEEDED",
                            "candidateParses": [
                                {"id": 1, "dataSetId": 2, "dataSet": {"id": 2, "name": "企业财报/收入数据集"}}
                            ],
                        },
                    ],
                },
                85,
            )
        if "天气" in query_text:
            return (
                {
                    "queryId": qid,
                    "state": "COMPLETED",
                    "bizStatus": "OUT_OF_SCOPE",
                    "shortCircuited": True,
                    "dataScopeIntro": "当前仅支持超音数与企业收入数据查询",
                    "selectedParses": [],
                    "subQuestionGroups": [],
                },
                40,
            )
        return (
            {
                "queryId": qid,
                "state": "COMPLETED",
                "bizStatus": "NONE",
                "shortCircuited": False,
                "selectedParses": [
                    {
                        "id": 1,
                        "dataSetId": 1,
                        "dataSet": {"id": 1, "name": "超音数数据集"},
                        "queryMode": "LLM_S2SQL",
                        "sqlInfo": {
                            "parsedS2SQL": "SELECT department, SUM(pv) FROM s2_visit GROUP BY department",
                            "querySQL": "SELECT department, SUM(pv) FROM s2_visit GROUP BY department",
                        },
                    }
                ],
                "subQuestionGroups": [],
            },
            110,
        )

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
        self.calls.append(
            (
                "execute",
                {
                    "agentId": agent_id,
                    "chatId": chat_id,
                    "queryId": query_id,
                    "parseId": parse_id,
                    "agentVersion": agent_version,
                },
            )
        )
        return (
            {
                "queryId": query_id,
                "queryMode": "LLM_S2SQL",
                "querySql": "SELECT department, SUM(pv) FROM s2_visit GROUP BY department",
                "queryState": "SUCCESS",
                "queryResults": [
                    {"department": "sales", "pv": 120},
                    {"department": "hr", "pv": 80},
                ],
                "textSummary": "近7天 sales 部门访问次数最高（120次）。",
                "interpretStreaming": False,
            },
            65,
        )

    def execute_decomposed(
        self,
        agent_id: int,
        chat_id: int,
        query_id: int,
        query_text: str,
        agent_version: Optional[int] = None,
    ) -> Tuple[Dict[str, Any], int]:
        self.calls.append(
            (
                "executeDecomposed",
                {
                    "agentId": agent_id,
                    "chatId": chat_id,
                    "queryId": query_id,
                    "agentVersion": agent_version,
                },
            )
        )
        return (
            {
                "queryId": query_id,
                "subQuestionId": 1,
                "subQuestionText": "子问题1",
                "subQuestionDataSetId": 1,
                "queryMode": "LLM_S2SQL",
                "queryState": "SUCCESS",
                "querySql": "SELECT * FROM t1",
                "queryResults": [{"a": 1}],
                "decompositionStatus": "PARTIAL" if "部分失败" in query_text else "SUCCEEDED",
                "relatedResults": [
                    {
                        "subQuestionId": 2,
                        "subQuestionText": "子问题2",
                        "subQuestionDataSetId": 2,
                        "queryMode": "LLM_S2SQL",
                        "queryState": "INVALID" if "部分失败" in query_text else "SUCCESS",
                        "querySql": "SELECT * FROM t2",
                        "queryResults": [] if "部分失败" in query_text else [{"b": 2}, {"b": 3}],
                        "errorMsg": "table not found" if "部分失败" in query_text else None,
                    },
                ],
            },
            150,
        )

    def get_debug_trace(self, query_id: int) -> Dict[str, Any]:
        self.calls.append(("get_debug_trace", {"queryId": query_id}))
        return {
            "queryId": query_id,
            "agentId": 7,
            "queryText": "mock",
            "totalCostMs": 175,
            "status": "SUCCESS",
            "phases": [
                {
                    "id": "p1",
                    "stage": "PARSE",
                    "name": "问答解析",
                    "kind": "PHASE",
                    "status": "SUCCESS",
                    "costMs": 110,
                    "summary": "解析完成",
                    "attrs": {"agentId": 7, "agentVersion": 3},
                    "children": [
                        {
                            "id": "n1",
                            "stage": "NL2SQL",
                            "name": "LLM 生成 SQL",
                            "kind": "LLM",
                            "status": "SUCCESS",
                            "costMs": 95,
                            "artifacts": [
                                {
                                    "title": "Prompt & 响应",
                                    "type": "llm_io",
                                    "data": {
                                        "promptMeta": "nl2sql_v2",
                                        "queryText": "mock",
                                        "request": "System prompt with ```sql\nSELECT 1\n``` inside",
                                        "response": "```sql\nSELECT department, SUM(pv) FROM s2_visit\n```",
                                    },
                                },
                                {
                                    "title": "S2SQL",
                                    "type": "sql",
                                    "data": "SELECT department, SUM(pv) FROM s2_visit GROUP BY department",
                                },
                            ],
                        }
                    ],
                },
                {
                    "id": "p2",
                    "stage": "EXECUTE",
                    "name": "查询执行",
                    "kind": "PHASE",
                    "status": "SUCCESS",
                    "costMs": 65,
                    "summary": "返回 2 行",
                },
            ],
        }


class AgentEvalTest(unittest.TestCase):
    def test_load_example_json_question_set(self) -> None:
        example_path = SCRIPT_DIR / "questions.multi_dataset.example.json"
        qs = run_eval.load_question_set(str(example_path))
        self.assertEqual(qs.agent_name, "多数据集查询助手")
        self.assertEqual(len(qs.cases), 22)
        ids = [c.case_id for c in qs.cases]
        for expected_id in (
            "S2-01", "S2-02", "S2-03",
            "SH-01", "SH-02", "SH-03", "SH-04", "SH-05",
            "BIZ-01", "ENT-01", "ENT-02", "ENT-03",
            "MT-01-T1", "MT-01-T2", "MT-01-T3",
            "SNG-01", "SNG-02",
            "DEC-01", "DEC-02",
            "EDGE-01", "EDGE-02", "EDGE-03",
        ):
            self.assertIn(expected_id, ids)
        sh_cases = [c for c in qs.cases if c.case_id.startswith("SH-")]
        self.assertEqual(len(sh_cases), 5)
        self.assertTrue(all("self-heal" in c.tags for c in sh_cases))
        self.assertEqual(qs.cases[0].case_id, "S2-01")
        self.assertEqual(qs.cases[0].dataset, "超音数数据集")
        mt_cases = [c for c in qs.cases if c.session == "MT-01"]
        self.assertEqual([c.case_id for c in mt_cases], ["MT-01-T1", "MT-01-T2", "MT-01-T3"])
        self.assertEqual([c.turn_index for c in mt_cases], [1, 2, 3])
        self.assertTrue(all(c.dataset == "企业数据集" for c in mt_cases))

    def test_load_plaintext_question_set(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            txt = Path(tmp) / "questions.txt"
            txt.write_text(
                "# 超音数数据集\n"
                "近7天超音数各部门的访问次数分别是多少？\n"
                "- 最近14天 sales 部门的人均访问次数和总停留时长？\n\n"
                "// 注释行忽略\n"
                "# 企业财报\n"
                "2024年哪些公司的收入超过250亿？按从高到低排序。\n",
                encoding="utf-8",
            )
            qs = run_eval.load_question_set(str(txt))
            self.assertEqual(len(qs.cases), 3)
            self.assertEqual(qs.cases[0].dataset, "超音数数据集")
            self.assertEqual(qs.cases[1].dataset, "超音数数据集")
            self.assertEqual(qs.cases[2].dataset, "企业财报")

    def test_resolve_agent_and_debug_flag(self) -> None:
        agents = [
            {"id": 1, "name": "超音数助理", "visualConfig": {"enableSimpleMode": True}},
            {"id": 2, "name": "多数据集查询助手", "visualConfig": {"showDebugInfo": True}},
        ]
        found = run_eval.resolve_agent(agents, None, "多数据集查询助手")
        self.assertEqual(found["id"], 2)
        self.assertTrue(run_eval.is_agent_debug_enabled(found))
        self.assertFalse(run_eval.is_agent_debug_enabled(agents[0]))

    def test_full_link_execution_and_trace_export(self) -> None:
        client = FakeSupersonicClient()
        normal_case = run_eval.QuestionCase(
            case_id="S2-01",
            dataset="超音数数据集",
            question="近7天超音数各部门的访问次数分别是多少？",
            expected={"query_state": "SUCCESS", "min_rows": 2, "sql_contains": ["department"]},
        )
        decomposed_case = run_eval.QuestionCase(
            case_id="DEC-01",
            dataset="跨数据集",
            question="需要拆解的跨数据集问题",
            expected={"query_state": "SUCCESS", "decomposed": True, "min_rows": 2},
        )
        short_circuit_case = run_eval.QuestionCase(
            case_id="OOS-01",
            dataset="拒答测试",
            question="今天天气怎么样",
            expected={"query_state": "SHORT_CIRCUIT", "biz_status": "OUT_OF_SCOPE"},
        )

        rec1 = run_eval.run_single_case(
            client, normal_case, 7, "多数据集查询助手", 3, None, False, True, 3, True
        )
        rec2 = run_eval.run_single_case(
            client, decomposed_case, 7, "多数据集查询助手", 3, None, False, True, 3, True
        )
        rec3 = run_eval.run_single_case(
            client, short_circuit_case, 7, "多数据集查询助手", 3, None, False, True, 3, True
        )

        self.assertTrue(rec1["passed"], rec1["failures"])
        self.assertTrue(rec2["passed"], rec2["failures"])
        self.assertTrue(rec3["passed"], rec3["failures"])
        self.assertEqual(rec1["trace_llm_calls"], 1)
        self.assertEqual(rec2["sub_question_count"], 2)
        # primary(1行) + related(2行) = 3行，且两个子问题均包含在 sub_results 中，两个数据集名均从 candidateParses 提取
        self.assertEqual(rec2["row_count"], 3)
        self.assertEqual(len(rec2["sub_results"]), 2)
        self.assertEqual(rec2["matched_datasets"], ["超音数数据集", "企业财报/收入数据集"])
        self.assertTrue(rec3["short_circuited"])
        # 验证 agentVersion=3 被正确透传到 parse / execute / executeDecomposed
        parse_calls = [payload for name, payload in client.calls if name == "parse"]
        self.assertTrue(all(c["agentVersion"] == 3 for c in parse_calls))
        # 验证临时会话已清理
        self.assertEqual(len(client.deleted_chats), 3)

        # 验证输出文件与 Markdown 渲染
        with tempfile.TemporaryDirectory() as tmp:
            outdir = Path(tmp) / "run_out"
            meta = {
                "started_at": "2026-12-16 23:00:00",
                "base_url": "http://mock.local",
                "dry_run": False,
                "agent_id": 7,
                "agent_name": "多数据集查询助手",
                "agent_version": 3,
                "agent_active_version": 3,
                "debug_enabled": True,
                "questions_source": "questions.multi_dataset.example.json",
            }
            summary_md, summary_json = run_eval.write_outputs(
                outdir, meta, [rec1, rec2, rec3], include_llm_io=True
            )
            self.assertTrue(summary_md.exists())
            self.assertTrue(summary_json.exists())
            self.assertTrue((outdir / "traces" / "S2-01.md").exists())
            self.assertTrue((outdir / "traces" / "S2-01.json").exists())

            md_text = (outdir / "traces" / "S2-01.md").read_text(encoding="utf-8")
            self.assertIn("全链路调试日志（Debug Trace）", md_text)
            self.assertIn("LLM 生成 SQL", md_text)
            self.assertIn("SELECT department, SUM(pv)", md_text)
            # 验证 request 走独立代码块渲染，且包含 ``` 时自动升级为 4 反引号围栏，不泄漏到 meta
            self.assertIn("- `request`:", md_text)
            self.assertIn("````text", md_text)
            self.assertNotIn("- `meta`:", md_text)

            summary_data = json.loads(summary_json.read_text(encoding="utf-8"))
            self.assertEqual(summary_data["metrics"]["passed"], 3)
            self.assertEqual(summary_data["metrics"]["trace_captured"], 3)

    def test_evaluation_guardrails_and_sanitization(self) -> None:
        client = FakeSupersonicClient()

        # 1. 未配置 expected 时，意外触发前置短路必须判定 FAIL（防止误拒答静默通过）
        unexpected_oos = run_eval.QuestionCase(case_id="U-01", question="今天天气怎么样")
        rec_oos = run_eval.run_single_case(
            client, unexpected_oos, 7, "多数据集查询助手", None, None, False, True, 1, True
        )
        self.assertFalse(rec_oos["passed"])
        self.assertTrue(any("前置拦截短路" in f for f in rec_oos["failures"]))

        # 2. 多数据集拆解仅部分成功（decompositionStatus=PARTIAL）必须判定 FAIL
        partial_dec = run_eval.QuestionCase(
            case_id="P-01", question="拆解部分失败测试", expected={"query_state": "SUCCESS"}
        )
        rec_partial = run_eval.run_single_case(
            client, partial_dec, 7, "多数据集查询助手", None, None, False, True, 1, True
        )
        self.assertFalse(rec_partial["passed"])
        self.assertTrue(any("PARTIAL" in f for f in rec_partial["failures"]))

        # 3. 即使显式配置 expected.query_state="SUCCESS"，Trace 中存在 FAILED 节点仍应判定 FAIL
        rec_trace_fail = dict(
            query_state="SUCCESS",
            parse_state="COMPLETED",
            biz_status="NONE",
            short_circuited=False,
            decomposed=False,
            row_count=1,
            trace_status="FAILED",
            trace_failed_nodes=["NL2SQL/Corrector: timeout"],
        )
        ok, fails = run_eval.evaluate_case_outcome(
            run_eval.QuestionCase(case_id="T-01", question="q", expected={"query_state": "SUCCESS"}),
            rec_trace_fail,
        )
        self.assertFalse(ok)
        self.assertTrue(any("失败节点" in f for f in fails))

        # 4. case_id 路径穿越清洗
        with tempfile.TemporaryDirectory() as tmp:
            qfile = Path(tmp) / "evil.json"
            qfile.write_text(json.dumps([{"id": "../etc/passwd", "question": "q1"}]), encoding="utf-8")
            qs = run_eval.load_question_set(str(qfile))
            self.assertNotIn("..", qs.cases[0].case_id)
            self.assertNotIn("/", qs.cases[0].case_id)

        # 5. Webapp 密码加密与登录回退
        self.assertEqual(run_eval._encrypt_webapp_password("123456"), "e6+jQ26AESREiBBuKM1u1A==")

    def test_dry_run_cli_end_to_end(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            outdir = Path(tmp) / "dry_run_out"
            rc = run_eval.main(
                [
                    "--dry-run",
                    "--questions",
                    str(SCRIPT_DIR / "questions.multi_dataset.example.json"),
                    "--outdir",
                    str(outdir),
                ]
            )
            self.assertEqual(rc, 0)
            self.assertTrue((outdir / "summary.md").exists())
            self.assertTrue((outdir / "traces" / "BIZ-01.md").exists())
            self.assertTrue((outdir / "traces" / "BIZ-01.json").exists())

    def test_result_comparator_normalization_and_modes(self) -> None:
        # 1. 数值容差、千分位字符串、午夜日期归一、bool 不误当 int
        gold = [
            {"dept": "sales", "dt": "2024-01-01", "val": "1,234.50", "flag": True},
            {"dept": "hr", "dt": "2024-01-02", "val": 80, "flag": False},
        ]
        actual = [
            {"dept": "hr", "dt": "2024-01-02 00:00:00", "val": 80.00001, "flag": 0},
            {"dept": "sales", "dt": "2024-01-01T00:00:00.000Z", "val": 1234.5001, "flag": 1},
        ]
        res_bool_strict = compare_result_sets(gold, actual)
        self.assertEqual(res_bool_strict["status"], "FAIL")

        actual_bool_ok = [
            {"dept": "hr", "dt": "2024-01-02 00:00:00", "val": 80.00001, "flag": False},
            {"dept": "sales", "dt": "2024-01-01T00:00:00.000Z", "val": 1234.5001, "flag": True},
        ]
        res_ok = compare_result_sets(gold, actual_bool_ok)
        self.assertEqual(res_ok["status"], "PASS", res_ok["reason"])

        # 2. 无序 multiset：重复行数量不一致必须 FAIL
        dup_gold = [{"dept": "sales", "pv": 10}, {"dept": "sales", "pv": 10}]
        dup_actual = [{"dept": "sales", "pv": 10}, {"dept": "hr", "pv": 10}]
        self.assertEqual(compare_result_sets(dup_gold, dup_actual)["status"], "FAIL")

        # 3. 有序比对：顺序颠倒必须 FAIL
        ord_gold = [{"dept": "sales", "pv": 120}, {"dept": "hr", "pv": 80}]
        ord_actual = [{"dept": "hr", "pv": 80}, {"dept": "sales", "pv": 120}]
        self.assertEqual(
            compare_result_sets(ord_gold, ord_actual, CompareOptions(ordered=True))["status"],
            "FAIL",
        )

        # 4. auto 自动列对齐 + 额外列容忍；exact_columns 拒绝额外列；values_only；subset
        gold_c = [{"company": "A", "revenue": 300}]
        actual_c = [{"company_name": "A", "rev": 300.0, "extra": "note"}]
        self.assertEqual(
            compare_result_sets(gold_c, actual_c, CompareOptions(mode="auto", allow_extra_columns=True))["status"],
            "PASS",
        )
        self.assertEqual(
            compare_result_sets(gold_c, actual_c, CompareOptions(mode="exact_columns"))["status"],
            "FAIL",
        )
        self.assertEqual(
            compare_result_sets(
                [{"a": "x", "b": 10}],
                [{"c2": 10, "c1": "x"}],
                CompareOptions(mode="values_only"),
            )["status"],
            "PASS",
        )
        self.assertEqual(
            compare_result_sets(
                [{"dept": "sales", "pv": 120}],
                [{"dept": "hr", "pv": 80}, {"dept": "sales", "pv": 120}],
                CompareOptions(subset=True),
            )["status"],
            "PASS",
        )

        # 5. 大额数值跨列名 auto 自动对齐（容差与 cells_equal 一致，依赖 rel_tol）
        big_gold = [{"company": "英伟达", "revenue": 27900000000}]
        big_actual = [{"comp_name": "英伟达", "total_rev": 27900000005, "extra_col": "ok"}]
        res_big = compare_result_sets(big_gold, big_actual, CompareOptions(mode="auto", allow_extra_columns=True))
        self.assertEqual(res_big["status"], "PASS", res_big["reason"])

    def test_llm_judge_parsing_messages_and_sanitization(self) -> None:
        # 1. 正常 JSON 与代码围栏包裹
        ok = parse_judge_response(
            '```json\n{"verdict":"PASS","score":92,"dimensions":{"sql_semantics":{"status":"PASS","reason":"ok"}},"issues":[],"summary":"准确"}\n```'
        )
        self.assertEqual(ok["status"], "PASS")
        self.assertEqual(ok["score"], 92)

        # 2. 非法文本容错
        err = parse_judge_response("这不是 JSON")
        self.assertEqual(err["status"], "ERROR")
        self.assertEqual(err["score"], 0)

        # 3. prompt 构建注入关键上下文
        case = run_eval.QuestionCase(
            case_id="J-01",
            dataset="超音数数据集",
            question="近7天各部门访问次数",
            expected={"query_state": "SUCCESS", "min_rows": 1, "semantic_rubric": "按部门汇总 PV"},
        )
        record = {
            "question": case.question,
            "matched_datasets": ["超音数数据集"],
            "query_sql": "SELECT department, SUM(pv) FROM s2_visit GROUP BY department",
            "row_count": 2,
            "sample_rows": [{"department": "sales", "pv": 120}],
            "text_summary": "sales 最高",
            "gt_eval": {"status": "FAIL", "source": "rows", "reason": "数值不一致"},
        }
        sys_p, user_p = build_judge_messages(case, record, "2026-12-20")
        self.assertIn("sql_semantics", sys_p)
        self.assertIn("OUT_OF_SCOPE", sys_p)
        self.assertIn("合法空结果", sys_p)
        self.assertIn("按部门汇总 PV", user_p)
        self.assertIn("用例预期契约", user_p)
        self.assertIn('"min_rows": 1', user_p)
        self.assertIn("2026-12-20", user_p)
        self.assertIn("SELECT department, SUM(pv)", user_p)
        self.assertIn("数值不一致", user_p)

    def test_multi_turn_session_grouping(self) -> None:
        client = FakeSupersonicClient()
        with tempfile.TemporaryDirectory() as tmp:
            qfile = Path(tmp) / "mt.json"
            qfile.write_text(
                json.dumps(
                    {
                        "agentName": "多数据集查询助手",
                        "datasets": [
                            {
                                "dataset": "企业数据集",
                                "questions": [
                                    {
                                        "id": "MT-01",
                                        "session": "MT-01",
                                        "tags": ["multi-turn"],
                                        "turns": [
                                            {"question": "第一轮问题"},
                                            {"question": "第二轮追问"},
                                            {"question": "第三轮对比"},
                                        ],
                                    },
                                    {"id": "SINGLE-01", "question": "独立单轮问题"},
                                ],
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            qs = run_eval.load_question_set(str(qfile))
            self.assertEqual(len(qs.cases), 4)
            units = run_eval._build_execution_units(qs.cases)
            self.assertEqual(len(units), 2)
            self.assertEqual(len(units[0]), 3)
            self.assertEqual(len(units[1]), 1)

            mt_results = run_eval._run_session_group(
                client, units[0], 7, "多数据集查询助手", None, None, False, True, 1, True
            )
            single_results = run_eval._run_session_group(
                client, units[1], 7, "多数据集查询助手", None, None, False, True, 1, True
            )
            mt_chat_ids = [rec["chat_id"] for _, rec in mt_results]
            self.assertEqual(len(set(mt_chat_ids)), 1)
            self.assertNotEqual(mt_chat_ids[0], single_results[0][1]["chat_id"])
            # 3轮多轮会话只创建和删除 1 次会话 + 单轮独立 1 次 = 共删除 2 次
            self.assertEqual(len(client.deleted_chats), 2)

        # 4. 配置脱敏不泄漏 apiKey 和 requestHeaders
        safe = sanitize_judge_meta(
            {
                "provider": "OPEN_AI",
                "baseUrl": "https://example.com/v1",
                "apiKey": "SECRET-KEY",
                "modelName": "judge-1",
                "requestHeaders": {"X-Token": "SECRET"},
            }
        )
        assert safe is not None
        self.assertNotIn("apiKey", safe)
        self.assertNotIn("requestHeaders", safe)
        self.assertEqual(safe["modelName"], "judge-1")

    def test_layer2_and_layer3_end_to_end(self) -> None:
        client = FakeSupersonicClient()

        # 1. expected.rows 数值不符 -> gt=FAIL -> passed=False
        case_rows_fail = run_eval.QuestionCase(
            case_id="GT-FAIL",
            dataset="超音数数据集",
            question="近7天各部门访问次数",
            expected={"rows": [{"department": "sales", "pv": 999}, {"department": "hr", "pv": 80}]},
        )
        rec_rows_fail = run_eval.run_single_case(
            client, case_rows_fail, 7, "多数据集查询助手", None, None, False, True, 1, True,
            judge_client=StubJudgeClient(), judge_mode="on",
        )
        self.assertTrue(rec_rows_fail["exec_passed"])
        self.assertEqual(rec_rows_fail["gt_status"], "FAIL")
        self.assertEqual(rec_rows_fail["judge_status"], "FAIL")
        self.assertFalse(rec_rows_fail["passed"])

        # 2. gold_s2sql + missing_gt 模式（有 GT 时跳过裁判）
        case_s2sql = run_eval.QuestionCase(
            case_id="GT-S2",
            dataset="超音数数据集",
            question="近7天各部门访问次数",
            expected={"gold_s2sql": "SELECT department, SUM(pv) FROM ds GROUP BY department"},
        )
        rec_s2sql = run_eval.run_single_case(
            client, case_s2sql, 7, "多数据集查询助手", None, None, False, True, 1, True,
            judge_client=StubJudgeClient(), judge_mode="missing_gt",
        )
        self.assertEqual(rec_s2sql["gt_status"], "PASS", rec_s2sql["gt_eval"])
        self.assertEqual(rec_s2sql["judge_status"], "SKIPPED")
        self.assertTrue(rec_s2sql["passed"])
        self.assertTrue(any(name == "execute_s2sql" for name, _ in client.calls))

        # 3. gold_sql 自动列对齐 + 容差匹配
        case_sql = run_eval.QuestionCase(
            case_id="GT-SQL",
            dataset="超音数数据集",
            question="近7天各部门访问次数",
            expected={"gold_sql": "SELECT dept, visits FROM t"},
        )
        rec_sql = run_eval.run_single_case(
            client, case_sql, 7, "多数据集查询助手", None, None, False, True, 1, True,
            judge_client=StubJudgeClient(), judge_mode="on",
        )
        self.assertEqual(rec_sql["gt_status"], "PASS", rec_sql["gt_eval"])
        self.assertEqual(rec_sql["judge_status"], "PASS")
        self.assertTrue(rec_sql["passed"])
        self.assertTrue(any(name == "execute_database_sql" for name, _ in client.calls))

        # 4. judge_min_score 与 judge_advisory
        low_judge = StubJudgeClient({"verdict": "PASS", "score": 72, "dimensions": {}, "issues": [], "summary": "偏低"})
        case_plain = run_eval.QuestionCase(case_id="J-LOW", dataset="超音数数据集", question="近7天各部门访问次数")
        rec_strict = run_eval.run_single_case(
            client, case_plain, 7, "多数据集查询助手", None, None, False, True, 1, True,
            judge_client=low_judge, judge_mode="on", judge_min_score=80, judge_advisory=False,
        )
        self.assertFalse(rec_strict["passed"])
        rec_adv = run_eval.run_single_case(
            client, case_plain, 7, "多数据集查询助手", None, None, False, True, 1, True,
            judge_client=low_judge, judge_mode="on", judge_min_score=80, judge_advisory=True,
        )
        self.assertTrue(rec_adv["passed"])

        # 5. summary 与 trace Markdown 渲染包含 GT 与语义裁判区块
        with tempfile.TemporaryDirectory() as tmp:
            outdir = Path(tmp) / "l23_out"
            meta = {
                "started_at": "2026-12-20 21:00:00",
                "base_url": "http://mock.local",
                "dry_run": False,
                "agent_id": 7,
                "agent_name": "多数据集查询助手",
                "agent_version": None,
                "agent_active_version": 1,
                "debug_enabled": True,
                "judge_mode": "on",
                "judge_meta": {"modelName": "stub-judge"},
            }
            s_md, s_json = run_eval.write_outputs(
                outdir, meta, [rec_rows_fail, rec_s2sql, rec_sql], include_llm_io=True
            )
            summary_md_text = s_md.read_text(encoding="utf-8")
            self.assertIn("数值校验(GT)", summary_md_text)
            self.assertIn("语义裁判(Judge)", summary_md_text)
            self.assertIn("数值校验准确率 (Layer 2 GT)", summary_md_text)
            trace_fail_md = (outdir / "traces" / "GT-FAIL.md").read_text(encoding="utf-8")
            self.assertIn("数值/结果集自动校验（Ground Truth）", trace_fail_md)
            self.assertIn("语义自动裁判（LLM-as-a-Judge）", trace_fail_md)
            summary_json_data = json.loads(s_json.read_text(encoding="utf-8"))
            self.assertEqual(summary_json_data["metrics"]["gt_evaluated"], 3)
            self.assertEqual(summary_json_data["metrics"]["gt_passed"], 2)
            self.assertEqual(summary_json_data["metrics"]["judge_evaluated"], 2)


if __name__ == "__main__":
    unittest.main()
