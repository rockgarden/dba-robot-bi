package com.tencent.supersonic.chat.server.parser;

import com.tencent.supersonic.chat.api.pojo.IntentDecision;
import com.tencent.supersonic.chat.api.pojo.request.ChatExecuteReq;
import com.tencent.supersonic.chat.api.pojo.response.QueryResult;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.parser.QueryPlanner;
import com.tencent.supersonic.chat.server.pojo.ExecuteContext;
import com.tencent.supersonic.chat.server.processor.execute.DataInterpretHelper;
import com.tencent.supersonic.chat.server.processor.execute.DataInterpretProcessor;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.common.trace.PipelineTraceContext;
import com.tencent.supersonic.common.trace.TraceNode;
import com.tencent.supersonic.headless.api.pojo.DataSetCandidateInfo;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import com.tencent.supersonic.headless.api.pojo.response.QueryState;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PipelineTraceConcurrencyAndCrossPlannerTest {

    @Test
    void runWithConcurrencyPropagatesPipelineTraceToParallelWorkers() {
        ExecutorService pool = Executors.newFixedThreadPool(3);
        try (PipelineTraceContext.SessionScope scope =
                PipelineTrace.open("PARSE", "并发测试", true)) {
            List<Supplier<String>> tasks = Arrays.asList(
                    () -> PipelineTrace.span("PARSING", "SubQuestion#1", "SUB_QUESTION", () -> "ok1"),
                    () -> PipelineTrace.span("PARSING", "SubQuestion#2", "SUB_QUESTION", () -> "ok2"),
                    () -> PipelineTrace.span("PARSING", "SubQuestion#3", "SUB_QUESTION", () -> "ok3"));

            List<String> results = QueryPlanner.runWithConcurrency(tasks, pool, 3);
            assertEquals(Arrays.asList("ok1", "ok2", "ok3"), results);

            TraceNode root = scope.finish();
            assertNotNull(root.getChildren());
            assertEquals(3, root.getChildren().size());
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void alignmentGateAllowsSharedDepartmentAndBlocksUnrelatedCompanyVsGenre() {
        DataSetSchema visitsSchema = new DataSetSchema();
        visitsSchema.setDataSet(SchemaElement.builder().id(1L).dataSetId(1L).name("超音数数据集").build());
        visitsSchema.setDimensions(new HashSet<>(Collections.singletonList(
                SchemaElement.builder().id(1L).name("部门").bizName("department").build())));

        DataSetSchema budgetSchema = new DataSetSchema();
        budgetSchema.setDataSet(SchemaElement.builder().id(4L).dataSetId(4L).name("部门预算数据集").build());
        budgetSchema.setDimensions(new HashSet<>(Collections.singletonList(
                SchemaElement.builder().id(41L).name("部门名称").bizName("dept_name").build())));

        DataSetCandidateInfo visitsCand = candidate(1L, "超音数数据集", 90.0, visitsSchema);
        DataSetCandidateInfo budgetCand = candidate(4L, "部门预算数据集", 88.0, budgetSchema);

        assertEquals("DEPARTMENT", QueryPlanner.detectAlignableEntityCategory(
                "统计各部门年度预算与访问次数之比", Arrays.asList(visitsCand, budgetCand)));

        // Unrelated datasets: 公司 vs 歌手流派
        DataSetSchema companySchema = new DataSetSchema();
        companySchema.setDataSet(SchemaElement.builder().id(2L).dataSetId(2L).name("企业数据集").build());
        companySchema.setDimensions(new HashSet<>(Arrays.asList(
                SchemaElement.builder().id(21L).name("公司名称").bizName("company_name").build(),
                SchemaElement.builder().id(22L).name("财年").bizName("year_time").build())));

        DataSetSchema singerSchema = new DataSetSchema();
        singerSchema.setDataSet(SchemaElement.builder().id(3L).dataSetId(3L).name("歌手数据集").build());
        singerSchema.setDimensions(new HashSet<>(Arrays.asList(
                SchemaElement.builder().id(31L).name("歌手名").bizName("singer_name").build(),
                SchemaElement.builder().id(32L).name("流派").bizName("genre").build())));

        DataSetCandidateInfo compCand = candidate(2L, "企业数据集", 85.0, companySchema);
        DataSetCandidateInfo singerCand = candidate(3L, "歌手数据集", 82.0, singerSchema);

        assertNull(QueryPlanner.detectAlignableEntityCategory(
                "对比2024年各公司的利润与各流派歌手的播放量之比",
                Arrays.asList(compCand, singerCand)));
    }

    @Test
    void skipDataInterpretFlagAndAlignmentHintsWorkAsExpected() {
        DataInterpretProcessor processor = new DataInterpretProcessor();
        ChatExecuteReq req = ChatExecuteReq.builder().skipDataInterpret(true).build();
        ExecuteContext ctx = new ExecuteContext(req);
        Agent agent = new Agent();
        agent.setChatAppConfig(Collections.singletonMap(DataInterpretProcessor.APP_KEY,
                ChatApp.builder().enable(true).build()));
        ctx.setAgent(agent);
        QueryResult qr = new QueryResult();
        qr.setQueryState(QueryState.SUCCESS);
        qr.setTextResult("ok");
        ctx.setResponse(qr);
        assertFalse(processor.accept(ctx));

        SemanticParseInfo parse = new SemanticParseInfo();
        Map<String, Object> props = new HashMap<>();
        props.put("crossDataSetAlignmentSummary", "自动实体对齐：人力资源部 ↔ HR (LLM_CONFIRMED)");
        parse.setProperties(props);
        ctx.setParseInfo(parse);
        String hints = DataInterpretHelper.buildRuleHints(ctx, 20);
        assertTrue(hints.contains("人力资源部 ↔ HR"));
    }

    private static DataSetCandidateInfo candidate(Long id, String name, double score,
            DataSetSchema schema) {
        DataSetCandidateInfo c = new DataSetCandidateInfo();
        c.setDataSetId(id);
        c.setDataSetName(name);
        c.setScore(score);
        c.setDataSetSchema(schema);
        return c;
    }
}
