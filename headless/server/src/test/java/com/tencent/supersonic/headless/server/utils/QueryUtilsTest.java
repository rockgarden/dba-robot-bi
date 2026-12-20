package com.tencent.supersonic.headless.server.utils;

import com.tencent.supersonic.common.pojo.QueryColumn;
import com.tencent.supersonic.headless.api.pojo.response.MetricSchemaResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticQueryResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticSchemaResp;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;

class QueryUtilsTest {

    @Test
    void populateQueryColumnsPropagatesMetricUnitForDirectAndAliasMatches() {
        MetricSchemaResp pv = new MetricSchemaResp();
        pv.setModelId(2L);
        pv.setName("访问次数");
        pv.setBizName("pv");
        pv.setUnit("次");
        pv.setDescription("一段时间内用户的访问次数");

        MetricSchemaResp pvAvg = new MetricSchemaResp();
        pvAvg.setModelId(2L);
        pvAvg.setName("人均访问次数");
        pvAvg.setBizName("pv_avg");
        pvAvg.setUnit("次/人");

        SemanticSchemaResp schemaResp = new SemanticSchemaResp();
        schemaResp.setMetrics(Arrays.asList(pv, pvAvg));
        schemaResp.setDimensions(Collections.emptyList());

        QueryColumn directCol = new QueryColumn("pv", "BIGINT");
        QueryColumn aliasCol = new QueryColumn("人均访问次数", "DOUBLE");
        aliasCol.setShowType("NUMBER");

        SemanticQueryResp queryResp = new SemanticQueryResp();
        queryResp.setColumns(Arrays.asList(directCol, aliasCol));

        new QueryUtils().populateQueryColumns(queryResp, schemaResp);

        assertEquals("次", directCol.getUnit());
        assertEquals("pv", directCol.getMetricBizName());
        assertEquals("次/人", aliasCol.getUnit());
        assertEquals("pv_avg", aliasCol.getMetricBizName());
    }
}
