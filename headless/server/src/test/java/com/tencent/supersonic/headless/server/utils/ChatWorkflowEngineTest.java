package com.tencent.supersonic.headless.server.utils;

import com.google.common.collect.Lists;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.common.trace.PipelineTraceContext;
import com.tencent.supersonic.common.trace.TraceNode;
import com.tencent.supersonic.headless.api.pojo.DataSetCandidateInfo;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaElementMatch;
import com.tencent.supersonic.headless.api.pojo.SchemaElementType;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import com.tencent.supersonic.headless.api.pojo.SemanticSchema;
import com.tencent.supersonic.headless.api.pojo.SqlInfo;
import com.tencent.supersonic.headless.api.pojo.enums.ChatWorkflowState;
import com.tencent.supersonic.headless.api.pojo.request.QueryNLReq;
import com.tencent.supersonic.headless.api.pojo.request.QuerySqlReq;
import com.tencent.supersonic.headless.api.pojo.request.SemanticQueryReq;
import com.tencent.supersonic.headless.api.pojo.response.ParseResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticTranslateResp;
import com.tencent.supersonic.headless.chat.ChatQueryContext;
import com.tencent.supersonic.headless.chat.corrector.LLMPhysicalSqlCorrector;
import com.tencent.supersonic.headless.chat.corrector.SemanticCorrector;
import com.tencent.supersonic.headless.chat.mapper.SchemaMapper;
import com.tencent.supersonic.headless.chat.parser.ParserConfig;
import com.tencent.supersonic.headless.chat.query.SemanticQuery;
import org.junit.jupiter.api.Test;

