package com.tencent.supersonic.headless.core.translator.parser.calcite;

import com.google.common.collect.Lists;
import com.google.common.collect.Sets;
import com.tencent.supersonic.common.jsqlparser.SqlReplaceHelper;
import com.tencent.supersonic.common.pojo.enums.EngineType;
import com.tencent.supersonic.headless.api.pojo.Dimension;
import com.tencent.supersonic.headless.api.pojo.Field;
import com.tencent.supersonic.headless.api.pojo.Identify;
import com.tencent.supersonic.headless.api.pojo.Measure;
import com.tencent.supersonic.headless.api.pojo.ModelDetail;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.enums.IdentifyType;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.DimSchemaResp;
import com.tencent.supersonic.headless.api.pojo.response.MetricSchemaResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.core.pojo.JoinRelation;
import com.tencent.supersonic.headless.core.pojo.Ontology;
import com.tencent.supersonic.headless.core.pojo.OntologyQuery;
import com.tencent.supersonic.headless.core.pojo.QueryStatement;
import com.tencent.supersonic.headless.core.pojo.SqlQuery;
import com.tencent.supersonic.headless.core.translator.optimizer.ResultLimitOptimizer;
import com.tencent.supersonic.headless.core.translator.parser.OntologyQueryParser;
import com.tencent.supersonic.headless.core.translator.parser.RuntimeOptions;
import com.tencent.supersonic.headless.core.translator.parser.calcite.ParentGrainFanOutRewriter.RewriteResult;
import com.tencent.supersonic.headless.core.translator.parser.calcite.ParentGrainFanOutRewriter.Status;
import org.apache.commons.lang3.tuple.Triple;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ParentGrainFanOutRewriterTest {

    private final ParentGrainFanOutRewriter rewriter = new ParentGrainFanOutRewriter();

    @Test
    void testQ7ExactRepro_eliminates2xFanOutAndExecutesInDuckDb() throws Exception {
        Ontology ontology = buildCompanyOntology();
        OntologyQuery oq = buildCompanyTurnoverWithYearQuery(ontology);

        String preSql = "SELECT company_name, SUM(annual_turnover) AS `年营业额` "
                + "FROM t_2 WHERE year_time = '2024' "
                + "GROUP BY company_name "
                + "HAVING SUM(annual_turnover) > 25000000000 "
                + "ORDER BY `年营业额` DESC";
        Map<String, String> metricExprs =
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)");

        QueryStatement stmt = buildStatement(ontology, oq, preSql, metricExprs, true);
        RewriteResult res = rewriter.tryRewrite(stmt, newSqlBuilder(ontology));

        assertEquals(Status.REWRITTEN, res.getStatus());
        assertTrue(res.getSql().contains("s2_fan_keys"));
        assertTrue(res.getSql().contains("s2_parent_base"));
        assertTrue(res.getSql().contains("_s2_pk_1"));

        try (Connection conn = DriverManager.getConnection("jdbc:duckdb:");
                Statement st = conn.createStatement()) {
            seedDemoCompanyData(st);
            try (ResultSet rs = st.executeQuery(res.getSql().replace('`', '"'))) {
                assertRow(rs, "特斯拉", 376800000000L);
                assertRow(rs, "谷歌", 321600000000L);
                assertRow(rs, "微软", 102300000000L);
                assertRow(rs, "英伟达", 67500000000L);
                assertRow(rs, "亚马逊", 28800000000L);
                assertFalse(rs.next());
            }
        }

        // End-to-end through OntologyQueryParser sets multiFactRewritten=true and simplifiedSql
        QueryStatement parserStmt = buildStatement(ontology, oq, preSql, metricExprs, true);
        parserStmt.setLimit(1000);
        new OntologyQueryParser().parse(parserStmt);
        assertTrue(parserStmt.isMultiFactRewritten());
        assertNotNull(parserStmt.getSqlQuery().getSimplifiedSql());
        assertTrue(parserStmt.getSqlQuery().getSimplifiedSql().contains("s2_fan_keys"));

        // Verify ResultLimitOptimizer works cleanly on rewritten SQL
        parserStmt.setSql(parserStmt.getSqlQuery().getSimplifiedSql());
        ResultLimitOptimizer limitOptimizer = new ResultLimitOptimizer();
        assertTrue(limitOptimizer.accept(parserStmt));
        limitOptimizer.rewrite(parserStmt);
        assertTrue(parserStmt.getSql().endsWith(" LIMIT 1000"));
        try (Connection conn = DriverManager.getConnection("jdbc:duckdb:");
                Statement st = conn.createStatement()) {
            seedDemoCompanyData(st);
            try (ResultSet rs = st.executeQuery(parserStmt.getSql().replace('`', '"'))) {
                assertRow(rs, "特斯拉", 376800000000L);
            }
        }
    }

    @Test
    void testMetricFilterInWhere_liftedToHavingThenGuardedAgainst1ToNFanOut() throws Exception {
        Ontology ontology = buildCompanyOntology();
        OntologyQuery oq = buildCompanyTurnoverWithYearQuery(ontology);

        // Mirrors q3 S2SQL when LLM places metric filter in WHERE without GROUP BY
        String rawS2Sql = "SELECT company_name, annual_turnover FROM t_2 "
                + "WHERE year_time = '2024' AND annual_turnover > 25000000000 "
                + "ORDER BY annual_turnover DESC";
        Map<String, String> metricExprs =
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)");

        String normalizedPreSql = SqlReplaceHelper.moveAggregatedMetricsFromWhereToHaving(
                "t_2", rawS2Sql, metricExprs);
        QueryStatement stmt = buildStatement(ontology, oq, normalizedPreSql, metricExprs, true);

        RewriteResult res = rewriter.tryRewrite(stmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, res.getStatus());

        try (Connection conn = DriverManager.getConnection("jdbc:duckdb:");
                Statement st = conn.createStatement()) {
            seedDemoCompanyData(st);
            try (ResultSet rs = st.executeQuery(res.getSql().replace('`', '"'))) {
                assertRow(rs, "特斯拉", 376800000000L);
                assertRow(rs, "谷歌", 321600000000L);
                assertRow(rs, "微软", 102300000000L);
                assertRow(rs, "英伟达", 67500000000L);
                assertRow(rs, "亚马逊", 28800000000L);
                assertFalse(rs.next());
            }
        }
    }

    @Test
    void testUnequalChildCounts_fixesAvgAndHavingThreshold() throws Exception {
        Ontology ontology = buildCompanyOntology();
        OntologyQuery oq = buildCompanyTurnoverWithYearQuery(ontology);

        // Global AVG without GROUP BY: Company A (200亿, 2 brands) + Company B (400亿, 3 brands)
        // Flat join gives (200*2 + 400*3)/5 = 320亿; true parent grain AVG = (200+400)/2 = 300亿.
        String avgSql = "SELECT AVG(annual_turnover) AS avg_turnover FROM t_2 WHERE year_time = '2024'";
        QueryStatement avgStmt = buildStatement(ontology, oq, avgSql,
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        // Note: preMetricExprSql uses AVG explicitly; metricExprMap empty for custom AVG check
        avgStmt.getSqlQuery().setMetricExprMap(Collections.emptyMap());

        RewriteResult avgRes = rewriter.tryRewrite(avgStmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, avgRes.getStatus());

        // HAVING > 250亿: Company A (200亿 * 2 = 400亿 under flat join) must NOT pass!
        String havingSql = "SELECT company_name, SUM(annual_turnover) AS total_turnover "
                + "FROM t_2 WHERE year_time = '2024' "
                + "GROUP BY company_name HAVING SUM(annual_turnover) > 25000000000";
        QueryStatement havingStmt = buildStatement(ontology, oq, havingSql,
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        RewriteResult havingRes = rewriter.tryRewrite(havingStmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, havingRes.getStatus());

        try (Connection conn = DriverManager.getConnection("jdbc:duckdb:");
                Statement st = conn.createStatement()) {
            st.execute("CREATE TABLE company (company_id VARCHAR, company_name VARCHAR, "
                    + "headquarter_address VARCHAR, annual_turnover BIGINT, employee_count BIGINT)");
            st.execute("CREATE TABLE brand (brand_id VARCHAR, company_id VARCHAR, brand_name VARCHAR)");
            st.execute("CREATE TABLE brand_revenue (brand_id VARCHAR, year_time VARCHAR, revenue BIGINT)");

            st.execute("INSERT INTO company VALUES "
                    + "('c1', 'Alpha', 'CA', 20000000000, 100), "
                    + "('c2', 'Beta', 'NY', 40000000000, 200)");
            st.execute("INSERT INTO brand VALUES "
                    + "('b1', 'c1', 'A1'), ('b2', 'c1', 'A2'), "
                    + "('b3', 'c2', 'B1'), ('b4', 'c2', 'B2'), ('b5', 'c2', 'B3')");
            st.execute("INSERT INTO brand_revenue VALUES "
                    + "('b1', '2024', 10), ('b2', '2024', 10), "
                    + "('b3', '2024', 10), ('b4', '2024', 10), ('b5', '2024', 10)");

            try (ResultSet rs = st.executeQuery(avgRes.getSql().replace('`', '"'))) {
                assertTrue(rs.next());
                assertEquals(30000000000.0, rs.getDouble("avg_turnover"), 0.01);
                assertFalse(rs.next());
            }

            try (ResultSet rs = st.executeQuery(havingRes.getSql().replace('`', '"'))) {
                assertTrue(rs.next());
                assertEquals("Beta", rs.getString("company_name"));
                assertEquals(40000000000L, rs.getLong("total_turnover"));
                assertFalse(rs.next());
            }
        }
    }

    @Test
    void testSelectAndGroupByPrimaryKey_noColumnAmbiguity() throws Exception {
        Ontology ontology = buildCompanyOntology();
        OntologyQuery oq = buildCompanyTurnoverWithYearQuery(ontology);
        oq.getDimensionMap().get("company").add(findDim(ontology, "company", "company_id"));

        String preSql = "SELECT company_id, company_name, SUM(annual_turnover) AS total_turnover "
                + "FROM t_2 WHERE year_time = '2024' "
                + "GROUP BY company_id, company_name ORDER BY total_turnover DESC LIMIT 2";
        QueryStatement stmt = buildStatement(ontology, oq, preSql,
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);

        RewriteResult res = rewriter.tryRewrite(stmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, res.getStatus());

        try (Connection conn = DriverManager.getConnection("jdbc:duckdb:");
                Statement st = conn.createStatement()) {
            seedDemoCompanyData(st);
            try (ResultSet rs = st.executeQuery(res.getSql().replace('`', '"'))) {
                assertTrue(rs.next());
                assertEquals("item_enterprise_13_132", rs.getString("company_id"));
                assertEquals("特斯拉", rs.getString("company_name"));
                assertEquals(376800000000L, rs.getLong("total_turnover"));
                assertTrue(rs.next());
                assertEquals("item_enterprise_13_133", rs.getString("company_id"));
                assertEquals("谷歌", rs.getString("company_name"));
                assertEquals(321600000000L, rs.getLong("total_turnover"));
                assertFalse(rs.next());
            }
        }
    }

    @Test
    void testCrossTableWhereWithOrAndRlsPredicate_preservedExactly() throws Exception {
        Ontology ontology = buildCompanyOntology();
        OntologyQuery oq = buildCompanyTurnoverWithYearQuery(ontology);
        oq.getModelMap().put("brand", ontology.getModelMap().get("brand"));
        oq.getDimensionMap().get("company").add(findDim(ontology, "company", "headquarter_address"));
        oq.getDimensionMap().put("brand", Sets.newHashSet(findDim(ontology, "brand", "brand_name")));

        // Cross-table OR (CA companies OR brand Office) AND simulated RLS (company_name IN ('特斯拉', '微软'))
        String preSql = "SELECT company_name, SUM(annual_turnover) AS total_turnover "
                + "FROM t_2 WHERE (year_time = '2024' "
                + "AND (headquarter_address = '加州' OR brand_name = 'Office')) "
                + "AND (company_name IN ('特斯拉', '微软')) "
                + "GROUP BY company_name ORDER BY total_turnover DESC";
        QueryStatement stmt = buildStatement(ontology, oq, preSql,
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);

        RewriteResult res = rewriter.tryRewrite(stmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, res.getStatus());

        try (Connection conn = DriverManager.getConnection("jdbc:duckdb:");
                Statement st = conn.createStatement()) {
            seedDemoCompanyData(st);
            try (ResultSet rs = st.executeQuery(res.getSql().replace('`', '"'))) {
                assertRow(rs, "特斯拉", 376800000000L);
                assertRow(rs, "微软", 102300000000L);
                assertFalse(rs.next());
            }
        }
    }

    @Test
    void testDerivedMetricAndPassThroughAndAggregatedCteAndInlineFallback() throws Exception {
        Ontology ontology = buildCompanyOntology();

        // 1. Derived metric (unwrapped in SELECT)
        OntologyQuery derivedOq = buildCompanyTurnoverWithYearQuery(ontology);
        derivedOq.getMetricMap().get("company")
                .add(findMetric(ontology, "company", "turnover_per_emp"));
        String derivedSql = "SELECT company_name, turnover_per_emp AS tpe "
                + "FROM t_2 WHERE year_time = '2024' AND company_name = '微软' "
                + "GROUP BY company_name";
        Map<String, String> derivedExprs = Collections.singletonMap(
                "turnover_per_emp", "SUM(annual_turnover) / SUM(employee_count)");
        QueryStatement derivedStmt = buildStatement(ontology, derivedOq, derivedSql, derivedExprs, true);
        RewriteResult derivedRes = rewriter.tryRewrite(derivedStmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, derivedRes.getStatus());

        // 2a. Pass-through CTE flattening + semi-join rewrite
        OntologyQuery oq = buildCompanyTurnoverWithYearQuery(ontology);
        String passThroughSql = "WITH base_data AS ("
                + "SELECT company_name, annual_turnover, year_time FROM t_2 WHERE year_time = '2024'"
                + ") SELECT company_name, SUM(annual_turnover) AS total_turnover FROM base_data "
                + "GROUP BY company_name ORDER BY total_turnover DESC LIMIT 1";
        QueryStatement passThroughStmt = buildStatement(ontology, oq, passThroughSql,
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        RewriteResult passThroughRes = rewriter.tryRewrite(passThroughStmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, passThroughRes.getStatus());

        // 2b. Aggregated CTE in-place rewrite
        String cteSql = "WITH company_stats AS ("
                + "SELECT company_name, SUM(annual_turnover) AS total_turnover "
                + "FROM t_2 WHERE year_time = '2024' GROUP BY company_name"
                + ") SELECT company_name, total_turnover FROM company_stats "
                + "ORDER BY total_turnover DESC LIMIT 1";
        QueryStatement cteStmt = buildStatement(ontology, oq, cteSql,
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        RewriteResult cteRes = rewriter.tryRewrite(cteStmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, cteRes.getStatus());
        assertTrue(cteRes.getSql().contains("company_stats AS ("));

        // 3. Non-WITH (supportWith = false) inline derived table fallback
        String inlineSql = "SELECT company_name, SUM(annual_turnover) AS total_turnover "
                + "FROM t_2 WHERE year_time = '2024' GROUP BY company_name "
                + "ORDER BY total_turnover DESC LIMIT 1";
        QueryStatement inlineStmt = buildStatement(ontology, oq, inlineSql,
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), false);
        RewriteResult inlineRes = rewriter.tryRewrite(inlineStmt, newSqlBuilder(ontology));
        assertEquals(Status.REWRITTEN, inlineRes.getStatus());
        assertFalse(inlineRes.getSql().toUpperCase().startsWith("WITH "));

        try (Connection conn = DriverManager.getConnection("jdbc:duckdb:");
                Statement st = conn.createStatement()) {
            seedDemoCompanyData(st);

            try (ResultSet rs = st.executeQuery(derivedRes.getSql().replace('`', '"'))) {
                assertTrue(rs.next());
                assertEquals("微软", rs.getString("company_name"));
                // 102,300,000,000 / 210,000 = 487142.857...
                assertEquals(102300000000.0 / 210000.0, rs.getDouble("tpe"), 1.0);
                assertFalse(rs.next());
            }

            try (ResultSet rs = st.executeQuery(passThroughRes.getSql().replace('`', '"'))) {
                assertRow(rs, "特斯拉", 376800000000L);
                assertFalse(rs.next());
            }

            try (ResultSet rs = st.executeQuery(cteRes.getSql().replace('`', '"'))) {
                assertRow(rs, "特斯拉", 376800000000L);
                assertFalse(rs.next());
            }

            try (ResultSet rs = st.executeQuery(inlineRes.getSql().replace('`', '"'))) {
                assertRow(rs, "特斯拉", 376800000000L);
                assertFalse(rs.next());
            }
        }
    }

    @Test
    void testQ10NormalStarJoinAndSingleModel_notApplicable() throws Exception {
        Ontology ontology = buildCompanyOntology();

        // q10: child fact metric brand_revenue.revenue grouped by parent company_name (N:1 safe!)
        OntologyQuery q10 = new OntologyQuery();
        q10.getModelMap().put("brand_revenue", ontology.getModelMap().get("brand_revenue"));
        q10.getModelMap().put("company", ontology.getModelMap().get("company"));
        q10.getMetricMap().put("brand_revenue",
                Sets.newHashSet(findMetric(ontology, "brand_revenue", "revenue")));
        q10.getDimensionMap().put("company",
                Sets.newHashSet(findDim(ontology, "company", "company_name")));
        q10.getDimensionMap().put("brand_revenue",
                Sets.newHashSet(findDim(ontology, "brand_revenue", "year_time")));

        String q10Sql = "SELECT company_name, SUM(revenue) AS `营收` FROM t_2 "
                + "WHERE year_time = '2024' GROUP BY company_name "
                + "HAVING SUM(revenue) > 25000000000 ORDER BY `营收` DESC";
        QueryStatement q10Stmt = buildStatement(ontology, q10, q10Sql,
                Collections.singletonMap("revenue", "SUM (revenue)"), true);

        assertEquals(Status.NOT_APPLICABLE,
                rewriter.tryRewrite(q10Stmt, newSqlBuilder(ontology)).getStatus());

        new OntologyQueryParser().parse(q10Stmt);
        assertFalse(q10Stmt.isMultiFactRewritten());

        // Single-model query (company only, no child filter) -> NOT_APPLICABLE
        OntologyQuery singleModel = new OntologyQuery();
        singleModel.getModelMap().put("company", ontology.getModelMap().get("company"));
        singleModel.getMetricMap().put("company",
                Sets.newHashSet(findMetric(ontology, "company", "annual_turnover")));
        singleModel.getDimensionMap().put("company",
                Sets.newHashSet(findDim(ontology, "company", "company_name")));
        QueryStatement singleStmt = buildStatement(ontology, singleModel,
                "SELECT company_name, SUM(annual_turnover) FROM t_2 GROUP BY company_name",
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        assertEquals(Status.NOT_APPLICABLE,
                rewriter.tryRewrite(singleStmt, newSqlBuilder(ontology)).getStatus());
    }

    @Test
    void testGuardrails_typeCChildGroupingAndPartitionTimeAndBareCount_skippedSafely()
            throws Exception {
        Ontology ontology = buildCompanyOntology();

        // 1. Type C: child dimension in GROUP BY (brand_name) -> SKIPPED_UNSAFE
        OntologyQuery typeC = buildCompanyTurnoverWithYearQuery(ontology);
        typeC.getModelMap().put("brand", ontology.getModelMap().get("brand"));
        typeC.getDimensionMap().put("brand", Sets.newHashSet(findDim(ontology, "brand", "brand_name")));
        QueryStatement typeCStmt = buildStatement(ontology, typeC,
                "SELECT brand_name, SUM(annual_turnover) FROM t_2 WHERE year_time = '2024' GROUP BY brand_name",
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        assertEquals(Status.SKIPPED_UNSAFE,
                rewriter.tryRewrite(typeCStmt, newSqlBuilder(ontology)).getStatus());

        // 2. Bare COUNT(1) alongside parent metric -> SKIPPED_UNSAFE (must not alter row-counting grain)
        OntologyQuery countOq = buildCompanyTurnoverWithYearQuery(ontology);
        QueryStatement countStmt = buildStatement(ontology, countOq,
                "SELECT company_name, COUNT(1), SUM(annual_turnover) FROM t_2 WHERE year_time = '2024' GROUP BY company_name",
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        assertEquals(Status.SKIPPED_UNSAFE,
                rewriter.tryRewrite(countStmt, newSqlBuilder(ontology)).getStatus());

        // 3. Mis-modeled snapshot parent with partition_time -> SKIPPED_UNSAFE
        Ontology snapshotOntology = buildCompanyOntology();
        snapshotOntology.getModelMap().get("company").getModelDetail().getDimensions()
                .add(new Dimension("数据日期", "imp_date", DimensionType.partition_time, 1));
        OntologyQuery snapOq = buildCompanyTurnoverWithYearQuery(snapshotOntology);
        QueryStatement snapStmt = buildStatement(snapshotOntology, snapOq,
                "SELECT company_name, SUM(annual_turnover) FROM t_2 WHERE year_time = '2024' GROUP BY company_name",
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        RewriteResult snapRes = rewriter.tryRewrite(snapStmt, newSqlBuilder(snapshotOntology));
        assertEquals(Status.SKIPPED_UNSAFE, snapRes.getStatus());
        assertTrue(snapRes.getReason().contains("partition_time"));
    }

    @Test
    void testOntologyQueryParser_blocksPeerFactChasmTrapGroupByAndPropagatesWarningOtherwise()
            throws Exception {
        // 1. Peer facts without primary keys and carrying partition_time (Chasm Trap)
        ModelResp pvModel = model("s2_pv_uv_statis", "SELECT * FROM s2_pv_uv_statis",
                Collections.singletonList(new Identify("用户名", IdentifyType.foreign.name(), "user_name", 1)),
                Lists.newArrayList(new Dimension("数据日期", "imp_date", DimensionType.partition_time, 1)),
                Collections.emptyList(),
                Lists.newArrayList("user_name", "imp_date"));
        ModelResp stayModel = model("s2_stay_time_statis", "SELECT * FROM s2_stay_time_statis",
                Collections.singletonList(new Identify("用户名", IdentifyType.foreign.name(), "user_name", 1)),
                Lists.newArrayList(
                        new Dimension("数据日期", "imp_date", DimensionType.partition_time, 1),
                        new Dimension("停留页面", "stay_page", DimensionType.categorical, 1)),
                Collections.emptyList(),
                Lists.newArrayList("user_name", "imp_date", "stay_page"));
        ModelResp userModel = model("s2_user_department", "SELECT * FROM s2_user_department",
                Collections.singletonList(new Identify("用户名", IdentifyType.primary.name(), "user_name", 1)),
                Lists.newArrayList(new Dimension("部门", "department", DimensionType.categorical, 1)),
                Collections.emptyList(),
                Lists.newArrayList("user_name", "department"));

        Ontology peerOntology = new Ontology();
        peerOntology.setDatabase(DatabaseResp.builder().type(EngineType.DUCKDB.getName()).build());
        peerOntology.getModelMap().put("s2_pv_uv_statis", pvModel);
        peerOntology.getModelMap().put("s2_stay_time_statis", stayModel);
        peerOntology.getModelMap().put("s2_user_department", userModel);
        peerOntology.getMetricMap().put("s2_pv_uv_statis",
                Collections.singletonList(metric("pv", "访问次数", Sets.newHashSet("user_name"))));
        peerOntology.getDimensionMap().put("s2_pv_uv_statis",
                Collections.singletonList(dim("imp_date", "数据日期")));
        peerOntology.getDimensionMap().put("s2_stay_time_statis",
                Lists.newArrayList(dim("imp_date", "数据日期"), dim("stay_page", "停留页面")));
        peerOntology.getDimensionMap().put("s2_user_department",
                Collections.singletonList(dim("department", "部门")));
        peerOntology.setJoinRelations(Lists.newArrayList(
                JoinRelation.builder().left("s2_pv_uv_statis").right("s2_user_department")
                        .joinType("left join")
                        .joinCondition(Collections.singletonList(Triple.of("user_name", "=", "user_name")))
                        .build(),
                JoinRelation.builder().left("s2_stay_time_statis").right("s2_user_department")
                        .joinType("left join")
                        .joinCondition(Collections.singletonList(Triple.of("user_name", "=", "user_name")))
                        .build()));

        OntologyQuery peerOq = new OntologyQuery();
        peerOq.getModelMap().put("s2_pv_uv_statis", pvModel);
        peerOq.getModelMap().put("s2_stay_time_statis", stayModel);
        peerOq.getMetricMap().put("s2_pv_uv_statis",
                Sets.newHashSet(findMetric(peerOntology, "s2_pv_uv_statis", "pv")));
        peerOq.getDimensionMap().put("s2_stay_time_statis",
                Sets.newHashSet(findDim(peerOntology, "s2_stay_time_statis", "stay_page")));

        QueryStatement peerStmt = buildStatement(peerOntology, peerOq,
                "SELECT stay_page, SUM(pv) FROM t_1 WHERE imp_date >= '2025-12-20' GROUP BY stay_page",
                Collections.singletonMap("pv", "count(1)"), true);
        new OntologyQueryParser().parse(peerStmt);
        assertEquals(com.tencent.supersonic.headless.api.pojo.response.QueryState.INVALID,
                peerStmt.getStatus());
        assertNotNull(peerStmt.getErrMsg());
        assertTrue(peerStmt.getErrMsg().contains("s2_stay_time_statis"));

        // 1b. Complex SQL with window function OVER() still blocked for peer-fact chasm trap
        QueryStatement peerWindowStmt = buildStatement(peerOntology, peerOq,
                "SELECT stay_page, SUM(pv), SUM(pv) * 1.0 / SUM(SUM(pv)) OVER () AS ratio "
                        + "FROM t_1 WHERE imp_date >= '2025-12-20' GROUP BY stay_page",
                Collections.singletonMap("pv", "count(1)"), true);
        new OntologyQueryParser().parse(peerWindowStmt);
        assertEquals(com.tencent.supersonic.headless.api.pojo.response.QueryState.INVALID,
                peerWindowStmt.getStatus());
        assertNotNull(peerWindowStmt.getErrMsg());
        assertTrue(peerWindowStmt.getErrMsg().contains("s2_stay_time_statis"));

        // 1c. Plain dimension table lacking primary key (no partition_time, no measures/metrics)
        // must NOT be falsely hard-blocked as a peer fact table; emits soft fanOutRiskWarning instead
        ModelResp tagDimModel = model("s2_user_tag", "SELECT * FROM s2_user_tag",
                Collections.singletonList(new Identify("用户名", IdentifyType.foreign.name(), "user_name", 1)),
                Collections.singletonList(new Dimension("标签名称", "tag_name", DimensionType.categorical, 1)),
                Collections.emptyList(),
                Lists.newArrayList("user_name", "tag_name"));
        peerOntology.getModelMap().put("s2_user_tag", tagDimModel);
        peerOntology.getDimensionMap().put("s2_user_tag",
                Collections.singletonList(dim("tag_name", "标签名称")));
        peerOntology.getJoinRelations().add(
                JoinRelation.builder().left("s2_user_tag").right("s2_user_department")
                        .joinType("left join")
                        .joinCondition(Collections.singletonList(Triple.of("user_name", "=", "user_name")))
                        .build());
        OntologyQuery dimNoPkOq = new OntologyQuery();
        dimNoPkOq.getModelMap().put("s2_pv_uv_statis", pvModel);
        dimNoPkOq.getModelMap().put("s2_user_tag", tagDimModel);
        dimNoPkOq.getMetricMap().put("s2_pv_uv_statis",
                Sets.newHashSet(findMetric(peerOntology, "s2_pv_uv_statis", "pv")));
        dimNoPkOq.getDimensionMap().put("s2_user_tag",
                Sets.newHashSet(findDim(peerOntology, "s2_user_tag", "tag_name")));
        QueryStatement dimNoPkStmt = buildStatement(peerOntology, dimNoPkOq,
                "SELECT tag_name, SUM(pv) FROM t_1 WHERE imp_date >= '2025-12-20' GROUP BY tag_name",
                Collections.singletonMap("pv", "count(1)"), true);
        new OntologyQueryParser().parse(dimNoPkStmt);
        assertEquals(com.tencent.supersonic.headless.api.pojo.response.QueryState.SUCCESS,
                dimNoPkStmt.getStatus());
        assertNotNull(dimNoPkStmt.getFanOutRiskWarning());
        assertTrue(dimNoPkStmt.getFanOutRiskWarning().contains("s2_user_tag"));

        // 2. Non-peer-fact Type C (company PK -> brand PK): stays non-blocking but emits fanOutRiskWarning
        Ontology companyOntology = buildCompanyOntology();
        OntologyQuery typeC = buildCompanyTurnoverWithYearQuery(companyOntology);
        typeC.getModelMap().put("brand", companyOntology.getModelMap().get("brand"));
        typeC.getDimensionMap().put("brand",
                Sets.newHashSet(findDim(companyOntology, "brand", "brand_name")));
        QueryStatement typeCStmt = buildStatement(companyOntology, typeC,
                "SELECT brand_name, SUM(annual_turnover) FROM t_2 WHERE year_time = '2024' GROUP BY brand_name",
                Collections.singletonMap("annual_turnover", "SUM (annual_turnover)"), true);
        new OntologyQueryParser().parse(typeCStmt);
        assertEquals(com.tencent.supersonic.headless.api.pojo.response.QueryState.SUCCESS,
                typeCStmt.getStatus());
        assertNotNull(typeCStmt.getFanOutRiskWarning());
        assertTrue(typeCStmt.getFanOutRiskWarning().contains("company"));
    }

    private void assertRow(ResultSet rs, String expectedCompany, long expectedTurnover)
            throws Exception {
        assertTrue(rs.next(), "Expected row for " + expectedCompany);
        assertEquals(expectedCompany, rs.getString(1));
        assertEquals(expectedTurnover, rs.getLong(2));
    }

    private void seedDemoCompanyData(Statement st) throws Exception {
        st.execute("CREATE TABLE company (company_id VARCHAR, company_name VARCHAR, "
                + "headquarter_address VARCHAR, annual_turnover BIGINT, employee_count BIGINT)");
        st.execute("CREATE TABLE brand (brand_id VARCHAR, company_id VARCHAR, brand_name VARCHAR)");
        st.execute("CREATE TABLE brand_revenue (brand_id VARCHAR, year_time VARCHAR, revenue BIGINT)");

        st.execute("INSERT INTO company VALUES "
                + "('item_enterprise_13_131','微软','西雅图',102300000000,210000),"
                + "('item_enterprise_13_132','特斯拉','加州',376800000000,140473),"
                + "('item_enterprise_13_133','谷歌','加州',321600000000,182503),"
                + "('item_enterprise_13_134','亚马逊','加州',28800000000,950000),"
                + "('item_enterprise_13_135','英伟达','杭州',67500000000,29000)");
        st.execute("INSERT INTO brand VALUES "
                + "('item_brand_13_131','item_enterprise_13_131','Office'),"
                + "('item_brand_13_132','item_enterprise_13_131','Windows'),"
                + "('item_brand_13_133','item_enterprise_13_132','Model 3'),"
                + "('item_brand_13_134','item_enterprise_13_132','Model Y'),"
                + "('item_brand_13_135','item_enterprise_13_133','Google'),"
                + "('item_brand_13_136','item_enterprise_13_133','Android'),"
                + "('item_brand_13_137','item_enterprise_13_134','aws'),"
                + "('item_brand_13_138','item_enterprise_13_134','kindle'),"
                + "('item_brand_13_139','item_enterprise_13_135','H100'),"
                + "('item_brand_13_140','item_enterprise_13_135','A100')");
        st.execute("INSERT INTO brand_revenue VALUES "
                + "('item_brand_13_131','2024',13100000000),"
                + "('item_brand_13_132','2024',13200000000),"
                + "('item_brand_13_133','2024',13300000000),"
                + "('item_brand_13_134','2024',13400000000),"
                + "('item_brand_13_135','2024',13500000000),"
                + "('item_brand_13_136','2024',13600000000),"
                + "('item_brand_13_137','2024',13700000000),"
                + "('item_brand_13_138','2024',13800000000),"
                + "('item_brand_13_139','2024',13900000000),"
                + "('item_brand_13_140','2024',14000000000)");
    }

    private SqlBuilder newSqlBuilder(Ontology ontology) {
        S2CalciteSchema schema = S2CalciteSchema.builder()
                .schemaKey("DATASET_2")
                .ontology(ontology)
                .runtimeOptions(RuntimeOptions.builder().enableOptimize(false).build())
                .build();
        return new SqlBuilder(schema);
    }

    private QueryStatement buildStatement(Ontology ontology, OntologyQuery oq, String preSql,
            Map<String, String> metricExprs, boolean supportWith) {
        SqlQuery sqlQuery = new SqlQuery();
        sqlQuery.setTable("t_2");
        sqlQuery.setPreMetricExprSql(preSql);
        sqlQuery.setSql(preSql);
        sqlQuery.setMetricExprMap(new LinkedHashMap<>(metricExprs));
        sqlQuery.setSupportWith(supportWith);

        QueryStatement stmt = new QueryStatement();
        stmt.setDataSetId(2L);
        stmt.setOntology(ontology);
        stmt.setOntologyQuery(oq);
        stmt.setSqlQuery(sqlQuery);
        stmt.setEnableOptimize(false);
        return stmt;
    }

    private OntologyQuery buildCompanyTurnoverWithYearQuery(Ontology ontology) {
        OntologyQuery oq = new OntologyQuery();
        oq.getModelMap().put("company", ontology.getModelMap().get("company"));
        oq.getModelMap().put("brand_revenue", ontology.getModelMap().get("brand_revenue"));
        oq.getMetricMap().put("company",
                Sets.newHashSet(findMetric(ontology, "company", "annual_turnover")));
        oq.getDimensionMap().put("company",
                Sets.newHashSet(findDim(ontology, "company", "company_name")));
        oq.getDimensionMap().put("brand_revenue",
                Sets.newHashSet(findDim(ontology, "brand_revenue", "year_time")));
        return oq;
    }

    private Ontology buildCompanyOntology() {
        Ontology ontology = new Ontology();
        DatabaseResp db = new DatabaseResp();
        db.setType(EngineType.H2.getName());
        ontology.setDatabase(db);

        ModelResp company = model("company", "SELECT * FROM company",
                Lists.newArrayList(new Identify("公司id", IdentifyType.primary.name(), "company_id", 1)),
                Lists.newArrayList(
                        new Dimension("公司名称", "company_name", DimensionType.categorical, 1),
                        new Dimension("总部地点", "headquarter_address", DimensionType.categorical, 1)),
                Lists.newArrayList(
                        new Measure("年营业额", "annual_turnover", "SUM", 1),
                        new Measure("员工数", "employee_count", "SUM", 1)),
                Lists.newArrayList("company_id", "company_name", "headquarter_address",
                        "annual_turnover", "employee_count"));

        ModelResp brand = model("brand", "SELECT * FROM brand",
                Lists.newArrayList(
                        new Identify("品牌id", IdentifyType.primary.name(), "brand_id", 1),
                        new Identify("公司id", IdentifyType.foreign.name(), "company_id", 1)),
                Lists.newArrayList(new Dimension("品牌名称", "brand_name", DimensionType.categorical, 1)),
                Collections.emptyList(),
                Lists.newArrayList("brand_id", "company_id", "brand_name"));

        ModelResp rev = model("brand_revenue", "SELECT * FROM brand_revenue",
                Lists.newArrayList(new Identify("品牌id", IdentifyType.foreign.name(), "brand_id", 1)),
                Lists.newArrayList(new Dimension("财年", "year_time", DimensionType.partition_time, 1)),
                Lists.newArrayList(new Measure("营收", "revenue", "SUM", 1)),
                Lists.newArrayList("brand_id", "year_time", "revenue"));

        ontology.getModelMap().put("company", company);
        ontology.getModelMap().put("brand", brand);
        ontology.getModelMap().put("brand_revenue", rev);

        ontology.getDimensionMap().put("company", Lists.newArrayList(
                dim("company_id", "公司id"),
                dim("company_name", "公司名称"),
                dim("headquarter_address", "总部地点")));
        ontology.getDimensionMap().put("brand", Lists.newArrayList(dim("brand_name", "品牌名称")));
        ontology.getDimensionMap().put("brand_revenue", Lists.newArrayList(dim("year_time", "财年")));

        ontology.getMetricMap().put("company", Lists.newArrayList(
                metric("annual_turnover", "年营业额", Sets.newHashSet("annual_turnover")),
                metric("employee_count", "员工数", Sets.newHashSet("employee_count")),
                metric("turnover_per_emp", "人均年营业额",
                        Sets.newHashSet("annual_turnover", "employee_count"))));
        ontology.getMetricMap().put("brand_revenue", Lists.newArrayList(
                metric("revenue", "营收", Sets.newHashSet("revenue"))));

        ontology.setJoinRelations(Lists.newArrayList(
                JoinRelation.builder().left("brand").right("company")
                        .joinType("inner join")
                        .joinCondition(Lists.newArrayList(Triple.of("company_id", "=", "company_id")))
                        .build(),
                JoinRelation.builder().left("brand_revenue").right("brand")
                        .joinType("inner join")
                        .joinCondition(Lists.newArrayList(Triple.of("brand_id", "=", "brand_id")))
                        .build()));
        return ontology;
    }

    private ModelResp model(String name, String sqlQuery, java.util.List<Identify> ids,
            java.util.List<Dimension> dims, java.util.List<Measure> measures,
            java.util.List<String> fieldNames) {
        ModelResp m = new ModelResp();
        m.setName(name);
        m.setBizName(name);
        ModelDetail detail = new ModelDetail();
        detail.setQueryType("sql_query");
        detail.setDbType(EngineType.H2.getName());
        detail.setSqlQuery(sqlQuery);
        detail.setIdentifiers(ids);
        detail.setDimensions(dims);
        detail.setMeasures(measures);
        java.util.List<Field> fields = Lists.newArrayList();
        for (String fn : fieldNames) {
            fields.add(Field.builder().fieldName(fn).dataType("Varchar").build());
        }
        detail.setFields(fields);
        m.setModelDetail(detail);
        return m;
    }

    private DimSchemaResp dim(String bizName, String name) {
        DimSchemaResp d = new DimSchemaResp();
        d.setBizName(bizName);
        d.setName(name);
        d.setExpr(bizName);
        d.getFields().add(bizName);
        return d;
    }

    private MetricSchemaResp metric(String bizName, String name, java.util.Set<String> fields) {
        MetricSchemaResp m = new MetricSchemaResp();
        m.setBizName(bizName);
        m.setName(name);
        m.setFields(fields);
        return m;
    }

    private MetricSchemaResp findMetric(Ontology o, String model, String bizName) {
        return o.getMetricMap().get(model).stream()
                .filter(m -> bizName.equals(m.getBizName())).findFirst().orElseThrow();
    }

    private DimSchemaResp findDim(Ontology o, String model, String bizName) {
        return o.getDimensionMap().get(model).stream()
                .filter(d -> bizName.equals(d.getBizName())).findFirst().orElseThrow();
    }
}
