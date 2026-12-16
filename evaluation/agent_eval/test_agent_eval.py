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
        self.assertEqual(len(qs.cases), 3)
        self.assertEqual(qs.cases[0].case_id, "S2-01")
        self.assertEqual(qs.cases[0].dataset, "超音数数据集")
        self.assertIn("近7天超音数各部门的访问次数", qs.cases[0].question)
        self.assertIn("2024年哪些公司的收入超过250亿", qs.cases[2].question)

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


if __name__ == "__main__":
    unittest.main()
