package com.tencent.supersonic.headless.chat.parser.llm;

import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.chat.query.llm.s2sql.LLMReq;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class S2SqlSchemaValidatorTest {

    @Test
    void detectsTranslatedEnglishHallucinatedColumnsAndIgnoresCteAliases() {
        String sql = "WITH daily_visits AS ("
                + " SELECT data_date, SUM(visit_count) AS total_visits"
                + " FROM 超音数数据集"
                + " WHERE data_date >= '2026-01-01' AND data_date < '2027-01-01'"
                + " GROUP BY data_date"
                + ") SELECT data_date FROM daily_visits ORDER BY total_visits DESC LIMIT 1";

        S2SqlSchemaValidator.ValidationResult result =
                S2SqlSchemaValidator.validate(sql, sampleSchema());

        assertFalse(result.isValid());
        assertEquals(2, result.getUnmatchedFields().size());
        assertTrue(result.getUnmatchedFields().contains("data_date"));
        assertTrue(result.getUnmatchedFields().contains("visit_count"));
        assertFalse(result.getUnmatchedFields().contains("total_visits"));
    }

    @Test
    void acceptsValidChineseColumnsWithBackticksAndSameNameAlias() {
        String sql = "WITH DailyVisits AS ("
                + " SELECT `数据日期`, SUM(`访问次数`) AS `访问次数`"
                + " FROM `超音数数据集`"
                + " WHERE `数据日期` >= '2026-01-01' AND `数据日期` <= '2026-12-01'"
                + " GROUP BY `数据日期`"
                + ") SELECT `数据日期` FROM DailyVisits ORDER BY `访问次数` DESC LIMIT 1";

        S2SqlSchemaValidator.ValidationResult result =
                S2SqlSchemaValidator.validate(sql, sampleSchema());

        assertTrue(result.isValid());
        assertTrue(result.getUnmatchedFields().isEmpty());
    }

    @Test
    void acceptsBizNameAliasesVariantsAndTags() {
        String sql = "SELECT imp_date, UV, 隧道里程, 活跃标签 FROM `超音数数据集` WHERE 访问人数 > 10";

        S2SqlSchemaValidator.ValidationResult result =
                S2SqlSchemaValidator.validate(sql, sampleSchema());

        assertTrue(result.isValid());
    }

    @Test
    void acceptsCountLiteralQueryWithoutColumnReferences() {
        String sql = "SELECT COUNT(1) FROM `超音数数据集`";

        S2SqlSchemaValidator.ValidationResult result =
                S2SqlSchemaValidator.validate(sql, sampleSchema());

        assertTrue(result.isValid());
    }

    @Test
    void rejectsUnparseableSqlAndChecksAllReferencedTablesAndColumns() {
        S2SqlSchemaValidator.ValidationResult syntaxError =
                S2SqlSchemaValidator.validate("NOT A VALID SQL ???", sampleSchema());
        assertFalse(syntaxError.isValid());
        assertEquals("SQL_SYNTAX_ERROR", syntaxError.getError());

        S2SqlSchemaValidator.ValidationResult unknownTable =
                S2SqlSchemaValidator.validate("SELECT 访问次数 FROM 访问记录", sampleSchema());
        assertFalse(unknownTable.isValid());
        assertEquals(Collections.singletonList("访问记录"), unknownTable.getUnmatchedTables());

        S2SqlSchemaValidator.ValidationResult unknownWhereColumn = S2SqlSchemaValidator.validate(
                "SELECT 访问次数 FROM 超音数数据集 WHERE 不存在的字段 = 1", sampleSchema());
        assertFalse(unknownWhereColumn.isValid());
        assertEquals(Collections.singletonList("不存在的字段"),
                unknownWhereColumn.getUnmatchedFields());

        assertEquals("SCHEMA_UNAVAILABLE",
                S2SqlSchemaValidator.validate("SELECT data_date FROM t", null).getError());
        assertEquals("SCHEMA_UNAVAILABLE",
                S2SqlSchemaValidator.validate("SELECT data_date FROM t", new DataSetSchema())
                        .getError());
    }

    @Test
    void rejectsSelectAliasesInWhereAndJoinUsingColumns() {
        S2SqlSchemaValidator.ValidationResult whereAlias = S2SqlSchemaValidator.validate(
                "SELECT COUNT(1) AS invented FROM `超音数数据集` WHERE invented = 1",
                sampleSchema());
        assertFalse(whereAlias.isValid());
        assertTrue(whereAlias.getUnmatchedFields().contains("invented"));

        S2SqlSchemaValidator.ValidationResult joinUsing = S2SqlSchemaValidator.validate(
                "SELECT a.`访问次数` FROM `超音数数据集` a JOIN `超音数数据集` b "
                        + "USING (invented)",
                sampleSchema());
        assertFalse(joinUsing.isValid());
        assertTrue(joinUsing.getUnmatchedFields().contains("invented"));
    }

    @Test
    void rejectsAliasesLeakingOutOfNestedSelectScopes() {
        S2SqlSchemaValidator.ValidationResult result = S2SqlSchemaValidator.validate(
                "SELECT `访问次数` FROM `超音数数据集` WHERE EXISTS "
                        + "(SELECT COUNT(1) AS leaked FROM `超音数数据集`) AND leaked > 1",
                sampleSchema());

        assertFalse(result.isValid());
        assertTrue(result.getUnmatchedFields().contains("leaked"));
    }

    @Test
    void acceptsExplicitCteColumnAliasesButNotInsideTheirOwnDefinition() {
        S2SqlSchemaValidator.ValidationResult valid = S2SqlSchemaValidator.validate(
                "WITH cte(total_visits) AS (SELECT SUM(`访问次数`) FROM `超音数数据集`) "
                        + "SELECT total_visits FROM cte ORDER BY total_visits",
                sampleSchema());
        assertTrue(valid.isValid());
        assertTrue(valid.getUnmatchedFields().isEmpty());

        S2SqlSchemaValidator.ValidationResult invalid = S2SqlSchemaValidator.validate(
                "WITH cte(total_visits) AS (SELECT SUM(`访问次数`) AS total_visits "
                        + "FROM `超音数数据集` WHERE total_visits > 1) "
                        + "SELECT total_visits FROM cte",
                sampleSchema());
        assertFalse(invalid.isValid());
        assertTrue(invalid.getUnmatchedFields().contains("total_visits"));
    }

    @Test
    void stillAllowsSameSelectAliasInOrderBy() {
        S2SqlSchemaValidator.ValidationResult result = S2SqlSchemaValidator.validate(
                "SELECT `访问次数` AS total FROM `超音数数据集` ORDER BY total",
                sampleSchema());
        assertTrue(result.isValid());
    }

    @Test
    void buildsConciseRetryFeedbackWithInvalidAndAvailableColumns() {
        LLMReq llmReq = new LLMReq();
        LLMReq.LLMSchema schema = new LLMReq.LLMSchema();
        schema.setMetrics(Collections.singletonList(
                SchemaElement.builder().name("访问次数").bizName("pv").build()));
        schema.setDimensions(Collections.singletonList(
                SchemaElement.builder().name("数据日期").bizName("imp_date").build()));
        llmReq.setSchema(schema);

        String feedback = S2SqlSchemaValidator.buildRetryFeedback(
                "SELECT data_date, SUM(visit_count) FROM 超音数数据集",
                Arrays.asList("data_date", "visit_count"), llmReq);

        assertTrue(feedback.contains("[data_date, visit_count]"));
        assertTrue(feedback.contains("`访问次数`"));
        assertTrue(feedback.contains("`数据日期`"));
        assertTrue(feedback.contains("NEVER translate"));
    }

    @Test
    void retryFeedbackDescribesTheActualValidationFailureType() {
        LLMReq llmReq = new LLMReq();
        String sql = "SELECT 不存在 FROM 超音数数据集";
        String columnFeedback = S2SqlSchemaValidator.buildRetryFeedback(sql,
                S2SqlSchemaValidator.validate(sql, sampleSchema()), llmReq);
        assertTrue(columnFeedback.contains("invalid column(s) not found in Schema: [不存在]"));

        String tableSql = "SELECT 访问次数 FROM 访问记录";
        String tableFeedback = S2SqlSchemaValidator.buildRetryFeedback(tableSql,
                S2SqlSchemaValidator.validate(tableSql, sampleSchema()), llmReq);
        assertTrue(tableFeedback.contains(
                "referenced table(s) not found in Schema: [访问记录]"));
        assertFalse(tableFeedback.contains("invalid column"));

        String syntaxSql = "SELECT FROM WHERE";
        String syntaxFeedback = S2SqlSchemaValidator.buildRetryFeedback(syntaxSql,
                S2SqlSchemaValidator.validate(syntaxSql, sampleSchema()), llmReq);
        assertTrue(syntaxFeedback.contains("not valid SQL syntax"));
        assertFalse(syntaxFeedback.contains("invalid column"));

        String deleteSql = "DELETE FROM 超音数数据集";
        String nonSelectFeedback = S2SqlSchemaValidator.buildRetryFeedback(deleteSql,
                S2SqlSchemaValidator.validate(deleteSql, sampleSchema()), llmReq);
        assertTrue(nonSelectFeedback.contains("is not a SELECT statement"));
        assertFalse(nonSelectFeedback.contains("invalid column"));

        String schemaSql = "SELECT 访问次数 FROM 超音数数据集";
        String schemaFeedback = S2SqlSchemaValidator.buildRetryFeedback(schemaSql,
                S2SqlSchemaValidator.validate(schemaSql, null), llmReq);
        assertTrue(schemaFeedback.contains("Schema is unavailable or empty"));
        assertFalse(schemaFeedback.contains("invalid column"));
    }

    private DataSetSchema sampleSchema() {
        DataSetSchema schema = new DataSetSchema();
        schema.setDataSet(SchemaElement.builder().id(1L).dataSetId(1L).name("超音数数据集")
                .bizName("s2").build());
        schema.setMetrics(new HashSet<>(Arrays.asList(
                SchemaElement.builder().id(3L).dataSetId(1L).name("访问次数").bizName("pv").build(),
                SchemaElement.builder().id(2L).dataSetId(1L).name("访问用户数").bizName("uv")
                        .alias(Collections.singletonList("UV,访问人数")).build(),
                SchemaElement.builder().id(5L).dataSetId(1L).name("公路隧道里程")
                        .bizName("tunnel_km").build())));
        schema.setDimensions(new HashSet<>(Arrays.asList(
                SchemaElement.builder().id(3L).dataSetId(1L).name("数据日期").bizName("imp_date")
                        .build(),
                SchemaElement.builder().id(4L).dataSetId(1L).name("用户名").bizName("user_name")
                        .build())));
        schema.setTags(new HashSet<>(Collections.singletonList(
                SchemaElement.builder().id(9L).dataSetId(1L).name("活跃标签").bizName("active_tag")
                        .build())));
        return schema;
    }
}
