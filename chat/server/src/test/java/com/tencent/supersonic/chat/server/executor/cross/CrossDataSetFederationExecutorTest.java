package com.tencent.supersonic.chat.server.executor.cross;

import com.tencent.supersonic.chat.api.pojo.response.QueryResult;
import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.common.pojo.QueryColumn;
import com.tencent.supersonic.headless.api.pojo.CrossDataSetSynthesisSpec;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.QueryState;
import com.tencent.supersonic.headless.api.pojo.response.SemanticQueryResp;
import com.tencent.supersonic.headless.chat.parser.ParserConfig;
import com.tencent.supersonic.headless.server.service.DatabaseService;
import dev.langchain4j.model.chat.ChatLanguageModel;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CrossDataSetFederationExecutorTest {

    private CrossDataSetFederationExecutor executor;

    @BeforeEach
    void setUp() {
        CrossDataSetEntityBridge.clearCacheForTest();
        executor = new CrossDataSetFederationExecutor();
    }

    @Test
    void executesBilingualDepartmentBudgetRatioSynthesisInSandboxedDuckDbWithExplainRetry() {
        QueryResult budgetQr = buildResult(
                Arrays.asList(col("dept_name", "VARCHAR", "CATEGORY"),
                        col("annual_budget", "DOUBLE", "NUMBER")),
                Arrays.asList(
                        row("dept_name", "人力资源部", "annual_budget", 120.0),
                        row("dept_name", "销售部", "annual_budget", 320.0),
                        row("dept_name", "市场部", "annual_budget", 340.0),
                        row("dept_name", "战略部", "annual_budget", 200.0)));
        QueryResult visitsQr = buildResult(
                Arrays.asList(col("department", "VARCHAR", "CATEGORY"),
                        col("pv", "BIGINT", "NUMBER")),
                Arrays.asList(
                        row("department", "HR", "pv", 80L),
                        row("department", "sales", "pv", 161L),
                        row("department", "marketing", "pv", 169L),
                        row("department", "strategy", "pv", 101L)));

        CrossDataSetSynthesisSpec spec = CrossDataSetSynthesisSpec.builder()
                .enabled(true)
                .entityCategory("DEPARTMENT")
                .synthesisGoal("统计各部门年度预算、超音数访问次数和单次访问平均预算")
                .tables(Arrays.asList(
                        CrossDataSetSynthesisSpec.FetchTableSpec.builder()
                                .subQuestionId(1).tableAlias("t_1").dataSetId(4L)
                                .dataSetName("部门预算数据集").joinKey("dept_name")
                                .rewrittenQuestion("各部门年度预算").build(),
                        CrossDataSetSynthesisSpec.FetchTableSpec.builder()
                                .subQuestionId(2).tableAlias("t_2").dataSetId(1L)
                                .dataSetName("超音数数据集").joinKey("department")
                                .rewrittenQuestion("各部门访问次数").build()))
                .build();

        List<CrossDataSetFederationExecutor.FetchTableBundle> bundles = Arrays.asList(
                CrossDataSetFederationExecutor.FetchTableBundle.builder()
                        .tableSpec(spec.getTables().get(0)).queryResult(budgetQr).build(),
                CrossDataSetFederationExecutor.FetchTableBundle.builder()
                        .tableSpec(spec.getTables().get(1)).queryResult(visitsQr).build());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        // Call 1: EntityBridge L2 alignment; Call 2: bad column name (triggers EXPLAIN retry); Call 3: valid PG SQL with backticks (auto-normalized!)
        when(mockModel.generate(anyString())).thenReturn(
                "{\"人力资源部\":\"HR\",\"销售部\":\"sales\",\"市场部\":\"marketing\",\"战略部\":\"strategy\"}",
                "{\"sql\": \"SELECT t_1.\\\"_join_key\\\", t_1.\\\"wrong_col\\\" FROM t_1\"}",
                "{\"sql\": \"SELECT COALESCE(t_1.`_join_key`, t_2.`_join_key`) AS `部门`, "
                        + "t_1.`annual_budget` AS `年度预算`, t_2.`pv` AS `访问次数`, "
                        + "ROUND(CAST(t_1.`annual_budget` AS DOUBLE PRECISION) / NULLIF(CAST(t_2.`pv` AS DOUBLE PRECISION), 0), 4) AS `单次访问平均预算` "
                        + "FROM t_1 FULL OUTER JOIN t_2 ON t_1.`_join_key` = t_2.`_join_key` "
                        + "ORDER BY `年度预算` DESC\"}");

        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            CrossDataSetFederationExecutor.SynthesisOutcome outcome = executor.execute(
                    4, 1001L, spec, bundles, null, null,
                    ParserConfig.CROSS_DATASET_MODE_AUTO, 5000, 50);

            assertEquals("DUCKDB_MEMORY", outcome.getExecutionPath());
            assertEquals(QueryState.SUCCESS, outcome.getQueryResult().getQueryState());
            assertEquals(4, outcome.getQueryResult().getQueryResults().size());
            // Backticks were normalized to PG double quotes
            assertFalse(outcome.getSynthesisSql().contains("`"));
            assertTrue(outcome.getSynthesisSql().contains("\"_join_key\""));

            Map<String, Object> topRow = outcome.getQueryResult().getQueryResults().get(0);
            assertEquals("市场部", topRow.get("部门"));
            assertEquals(340.0, ((Number) topRow.get("年度预算")).doubleValue(), 0.001);
            assertEquals(169L, ((Number) topRow.get("访问次数")).longValue());
            assertEquals(2.0118, ((Number) topRow.get("单次访问平均预算")).doubleValue(), 0.001);

            Map<String, Object> hrRow = outcome.getQueryResult().getQueryResults().get(3);
            assertEquals("人力资源部", hrRow.get("部门"));
            assertEquals(1.5, ((Number) hrRow.get("单次访问平均预算")).doubleValue(), 0.001);
        }
    }

    @Test
    void sandboxBlocksExternalFileReadAndSqlValidatorBlocksUnauthorizedTables() throws SQLException {
        // 1. SQL validator blocks read_csv and unauthorized table names
        assertThrows(IllegalArgumentException.class,
                () -> CrossDataSetSqlGenerator.validateSynthesisSql(
                        "SELECT * FROM read_csv('/etc/passwd')", Set.of("t_1", "t_2")));
        assertThrows(IllegalArgumentException.class,
                () -> CrossDataSetSqlGenerator.validateSynthesisSql(
                        "SELECT * FROM s2_user_department", Set.of("t_1", "t_2")));

        // 2. Even directly on the DuckDB connection, enable_external_access=false blocks file access
        try (Connection conn = CrossDataSetFederationExecutor.openSandboxedDuckDbConnection();
             Statement stmt = conn.createStatement()) {
            assertThrows(SQLException.class,
                    () -> stmt.executeQuery("SELECT * FROM read_csv_auto('/etc/hosts')"));
        }
    }

    @Test
    void normalizesPostgresIdentifiersWithoutMutatingStringLiterals() {
        String input = "SELECT `部门` FROM t_1 WHERE `部门` != 'keep `literal` intact'";
        String normalized = CrossDataSetSqlGenerator.normalizePostgresIdentifiers(input);
        assertEquals("SELECT \"部门\" FROM t_1 WHERE \"部门\" != 'keep `literal` intact'", normalized);
    }

    @Test
    void buildsAndExecutesPostgresCtePushdownWhenSharedPgDatabaseConfigured() {
        DatabaseResp pgDb = new DatabaseResp();
        pgDb.setId(99L);
        pgDb.setType("postgresql");

        QueryResult r1 = buildResult(
                Arrays.asList(col("dept", "VARCHAR", "CATEGORY"), col("budget", "DOUBLE", "NUMBER")),
                Collections.singletonList(row("dept", "HR", "budget", 120.0)));
        QueryResult r2 = buildResult(
                Arrays.asList(col("dept", "VARCHAR", "CATEGORY"), col("pv", "BIGINT", "NUMBER")),
                Collections.singletonList(row("dept", "HR", "pv", 80L)));

        CrossDataSetSynthesisSpec spec = CrossDataSetSynthesisSpec.builder()
                .enabled(true).entityCategory("DEPARTMENT").synthesisGoal("预算与访问对比")
                .tables(Arrays.asList(
                        CrossDataSetSynthesisSpec.FetchTableSpec.builder()
                                .subQuestionId(1).tableAlias("t_1").dataSetId(4L)
                                .dataSetName("部门预算").joinKey("dept").build(),
                        CrossDataSetSynthesisSpec.FetchTableSpec.builder()
                                .subQuestionId(2).tableAlias("t_2").dataSetId(1L)
                                .dataSetName("超音数").joinKey("dept").build()))
                .build();

        List<CrossDataSetFederationExecutor.FetchTableBundle> bundles = Arrays.asList(
                CrossDataSetFederationExecutor.FetchTableBundle.builder()
                        .tableSpec(spec.getTables().get(0)).queryResult(r1)
                        .physicalDatabase(pgDb)
                        .physicalSql("SELECT dept, SUM(budget) AS budget FROM pg_budget GROUP BY dept LIMIT 1000")
                        .build(),
                CrossDataSetFederationExecutor.FetchTableBundle.builder()
                        .tableSpec(spec.getTables().get(1)).queryResult(r2)
                        .physicalDatabase(pgDb)
                        .physicalSql("SELECT dept, COUNT(1) AS pv FROM pg_visits GROUP BY dept ORDER BY pv DESC LIMIT 10")
                        .build());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        when(mockModel.generate(anyString())).thenReturn(
                "{\"sql\": \"SELECT t_1.\\\"_join_key\\\", t_1.\\\"budget\\\", t_2.\\\"pv\\\" "
                        + "FROM t_1 FULL OUTER JOIN t_2 ON t_1.\\\"_join_key\\\" = t_2.\\\"_join_key\\\"\"}");

        DatabaseService mockDbService = mock(DatabaseService.class);
        SemanticQueryResp pgResp = new SemanticQueryResp();
        pgResp.setColumns(Arrays.asList(col("_join_key", "VARCHAR", "CATEGORY"),
                col("budget", "DOUBLE", "NUMBER"), col("pv", "BIGINT", "NUMBER")));
        pgResp.setResultList(Collections.singletonList(row("_join_key", "HR", "budget", 120.0)));
        when(mockDbService.executeSql(anyString(), eq(pgDb))).thenReturn(pgResp);

        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            CrossDataSetFederationExecutor.SynthesisOutcome outcome = executor.execute(
                    4, 1002L, spec, bundles, null, mockDbService,
                    ParserConfig.CROSS_DATASET_MODE_PG_CTE_PUSHDOWN, 5000, 50);

            assertEquals("PG_CTE_PUSHDOWN", outcome.getExecutionPath());
            // Unordered LIMIT 1000 stripped, ordered LIMIT 10 preserved
            assertFalse(outcome.getSynthesisSql().contains("LIMIT 1000"));
            assertTrue(outcome.getSynthesisSql().contains("ORDER BY pv DESC LIMIT 10"));
            verify(mockDbService).executeSql(anyString(), eq(pgDb));
        }
    }

    private static QueryColumn col(String name, String type, String showType) {
        QueryColumn c = new QueryColumn();
        c.setName(name);
        c.setBizName(name);
        c.setType(type);
        c.setShowType(showType);
        return c;
    }

    private static Map<String, Object> row(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put(String.valueOf(kv[i]), kv[i + 1]);
        }
        return m;
    }

    private static QueryResult buildResult(List<QueryColumn> cols, List<Map<String, Object>> rows) {
        QueryResult qr = new QueryResult();
        qr.setQueryState(QueryState.SUCCESS);
        qr.setQueryColumns(cols);
        qr.setQueryResults(rows);
        return qr;
    }
}
