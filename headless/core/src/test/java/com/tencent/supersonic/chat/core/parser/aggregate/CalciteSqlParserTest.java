package com.tencent.supersonic.chat.core.parser.aggregate;

import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;

import java.util.*;

public class CalciteSqlParserTest {

    @Test
    public void testRepro() throws Exception {
        String sql = "SELECT\n"
                + "    tunnel_code,\n"
                + "    tunnel_name,\n"
                + "    route_name,\n"
                + "    route_code,\n"
                + "    tunnel_length,\n"
                + "    tunnel_net_width,\n"
                + "    tunnel_net_height,\n"
                + "    manage_unit_name,\n"
                + "    regioncode,\n"
                + "    CASE\n"
                + "        WHEN manage_unit_name LIKE '%灵峰街道%' THEN '安吉县'\n"
                + "        WHEN manage_unit_name LIKE '%天荒坪%' THEN '安吉县'\n"
                + "        WHEN manage_unit_name LIKE '%孝丰镇%' THEN '安吉县'\n"
                + "        WHEN manage_unit_name LIKE '%湖州湖皖高速公路有限公司%' THEN '安吉县'\n"
                + "        WHEN manage_unit_name LIKE '%安吉%' THEN '安吉县'\n"
                + "        WHEN manage_unit_name LIKE '%太湖图影管委会%' THEN '长兴县'\n"
                + "        WHEN manage_unit_name LIKE '%浙江长宜高速公路有限公司%' THEN '长兴县'\n"
                + "        WHEN manage_unit_name LIKE '%长兴%' THEN '长兴县'\n"
                + "        WHEN manage_unit_name LIKE '%莫干山镇农村公路管理站%' THEN '德清县'\n"
                + "        WHEN manage_unit_name LIKE '%德清%' THEN '德清县'\n"
                + "        WHEN manage_unit_name LIKE '%南浔%' THEN '南浔区'\n"
                + "        WHEN manage_unit_name LIKE '%吴兴%' THEN '吴兴区'\n"
                + "        WHEN manage_unit_name LIKE '%湖州市公路与运输管理中心直属分中心%'\n"
                + "            THEN '吴兴区'\n"
                + "        WHEN manage_unit_name LIKE '%南太湖%' THEN '南太湖新区'\n"
                + "        ELSE '市辖区'\n"
                + "    END AS regionname,\n"
                + "    tunnel_classification_length,\n"
                + "    reportyear,\n"
                + "    reportmonth,\n"
                + "    reportdate,\n"
                + "    CAST(start_pile_number AS CHAR) AS start_pile_number\n"
                + "FROM rep_highway_tunnel_detail_v2\n"
                + "\n"
                + "UNION ALL\n"
                + "\n"
                + "SELECT\n"
                + "    tunnel_code,\n"
                + "    tunnel_name,\n"
                + "    route_name,\n"
                + "    route_code,\n"
                + "    tunnel_length,\n"
                + "    tunnel_net_width,\n"
                + "    tunnel_net_height,\n"
                + "    manage_unit_name,\n"
                + "    regioncode,\n"
                + "    regionname,\n"
                + "    tunnel_classification_length,\n"
                + "    reportyear,\n"
                + "    reportmonth,\n"
                + "    reportdate,\n"
                + "    CAST(tunnel_entry_stake AS CHAR) AS start_pile_number\n"
                + "FROM rep_highway_tunnel_detail_v3";

        System.out.println("MultiTableFieldExtractor: " + com.tencent.supersonic.headless.core.utils.MultiTableFieldExtractor.getFieldsWithSubQuery(sql));
        System.out.println("SqlSelectHelper: " + com.tencent.supersonic.common.jsqlparser.SqlSelectHelper.getFieldsWithSubQuery(sql));
        com.tencent.supersonic.headless.api.pojo.response.ModelResp modelResp = new com.tencent.supersonic.headless.api.pojo.response.ModelResp();
        modelResp.setName("sdxx");
        com.tencent.supersonic.headless.api.pojo.ModelDetail modelDetail = new com.tencent.supersonic.headless.api.pojo.ModelDetail();
        modelDetail.setDbType("MYSQL");
        modelDetail.setSqlQuery(sql);
        List<com.tencent.supersonic.headless.api.pojo.Dimension> dimensions = new java.util.ArrayList<>();
        String[] dimNames = {"manage_unit_name", "regioncode", "regionname", "tunnel_classification_length",
                "reportyear", "reportmonth", "reportdate", "tunnel_code", "tunnel_name", "route_name",
                "route_code", "tunnel_net_width", "tunnel_net_height", "start_pile_number"};
        for (String dimName : dimNames) {
            com.tencent.supersonic.headless.api.pojo.Dimension d = new com.tencent.supersonic.headless.api.pojo.Dimension();
            d.setName(dimName);
            d.setExpr(dimName);
            dimensions.add(d);
        }
        modelDetail.setDimensions(dimensions);

        List<com.tencent.supersonic.headless.api.pojo.Measure> measures = new java.util.ArrayList<>();
        com.tencent.supersonic.headless.api.pojo.Measure m = new com.tencent.supersonic.headless.api.pojo.Measure();
        m.setName("tunnel_length");
        m.setExpr("tunnel_length");
        m.setAgg("sum");
        modelDetail.setMeasures(measures);
        modelDetail.setIdentifiers(new java.util.ArrayList<>());
        modelResp.setModelDetail(modelDetail);

        com.tencent.supersonic.headless.core.pojo.Ontology ontology = new com.tencent.supersonic.headless.core.pojo.Ontology();
        com.tencent.supersonic.headless.api.pojo.response.DatabaseResp dbResp = new com.tencent.supersonic.headless.api.pojo.response.DatabaseResp();
        dbResp.setType("MYSQL");
        ontology.setDatabase(dbResp);
        com.tencent.supersonic.headless.core.translator.parser.calcite.S2CalciteSchema schema =
                com.tencent.supersonic.headless.core.translator.parser.calcite.S2CalciteSchema.builder()
                        .schemaKey("TEST")
                        .ontology(ontology)
                        .build();
        org.apache.calcite.sql.validate.SqlValidatorScope scope =
                com.tencent.supersonic.headless.core.translator.parser.calcite.SchemaBuilder.getScope(schema);

        try {
            com.tencent.supersonic.headless.core.translator.parser.calcite.DataModelNode.build(modelResp, scope);
            System.out.println("DataModelNode.build success!");
        } catch (Throwable t) {
            System.out.println("DataModelNode.build failed: " + t.getMessage());
            t.printStackTrace(System.out);
        }

        Set<com.tencent.supersonic.headless.api.pojo.response.MetricSchemaResp> queryMetrics = new HashSet<>();
        com.tencent.supersonic.headless.api.pojo.response.MetricSchemaResp msr = new com.tencent.supersonic.headless.api.pojo.response.MetricSchemaResp();
        msr.setName("tunnel_length");
        msr.setFields(new HashSet<>(Arrays.asList("tunnel_length")));
        queryMetrics.add(msr);
        Set<com.tencent.supersonic.headless.api.pojo.response.DimSchemaResp> queryDimensions = new HashSet<>();
        com.tencent.supersonic.headless.core.translator.parser.calcite.TableView tv =
                com.tencent.supersonic.headless.core.translator.parser.calcite.SqlBuilder.renderOne(
                        queryMetrics, queryDimensions, modelResp, scope, schema);
        Assertions.assertNotNull(tv.getTable());
    }
}