import java.util.Collections;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ChatWorkflowEngineTest {

    @Test
    void testLazyFallback_top1Succeeds_skipsOtherCandidatesAndPreservesCompletedState() {
        List<String> semanticCorrected = new CopyOnWriteArrayList<>();
        List<String> translated = new CopyOnWriteArrayList<>();
        List<String> physicalCorrected = new CopyOnWriteArrayList<>();

        SemanticQuery q1 = stubQuery("SQL_1");
        SemanticQuery q2 = stubQuery("SQL_2");
        SemanticQuery q3 = stubQuery("SQL_3");

        ChatWorkflowEngine engine = newEngine(
                ParserConfig.CANDIDATE_STRATEGY_LAZY_FALLBACK,
                Lists.newArrayList(
                        recordingSemanticCorrector(semanticCorrected),
                        recordingPhysicalCorrector(physicalCorrected)),
                Runnable::run,
                sql -> {
                    translated.add(sql);
                    if (sql.contains("SQL_1")) {
                        return SemanticTranslateResp.builder()
                                .isOk(true).querySQL("SELECT 1 FROM physical_t1").build();
                    }
                    return SemanticTranslateResp.builder()
                            .isOk(false).errMsg("bad sql: " + sql).build();
                });

        ChatQueryContext ctx = buildContext(Lists.newArrayList(q1, q2, q3));
        engine.start(ChatWorkflowState.S2SQL_CORRECTING, ctx);

        ParseResp resp = ctx.getParseResp();
        assertEquals(ParseResp.ParseState.COMPLETED, resp.getState());
        assertNull(resp.getErrorMsg());
        assertEquals(1, resp.getSelectedParses().size());
        assertSame(q1.getParseInfo(), resp.getSelectedParses().get(0));
        assertEquals(1, resp.getSelectedParses().get(0).getId());
        assertEquals(1, ctx.getCandidateQueries().size());

        assertEquals(Collections.singletonList("SQL_1"), semanticCorrected);
        assertEquals(Collections.singletonList("SQL_1_CORRECTED"), translated);
        assertEquals(Collections.singletonList("SELECT 1 FROM physical_t1"), physicalCorrected);
        assertEquals("SELECT 1 FROM physical_t1 /* phys */",
                q1.getParseInfo().getSqlInfo().getQuerySQL());
    }

    @Test
    void testLazyFallback_top1Fails_promotesSecondCandidateOnDemand() {
        List<String> semanticCorrected = new CopyOnWriteArrayList<>();
        List<String> translated = new CopyOnWriteArrayList<>();
        List<String> physicalCorrected = new CopyOnWriteArrayList<>();

        SemanticQuery q1 = stubQuery("SQL_1");
        SemanticQuery q2 = stubQuery("SQL_2");
        SemanticQuery q3 = stubQuery("SQL_3");

        ChatWorkflowEngine engine = newEngine(
                ParserConfig.CANDIDATE_STRATEGY_LAZY_FALLBACK,
                Lists.newArrayList(
                        recordingSemanticCorrector(semanticCorrected),
                        recordingPhysicalCorrector(physicalCorrected)),
                Runnable::run,
                sql -> {
                    translated.add(sql);
                    if (sql.contains("SQL_2")) {
                        return SemanticTranslateResp.builder()
                                .isOk(true).querySQL("SELECT 2 FROM physical_t2").build();
                    }
                    return SemanticTranslateResp.builder()
                            .isOk(false).errMsg("translate failed: " + sql).build();
                });

        ChatQueryContext ctx = buildContext(Lists.newArrayList(q1, q2, q3));
        TraceNode root;
        try (PipelineTraceContext.SessionScope scope =
                     PipelineTrace.open("PARSE", "LazyFallbackTest", true)) {
            engine.start(ChatWorkflowState.S2SQL_CORRECTING, ctx);
            root = scope.finish();
        }

        ParseResp resp = ctx.getParseResp();
        assertEquals(ParseResp.ParseState.COMPLETED, resp.getState());
        assertNull(resp.getErrorMsg());
        assertEquals(1, resp.getSelectedParses().size());
        assertSame(q2.getParseInfo(), resp.getSelectedParses().get(0));
        assertEquals(1, resp.getSelectedParses().get(0).getId());
        assertEquals(1, ctx.getCandidateQueries().size());
        assertSame(q2, ctx.getCandidateQueries().get(0));

        assertEquals(Lists.newArrayList("SQL_1", "SQL_2"), semanticCorrected);
        assertEquals(Lists.newArrayList("SQL_1_CORRECTED", "SQL_2_CORRECTED"), translated);
        assertEquals(Collections.singletonList("SELECT 2 FROM physical_t2"), physicalCorrected);
        assertEquals("SELECT 2 FROM physical_t2 /* phys */",
                q2.getParseInfo().getSqlInfo().getQuerySQL());

        TraceNode fallbackNode = findNodeByName(root, "FallbackCandidate#2");
        assertNotNull(fallbackNode);
        Map<String, Object> attrs = fallbackNode.getAttrs();
        assertNotNull(attrs);
        assertEquals(Boolean.TRUE, attrs.get("fallbackPromoted"));
        assertEquals(2, attrs.get("originalRank"));
    }

    @Test
    void testLazyFallback_allFail_setsFailedAndSkipsPhysicalCorrector() {
        List<String> physicalCorrected = new CopyOnWriteArrayList<>();

        SemanticQuery q1 = stubQuery("SQL_1");
        SemanticQuery q2 = stubQuery("SQL_2");

        ChatWorkflowEngine engine = newEngine(
                ParserConfig.CANDIDATE_STRATEGY_LAZY_FALLBACK,
                Lists.newArrayList(
                        recordingSemanticCorrector(new CopyOnWriteArrayList<>()),
                        recordingPhysicalCorrector(physicalCorrected)),
                Runnable::run,
                sql -> SemanticTranslateResp.builder()
                        .isOk(false).errMsg("err:" + sql).build());

        ChatQueryContext ctx = buildContext(Lists.newArrayList(q1, q2));
        engine.start(ChatWorkflowState.S2SQL_CORRECTING, ctx);

        ParseResp resp = ctx.getParseResp();
        assertEquals(ParseResp.ParseState.FAILED, resp.getState());
        assertNotNull(resp.getErrorMsg());
        assertTrue(resp.getErrorMsg().contains("err:SQL_1_CORRECTED"));
        assertTrue(resp.getErrorMsg().contains("err:SQL_2_CORRECTED"));
        assertTrue(physicalCorrected.isEmpty());
    }

    @Test
    void testAllParallel_partialSuccess_keepsSucceededInOrderWithoutStatePollution() {
        List<String> semanticCorrected = new CopyOnWriteArrayList<>();
        List<String> physicalCorrected = new CopyOnWriteArrayList<>();

        SemanticQuery q1 = stubQuery("SQL_1");
        SemanticQuery q2 = stubQuery("SQL_2");
        SemanticQuery q3 = stubQuery("SQL_3");

        ExecutorService pool = Executors.newFixedThreadPool(3);
        try {
            ChatWorkflowEngine engine = newEngine(
                    ParserConfig.CANDIDATE_STRATEGY_ALL_PARALLEL,
                    Lists.newArrayList(
                            recordingSemanticCorrector(semanticCorrected),
                            recordingPhysicalCorrector(physicalCorrected)),
                    pool,
                    sql -> {
                        if (sql.contains("SQL_2")) {
                            return SemanticTranslateResp.builder()
                                    .isOk(false).errMsg("candidate 2 invalid").build();
                        }
                        return SemanticTranslateResp.builder()
                                .isOk(true).querySQL("PHYS_" + sql).build();
                    });

            ChatQueryContext ctx = buildContext(Lists.newArrayList(q1, q2, q3));
            TraceNode root;
            try (PipelineTraceContext.SessionScope scope =
                         PipelineTrace.open("PARSE", "AllParallelTest", true)) {
                engine.start(ChatWorkflowState.S2SQL_CORRECTING, ctx);
                root = scope.finish();
            }

            ParseResp resp = ctx.getParseResp();
            assertEquals(ParseResp.ParseState.COMPLETED, resp.getState());
            assertNull(resp.getErrorMsg());
            assertEquals(2, resp.getSelectedParses().size());
            assertSame(q1.getParseInfo(), resp.getSelectedParses().get(0));
            assertSame(q3.getParseInfo(), resp.getSelectedParses().get(1));
            assertEquals(1, resp.getSelectedParses().get(0).getId());
            assertEquals(2, resp.getSelectedParses().get(1).getId());

            assertEquals(3, semanticCorrected.size());
            assertEquals(2, physicalCorrected.size());
            assertEquals("PHYS_SQL_1_CORRECTED /* phys */",
                    q1.getParseInfo().getSqlInfo().getQuerySQL());
            assertEquals("PHYS_SQL_3_CORRECTED /* phys */",
                    q3.getParseInfo().getSqlInfo().getQuerySQL());

            TraceNode translatingNode = findNodeByName(root, "SemanticTranslating");
            assertNotNull(translatingNode);
            assertEquals(3, translatingNode.getChildren().size());
            TraceNode candidate2 = findNodeByName(translatingNode, "Candidate#2");
            assertNotNull(candidate2);
            assertEquals(TraceNode.TraceStatus.FALLBACK, candidate2.getStatus());
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void testMultiFactRewrittenFlag_skipsPhysicalCorrectorWithoutMagicTableName() {
        List<String> physicalCorrected = new CopyOnWriteArrayList<>();
        SemanticQuery q1 = stubQuery("SQL_MULTI_FACT");
        String physicalSql = "WITH custom_fact_cte AS (SELECT 1) SELECT * FROM custom_fact_cte";

        ChatWorkflowEngine engine = newEngine(
                ParserConfig.CANDIDATE_STRATEGY_LAZY_FALLBACK,
                Lists.newArrayList(
                        recordingSemanticCorrector(new CopyOnWriteArrayList<>()),
                        recordingPhysicalCorrector(physicalCorrected)),
                Runnable::run,
                sql -> SemanticTranslateResp.builder()
                        .isOk(true)
                        .querySQL(physicalSql)
                        .multiFactRewritten(true)
                        .build());

        ChatQueryContext ctx = buildContext(Collections.singletonList(q1));
        engine.start(ChatWorkflowState.S2SQL_CORRECTING, ctx);

        assertEquals(ParseResp.ParseState.COMPLETED, ctx.getParseResp().getState());
        assertTrue(q1.getParseInfo().getSqlInfo().isMultiFactRewritten());
        assertTrue(physicalCorrected.isEmpty());
        assertEquals(physicalSql, q1.getParseInfo().getSqlInfo().getQuerySQL());
    }

    @Test
    void testPhysicalSqlContainingS2Fact1SubstringWithoutFlag_runsPhysicalCorrector() {
        List<String> physicalCorrected = new CopyOnWriteArrayList<>();
        SemanticQuery q1 = stubQuery("SQL_REGULAR");
        String physicalSql = "SELECT count(*) FROM biz_s2_fact_1_log";

        ChatWorkflowEngine engine = newEngine(
                ParserConfig.CANDIDATE_STRATEGY_LAZY_FALLBACK,
                Lists.newArrayList(
                        recordingSemanticCorrector(new CopyOnWriteArrayList<>()),
                        recordingPhysicalCorrector(physicalCorrected)),
                Runnable::run,
                sql -> SemanticTranslateResp.builder()
                        .isOk(true)
                        .querySQL(physicalSql)
                        .multiFactRewritten(false)
                        .fanOutRiskWarning("1:N/N:M fan-out guard skipped for [company]")
                        .build());

        ChatQueryContext ctx = buildContext(Collections.singletonList(q1));
        engine.start(ChatWorkflowState.S2SQL_CORRECTING, ctx);

        assertEquals(ParseResp.ParseState.COMPLETED, ctx.getParseResp().getState());
        assertFalse(q1.getParseInfo().getSqlInfo().isMultiFactRewritten());
        assertEquals("1:N/N:M fan-out guard skipped for [company]",
                q1.getParseInfo().getSqlInfo().getFanOutRiskWarning());
        assertEquals(Collections.singletonList(physicalSql), physicalCorrected);
        assertEquals(physicalSql + " /* phys */", q1.getParseInfo().getSqlInfo().getQuerySQL());
    }

    @Test
    void testNullWorkflowState_marksFailedInsteadOfSilentlyCompleting() {
        ChatWorkflowEngine engine = newEngine(
                ParserConfig.CANDIDATE_STRATEGY_LAZY_FALLBACK,
                Collections.emptyList(),
                Runnable::run,
                sql -> SemanticTranslateResp.builder().isOk(true).querySQL("SELECT 1").build());

        ChatQueryContext ctx = buildContext(Collections.emptyList());
        engine.start(null, ctx);

        assertEquals(ChatWorkflowState.FINISHED, ctx.getChatWorkflowState());
        assertEquals(ParseResp.ParseState.FAILED, ctx.getParseResp().getState());
        assertNotNull(ctx.getParseResp().getErrorMsg());
        assertTrue(ctx.getParseResp().getErrorMsg().contains("Unsupported chat workflow state"));
    }

    @Test
    void testChatWorkflowState_containsOnlyActiveStates() {
        List<String> names = Lists.newArrayList();
        for (ChatWorkflowState state : ChatWorkflowState.values()) {
            names.add(state.name());
        }
        assertFalse(names.contains("VALIDATING"));
        assertFalse(names.contains("SQL_CORRECTING"));
        assertFalse(names.contains("PROCESSING"));
    }

    @Test
    void rejectsHallucinatedFinalSqlBeforeTranslation() {
        List<String> translated = new CopyOnWriteArrayList<>();
        SemanticQuery invalid = stubQuery("SQL_BAD");
        ChatWorkflowEngine engine = newEngine(
                ParserConfig.CANDIDATE_STRATEGY_LAZY_FALLBACK,
                Collections.singletonList(recordingSemanticCorrector(
                        new CopyOnWriteArrayList<>())),
                Runnable::run,
                sql -> {
                    translated.add(sql);
                    return SemanticTranslateResp.builder()
                            .isOk(true).querySQL("SELECT 1 FROM physical_t1").build();
                });

        ChatQueryContext ctx = buildContext(Collections.singletonList(invalid));
        engine.start(ChatWorkflowState.S2SQL_CORRECTING, ctx);

        assertEquals(ParseResp.ParseState.FAILED, ctx.getParseResp().getState());
        assertTrue(translated.isEmpty());
        assertNotNull(ctx.getParseResp().getErrorMsg());
        assertTrue(ctx.getParseResp().getErrorMsg().contains("完整性校验失败"));
    }

    @Test
    void testPerformMapping_refreshesCandidateElementMatchesAfterDownstreamMappersWriteValues() {
        SchemaMapper frontAgentMapper = queryCtx -> {
            DataSetCandidateInfo candidate = new DataSetCandidateInfo();
            candidate.setDataSetId(1L);
            candidate.setDataSetName("超音数数据集");
            candidate.setElementMatches(Collections.emptyList());
            queryCtx.setDataSetCandidates(Collections.singletonList(candidate));
            SchemaElement ds = SchemaElement.builder()
                    .id(1L).dataSetId(1L).name("超音数数据集")
                    .type(SchemaElementType.DATASET).build();
            queryCtx.getMapInfo().setMatchedElements(1L, Lists.newArrayList(
                    SchemaElementMatch.builder().element(ds).word("超音数数据集")
                            .detectWord("超音数数据集").similarity(0.95).llmMatched(true).build()));
        };
        SchemaMapper downstreamValueMapper = queryCtx -> {
            SchemaElement hrVal = SchemaElement.builder()
                    .id(101L).dataSetId(1L).name("部门")
                    .type(SchemaElementType.VALUE).build();
            queryCtx.getMapInfo().getMatchedElements(1L).add(
                    SchemaElementMatch.builder().element(hrVal).word("HR")
                            .detectWord("人力资源部").similarity(0.95).llmMatched(true).build());
        };

        ChatWorkflowEngine engine = new ChatWorkflowEngine(
                Lists.newArrayList(frontAgentMapper, downstreamValueMapper),
                Collections.emptyList(),
                Collections.emptyList(),
                Runnable::run);

        ChatQueryContext ctx = buildContext(Collections.emptyList());
        engine.start(ChatWorkflowState.MAPPING, ctx);

        assertEquals(1, ctx.getDataSetCandidates().size());
        List<SchemaElementMatch> refreshed = ctx.getDataSetCandidates().get(0).getElementMatches();
        assertTrue(refreshed.stream().anyMatch(m ->
                SchemaElementType.VALUE.equals(m.getElement().getType())
                        && "HR".equals(m.getWord())));
    }

    private ChatWorkflowEngine newEngine(String strategy,
            List<SemanticCorrector> correctors,
            Executor executor,
            Function<String, SemanticTranslateResp> translator) {
        return new ChatWorkflowEngine(Collections.emptyList(), Collections.emptyList(),
                correctors, executor) {
            @Override
            protected String resolveCandidateStrategy() {
                return strategy;
            }

            @Override
            protected SemanticQuery createSemanticQuery(SemanticParseInfo parseInfo) {
                return stubQuery(parseInfo.getSqlInfo().getParsedS2SQL());
            }

            @Override
            protected SemanticTranslateResp translateSemanticQuery(SemanticQueryReq req, User user) {
                QuerySqlReq sqlReq = (QuerySqlReq) req;
                return translator.apply(extractTestSqlMarker(sqlReq.getSql()));
            }
        };
    }

    private ChatQueryContext buildContext(List<SemanticQuery> candidateQueries) {
        QueryNLReq req = new QueryNLReq();
        req.setQueryText("test question");
        req.setUser(User.getDefaultUser());
        ChatQueryContext ctx = new ChatQueryContext(req);
        ctx.setCandidateQueries(candidateQueries);
        ParseResp parseResp = new ParseResp("test question");
        parseResp.setState(ParseResp.ParseState.PENDING);
        ctx.setParseResp(parseResp);
        DataSetSchema schema = new DataSetSchema();
        schema.setDataSet(SchemaElement.builder().id(1L).dataSetId(1L).name("测试数据集")
                .bizName("test_dataset").type(SchemaElementType.DATASET).build());
        schema.setMetrics(new HashSet<>(Arrays.asList(
                SchemaElement.builder().id(11L).dataSetId(1L).name("SQL_1_CORRECTED")
                        .type(SchemaElementType.METRIC).build(),
                SchemaElement.builder().id(12L).dataSetId(1L).name("SQL_2_CORRECTED")
                        .type(SchemaElementType.METRIC).build(),
                SchemaElement.builder().id(13L).dataSetId(1L).name("SQL_3_CORRECTED")
                        .type(SchemaElementType.METRIC).build(),
                SchemaElement.builder().id(14L).dataSetId(1L).name("SQL_MULTI_FACT_CORRECTED")
                        .type(SchemaElementType.METRIC).build(),
                SchemaElement.builder().id(15L).dataSetId(1L).name("SQL_REGULAR_CORRECTED")
                        .type(SchemaElementType.METRIC).build())));
        ctx.setSemanticSchema(new SemanticSchema(Collections.singletonList(schema)));
        return ctx;
    }

    private SemanticCorrector recordingSemanticCorrector(List<String> sink) {
        return (chatQueryContext, semanticParseInfo) -> {
            String parsed = semanticParseInfo.getSqlInfo().getParsedS2SQL();
            String marker = extractTestSqlMarker(parsed);
            sink.add(marker);
            semanticParseInfo.getSqlInfo().setCorrectedS2SQL(
                    "SELECT " + marker + "_CORRECTED FROM test_dataset");
        };
    }

    private static String extractTestSqlMarker(String sql) {
        if (sql.startsWith("SELECT ") && sql.endsWith(" FROM test_dataset")) {
            return sql.substring("SELECT ".length(), sql.length() - " FROM test_dataset".length());
        }
        return sql;
    }

    private LLMPhysicalSqlCorrector recordingPhysicalCorrector(List<String> sink) {
        return new LLMPhysicalSqlCorrector() {
            @Override
            public void correct(ChatQueryContext chatQueryContext,
                    SemanticParseInfo semanticParseInfo) {
                String before = semanticParseInfo.getSqlInfo().getQuerySQL();
                sink.add(before);
                semanticParseInfo.getSqlInfo().setCorrectedQuerySQL(before + " /* phys */");
            }
        };
    }

    private SemanticQuery stubQuery(String parsedSql) {
        SemanticParseInfo parseInfo = new SemanticParseInfo();
        parseInfo.setQueryMode("LLM_S2SQL");
        parseInfo.setDataSet(SchemaElement.builder().id(1L).dataSetId(1L).name("测试数据集")
                .type(SchemaElementType.DATASET).build());
        SqlInfo sqlInfo = new SqlInfo();
        sqlInfo.setParsedS2SQL("SELECT " + parsedSql + " FROM test_dataset");
        parseInfo.setSqlInfo(sqlInfo);
        return new SemanticQuery() {
            private SemanticParseInfo info = parseInfo;

            @Override
            public String getQueryMode() {
                return "LLM_S2SQL";
            }

            @Override
            public SemanticQueryReq buildSemanticQueryReq() {
                QuerySqlReq req = new QuerySqlReq();
                String activeSql = info.getSqlInfo().getCorrectedS2SQL() != null
                        ? info.getSqlInfo().getCorrectedS2SQL()
                        : info.getSqlInfo().getParsedS2SQL();
                req.setSql(activeSql);
                return req;
            }

            @Override
            public void buildS2Sql(DataSetSchema dataSetSchema) {
            }

            @Override
            public SemanticParseInfo getParseInfo() {
                return info;
            }

            @Override
            public void setParseInfo(SemanticParseInfo semanticParseInfo) {
                this.info = semanticParseInfo;
            }
        };
    }

    private TraceNode findNodeByName(TraceNode node, String name) {
        if (node == null) {
            return null;
        }
        if (name.equals(node.getName())) {
            return node;
        }
        if (node.getChildren() != null) {
            for (TraceNode child : node.getChildren()) {
                TraceNode found = findNodeByName(child, name);
                if (found != null) {
                    return found;
                }
            }
        }
        return null;
    }
}
