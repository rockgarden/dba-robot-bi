package com.tencent.supersonic.headless.core.translator.parser;

import com.google.common.collect.Lists;
import com.tencent.supersonic.headless.api.pojo.FieldParam;
import com.tencent.supersonic.headless.api.pojo.Measure;
import com.tencent.supersonic.headless.api.pojo.MetricDefineByFieldParams;
import com.tencent.supersonic.headless.api.pojo.MetricDefineByMeasureParams;
import com.tencent.supersonic.headless.api.pojo.ModelDetail;
import com.tencent.supersonic.headless.api.pojo.enums.MetricDefineType;
import com.tencent.supersonic.headless.api.pojo.response.MetricSchemaResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticSchemaResp;
import com.tencent.supersonic.headless.core.pojo.OntologyQuery;
import com.tencent.supersonic.headless.core.pojo.QueryStatement;
import com.tencent.supersonic.headless.core.pojo.SqlQuery;
import org.junit.jupiter.api.Test;

import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MetricExpressionParserTest {

    @Test
    void expandsMeasureAggEvenWhenModelDetailMeasuresWereCleared() throws Exception {
        MetricExpressionParser parser = new MetricExpressionParser();
        QueryStatement statement = buildSingerStatement(
                "SELECT genre, singer_count, js_play_cnt FROM t_3 GROUP BY genre", false);

        parser.parse(statement);

        String translated = statement.getSqlQuery().getSql();
        assertTrue(translated.toLowerCase().contains("count(distinct singer_name)"),
                "Expected singer_count expanded: " + translated);
        assertTrue(translated.toLowerCase().contains("sum(js_play_cnt)"),
                "Expected js_play_cnt expanded via fallback measure agg: " + translated);
    }

    @Test
    void avoidsDoubleAggregationWhenS2SqlAlreadyWrapsMetricsInSum() throws Exception {
        MetricExpressionParser parser = new MetricExpressionParser();
        QueryStatement statement = buildSingerStatement(
                "SELECT genre, SUM(singer_count), SUM(js_play_cnt) FROM t_3 GROUP BY genre", true);

        parser.parse(statement);

        String translated = statement.getSqlQuery().getSql();
        String lower = translated.toLowerCase();
        assertTrue(lower.contains("count(distinct singer_name)"),
                "Expected singer_count expanded: " + translated);
        assertTrue(lower.contains("sum(js_play_cnt)"),
                "Expected js_play_cnt expanded: " + translated);
        assertFalse(lower.contains("sum(sum("),
                "Must not produce double sum(sum(...)): " + translated);
        assertFalse(lower.contains("sum(count("),
                "Must not wrap count(distinct ...) inside sum(): " + translated);
        assertEquals(
                "SELECT genre, count(DISTINCT singer_name) AS singer_count, sum(js_play_cnt) AS js_play_cnt FROM t_3 GROUP BY genre",
                translated);
    }

    @Test
    void liftsAggregatedMetricFilterFromWhereToHavingAndAddsGroupBy() throws Exception {
        MetricExpressionParser parser = new MetricExpressionParser();
        QueryStatement statement = buildSingerStatement(
                "SELECT genre, js_play_cnt FROM t_3 WHERE genre = 'pop' AND js_play_cnt > 100 ORDER BY js_play_cnt DESC",
                true);

        parser.parse(statement);

        String preSql = statement.getSqlQuery().getPreMetricExprSql();
        String translated = statement.getSqlQuery().getSql();
        assertTrue(preSql.contains("WHERE genre = 'pop'"), "Dimension filter stays in WHERE: " + preSql);
        assertTrue(preSql.contains("HAVING js_play_cnt > 100"),
                "Metric filter lifted to HAVING in preMetricExprSql: " + preSql);
        assertFalse(translated.toLowerCase().contains("where genre = 'pop' and sum("),
                "Must never place SUM(...) inside WHERE: " + translated);
        assertTrue(translated.toLowerCase().contains("group by genre"),
                "Expected auto GROUP BY genre: " + translated);
        assertTrue(translated.toLowerCase().contains("having sum(js_play_cnt) > 100"),
                "Expected expanded HAVING sum(js_play_cnt) > 100: " + translated);
    }

    @Test
    void liftsMetricOnlyWhereToHavingAndDoesNotSplitMixedOr() throws Exception {
        MetricExpressionParser parser = new MetricExpressionParser();

        // 1. Metric-only WHERE -> WHERE removed, moved to HAVING + auto GROUP BY
        QueryStatement metricOnly = buildSingerStatement(
                "SELECT genre, js_play_cnt FROM t_3 WHERE js_play_cnt > 100 ORDER BY js_play_cnt DESC",
                true);
        parser.parse(metricOnly);
        String translatedMetricOnly = metricOnly.getSqlQuery().getSql();
        assertFalse(translatedMetricOnly.toUpperCase().contains(" WHERE "),
                "Empty WHERE must be removed: " + translatedMetricOnly);
        assertTrue(translatedMetricOnly.toLowerCase().contains("group by genre"),
                "Expected auto GROUP BY genre: " + translatedMetricOnly);
        assertTrue(translatedMetricOnly.toLowerCase().contains("having sum(js_play_cnt) > 100"),
                "Expected HAVING sum(js_play_cnt) > 100: " + translatedMetricOnly);

        // 2. Mixed OR (dimension OR metric) -> must NOT split OR semantics
        QueryStatement mixedOr = buildSingerStatement(
                "SELECT genre, js_play_cnt FROM t_3 WHERE genre = 'pop' OR js_play_cnt > 100",
                true);
        parser.parse(mixedOr);
        assertFalse(mixedOr.getSqlQuery().getPreMetricExprSql().toUpperCase().contains("HAVING"),
                "Mixed OR must not be split into HAVING: "
                        + mixedOr.getSqlQuery().getPreMetricExprSql());
    }

    @Test
    void expandsAggregatedMetricInDerivedTableHaving() throws Exception {
        MetricExpressionParser parser = new MetricExpressionParser();
        QueryStatement statement = buildSingerStatement(
                "SELECT COUNT(*) AS cnt FROM (SELECT genre FROM t_3 WHERE genre = 'pop' "
                        + "GROUP BY genre HAVING SUM(singer_count) > 100) d",
                true);

        parser.parse(statement);

        String translated = statement.getSqlQuery().getSql();
        assertTrue(translated.toLowerCase().contains("having count(distinct singer_name) > 100"),
                "Derived-table HAVING metric should be expanded: " + translated);
        assertFalse(translated.contains("singer_count"),
                "No synthetic metric name should remain: " + translated);
        assertFalse(translated.toLowerCase().contains("sum(count("),
                "Aggregated metric expression must replace SUM(...), not nest inside it: "
                        + translated);
    }

    @Test
    void liftsMetricFilterInsideDerivedTableWhereAndExpandsIt() throws Exception {
        MetricExpressionParser parser = new MetricExpressionParser();
        QueryStatement statement = buildSingerStatement(
                "SELECT COUNT(*) AS cnt FROM (SELECT genre FROM t_3 "
                        + "WHERE singer_count > 100 GROUP BY genre) d",
                true);

        parser.parse(statement);

        String preSql = statement.getSqlQuery().getPreMetricExprSql();
        String translated = statement.getSqlQuery().getSql();
        assertFalse(preSql.contains("WHERE singer_count"),
                "Nested aggregated metric filter should be lifted out of WHERE: " + preSql);
        assertTrue(preSql.contains("HAVING singer_count > 100"),
                "Nested aggregated metric filter should become HAVING: " + preSql);
        assertTrue(translated.toLowerCase().contains("having count(distinct singer_name) > 100"),
                "Lifted nested metric should then be expanded: " + translated);
    }

    private QueryStatement buildSingerStatement(String sql, boolean includeModelMeasures) {
        ModelDetail modelDetail = new ModelDetail();
        modelDetail.setMeasures(includeModelMeasures
                ? Lists.newArrayList(new Measure("播放量", "js_play_cnt", "sum", 1))
                : Collections.emptyList());

        ModelResp modelResp = new ModelResp();
        modelResp.setId(7L);
        modelResp.setBizName("singer");
        modelResp.setModelDetail(modelDetail);

        MetricSchemaResp singerCount = new MetricSchemaResp();
        singerCount.setBizName("singer_count");
        singerCount.setName("歌手数");
        singerCount.setMetricDefineType(MetricDefineType.FIELD);
        MetricDefineByFieldParams fieldParams = new MetricDefineByFieldParams();
        fieldParams.setExpr("count(distinct singer_name)");
        fieldParams.setFields(Lists.newArrayList(new FieldParam("singer_name")));
        singerCount.setMetricDefineByFieldParams(fieldParams);

        MetricSchemaResp playCount = new MetricSchemaResp();
        playCount.setBizName("js_play_cnt");
        playCount.setName("播放量");
        playCount.setMetricDefineType(MetricDefineType.MEASURE);
        MetricDefineByMeasureParams measureParams = new MetricDefineByMeasureParams();
        measureParams.setExpr("js_play_cnt");
        measureParams.setMeasures(
                Lists.newArrayList(new Measure("播放量", "js_play_cnt", "sum", 1)));
        playCount.setMetricDefineByMeasureParams(measureParams);

        SemanticSchemaResp semanticSchema = new SemanticSchemaResp();
        semanticSchema.setModelResps(List.of(modelResp));
        semanticSchema.setMetrics(List.of(singerCount, playCount));

        OntologyQuery ontologyQuery = new OntologyQuery();
        LinkedHashSet<MetricSchemaResp> queryMetrics = new LinkedHashSet<>();
        queryMetrics.add(singerCount);
        queryMetrics.add(playCount);
        ontologyQuery.getMetricMap().put("singer", queryMetrics);

        SqlQuery sqlQuery = new SqlQuery();
        sqlQuery.setTable("t_3");
        sqlQuery.setSql(sql);

        QueryStatement statement = new QueryStatement();
        statement.setSemanticSchema(semanticSchema);
        statement.setOntologyQuery(ontologyQuery);
        statement.setSqlQuery(sqlQuery);
        return statement;
    }
}
