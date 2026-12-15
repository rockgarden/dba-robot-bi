package com.tencent.supersonic.headless.server.utils;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.tencent.supersonic.common.pojo.DataFormat;
import com.tencent.supersonic.common.pojo.enums.SensitiveLevelEnum;
import com.tencent.supersonic.headless.api.pojo.DimValueMap;
import com.tencent.supersonic.headless.api.pojo.DimensionTimeTypeParams;
import com.tencent.supersonic.headless.api.pojo.Identify;
import com.tencent.supersonic.headless.api.pojo.Measure;
import com.tencent.supersonic.headless.api.pojo.SchemaItem;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.request.ModelDescReq;
import com.tencent.supersonic.headless.api.pojo.response.DimensionResp;
import com.tencent.supersonic.headless.api.pojo.response.MetricResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import dev.langchain4j.model.input.Prompt;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AliasGenerateHelperTest {

    @Test
    void extractJsonStringFromAiMessage1() {

        /** { "name": "Alice", "age": 25, "city": "New York" } */
        String testJson1 = "{\"name\": \"Alice\", \"age\": 25, \"city\": \"New York\"}";
        AliasGenerateHelper.extractJsonStringFromAiMessage(testJson1);
    }

    @Test
    void extractJsonStringFromAiMessage2() {

        /** ``` { "name": "Alice", "age": 25, "city": "New York" } ``` */
        String testJson2 = "```\n" + "{\n" + "    \"name\": \"Alice\",\n" + "    \"age\": 25,\n"
                + "    \"city\": \"New York\"\n" + "}\n" + "```";
        AliasGenerateHelper.extractJsonStringFromAiMessage(testJson2);
    }

    @Test
    void extractJsonStringFromAiMessage3() {

        /**
         * I understand that you want me to generate a JSON object with two properties: `tran` and
         * `alias`.... ```json { "name": "Alice", "age": 25, "city": "New York" } ``` Please let me
         * know if there is any problem.
         */
        String testJson3 =
                "I understand that you want me to generate a JSON object with two properties: "
                        + "`tran` and `alias`...." + "```json\n" + "{\n"
                        + "    \"name\": \"Alice\",\n" + "    \"age\": 25,\n"
                        + "    \"city\": \"New York\"\n" + "}\n" + "```"
                        + "Please let me know if there is any problem.";
        AliasGenerateHelper.extractJsonStringFromAiMessage(testJson3);
    }

    @Test
    void extractJsonStringFromAiMessage4() {

        String testJson4 =
                "Based on the provided JSON-schema, I will construct the answer as follows:\n"
                        + "\n" + "[\n" + "  \"作者名称\",\n" + "  \"作者姓名\",\n" + "  \"创作者\",\n"
                        + "  \"作者信息\"\n" + "]\n" + "\n"
                        + "This answer conforms to the format described in the JSON-schema";
        AliasGenerateHelper.extractJsonStringFromAiMessage(testJson4);
    }

    @Test
    void buildDataSetDescriptionMetadataJsonIncludesModelsRichFieldsDeduplicatesAndCaps() {
        AliasGenerateHelper helper = new AliasGenerateHelper();

        ModelResp model = new ModelResp();
        model.setName("艺人主表模型");
        model.setBizName("singer_model");
        model.setDescription("存储歌手基础档案与活跃统计");

        DimensionResp timeDim = new DimensionResp();
        timeDim.setName("数据日期");
        timeDim.setBizName("imp_date");
        timeDim.setType(DimensionType.partition_time);
        timeDim.setDescription("按天分区日期");

        DimensionResp dupWithoutDesc = new DimensionResp();
        dupWithoutDesc.setName("数据日期");
        dupWithoutDesc.setBizName("imp_date");

        List<SchemaItem> metrics = new ArrayList<>();
        for (int i = 1; i <= AliasGenerateHelper.MAX_DATASET_DESC_FIELDS + 5; i++) {
            MetricResp m = new MetricResp();
            m.setName("指标" + i);
            m.setBizName("metric_" + i);
            m.setDescription("口径说明" + i);
            metrics.add(m);
        }

        String json = helper.buildDataSetDescriptionMetadataJson(
                "歌手数据集",
                "singer_ds",
                List.of(model),
                List.of(dupWithoutDesc, timeDim),
                metrics,
                "已有描述含'单引号'\n和换行");

        JSONObject parsed = JSON.parseObject(json);
        assertEquals("歌手数据集", parsed.getString("name"));
        assertEquals("singer_ds", parsed.getString("bizName"));
        assertEquals("已有描述含'单引号'\n和换行", parsed.getString("currentDesc"));

        JSONArray models = parsed.getJSONArray("models");
        assertEquals(1, models.size());
        assertEquals("存储歌手基础档案与活跃统计", models.getJSONObject(0).getString("description"));

        JSONArray dims = parsed.getJSONArray("dimensions");
        assertEquals(1, dims.size());
        assertEquals("partition_time", dims.getJSONObject(0).getString("type"));
        assertEquals("按天分区日期", dims.getJSONObject(0).getString("description"));

        JSONArray metricArr = parsed.getJSONArray("metrics");
        assertEquals(AliasGenerateHelper.MAX_DATASET_DESC_FIELDS, metricArr.size());
        assertEquals(AliasGenerateHelper.MAX_DATASET_DESC_FIELDS + 5,
                parsed.getIntValue("totalMetrics"));
    }

    @Test
    void generateDataSetDescriptionRendersCleanPromptAndSanitizesOutput() {
        AtomicReference<String> capturedPrompt = new AtomicReference<>();
        AliasGenerateHelper helper = new AliasGenerateHelper() {
            @Override
            protected String getChatCompletion(Prompt prompt) {
                capturedPrompt.set(prompt.text());
                return "```markdown\n数据集描述：“面向艺人业务主题，支持按流派、活跃区域分析活跃度与播放量。”\n```";
            }
        };

        DimensionResp dim = new DimensionResp();
        dim.setName("流派");
        dim.setBizName("genre");
        MetricResp metric = new MetricResp();
        metric.setName("活跃度");
        metric.setBizName("activeness");

        String result = helper.generateDataSetDescription(
                "歌手数据集", "singer", List.of(), List.of(dim), List.of(metric), "", "");

        assertEquals("面向艺人业务主题，支持按流派、活跃区域分析活跃度与播放量。", result);
        String promptText = capturedPrompt.get();
        assertNotNull(promptText);
        assertTrue(promptText.contains("严禁编造元数据中未出现的指标"));
        assertFalse(promptText.contains("4. 5."));
        assertFalse(promptText.contains("7. 补充要求"));

        helper.generateDataSetDescription(
                "歌手数据集", "singer", List.of(), List.of(dim), List.of(metric), "", "突出时间粒度");
        assertTrue(capturedPrompt.get().contains("7. 补充要求：突出时间粒度"));
    }

    @Test
    void cleanPlainDescriptionStripsFencesPrefixesAndWrappingQuotes() {
        assertEquals("纯文本描述", AliasGenerateHelper.cleanPlainDescription("  纯文本描述  "));
        assertEquals("支持营收分析", AliasGenerateHelper.cleanPlainDescription("数据集描述：支持营收分析"));
        assertEquals("支持营收分析",
                AliasGenerateHelper.cleanPlainDescription("数据集描述：\n```text\n支持营收分析\n```"));
        assertEquals("Supports revenue analytics.",
                AliasGenerateHelper.cleanPlainDescription("```\nDescription: \"Supports revenue analytics.\"\n```"));
        assertEquals("Total valid downloads.",
                AliasGenerateHelper.cleanPlainDescription("Business Definition: Total valid downloads."));
        assertEquals("Total valid downloads.",
                AliasGenerateHelper.cleanPlainDescription("Metric Business Definition: Total valid downloads."));
        // 句内多组引号不得被误拆首尾
        assertEquals("“歌手”与“专辑”指标数据集",
                AliasGenerateHelper.cleanPlainDescription("“歌手”与“专辑”指标数据集"));
        assertEquals("", AliasGenerateHelper.cleanPlainDescription("   "));
    }

    @Test
    void buildDataSetDescriptionMetadataJsonPrioritizesTimeAndDescribedDimensionsBeforeCapping() {
        AliasGenerateHelper helper = new AliasGenerateHelper();
        List<SchemaItem> dims = new ArrayList<>();
        for (int i = 1; i <= AliasGenerateHelper.MAX_DATASET_DESC_FIELDS + 5; i++) {
            DimensionResp d = new DimensionResp();
            d.setName("字段" + i);
            d.setBizName("col_" + i);
            dims.add(d);
        }
        DimensionResp described = new DimensionResp();
        described.setName("流派");
        described.setBizName("genre");
        described.setDescription("音乐流派分类");
        dims.add(described);

        DimensionResp lateTimeDim = new DimensionResp();
        lateTimeDim.setName("数据日期");
        lateTimeDim.setBizName("imp_date");
        lateTimeDim.setType(DimensionType.partition_time);
        dims.add(lateTimeDim);

        String json = helper.buildDataSetDescriptionMetadataJson(
                "宽表数据集", "wide_ds", List.of(), dims, List.of(), "");
        JSONObject parsed = JSON.parseObject(json);
        JSONArray dimArr = parsed.getJSONArray("dimensions");
        assertEquals(AliasGenerateHelper.MAX_DATASET_DESC_FIELDS, dimArr.size());
        assertEquals("数据日期", dimArr.getJSONObject(0).getString("name"));
        assertEquals("流派", dimArr.getJSONObject(1).getString("name"));
    }

    @Test
    void buildModelDescriptionMetadataJsonIncludesIdentifiersAndDeduplicatesMeasures() {
        AliasGenerateHelper helper = new AliasGenerateHelper();
        ModelDescReq req = new ModelDescReq();
        req.setName("订单事实模型");
        req.setBizName("order_fact");
        req.setTableName("dw_order_fact");
        req.setDescription("含'单引号'\n已有描述");
        req.setIdentifiers(List.of(
                new Identify("订单ID", "primary", "order_id"),
                new Identify("用户ID", "foreign", "user_id")));

        DimensionResp timeDim = new DimensionResp();
        timeDim.setName("下单日期");
        timeDim.setBizName("order_date");
        timeDim.setType(DimensionType.partition_time);
        req.setDimensions(List.of(timeDim));

        MetricResp publishedMetric = new MetricResp();
        publishedMetric.setName("订单金额");
        publishedMetric.setBizName("order_amount");
        publishedMetric.setDescription("已支付订单总金额");
        req.setMetrics(List.of(publishedMetric));

        // order_amount 已作为指标发布，offline_cost(isCreateMetric=1)虽已下线但不得借由 measures 回流；shipping_fee 未发布为指标，应保留
        req.setMeasures(List.of(
                new Measure("订单金额", "order_amount", "order_amount", "sum", "元", 1),
                new Measure("已下线成本", "offline_cost", "offline_cost", "sum", "元", 1),
                new Measure("运费", "shipping_fee", "shipping_fee", "sum", "元", 0)));

        String json = helper.buildModelDescriptionMetadataJson(req);
        JSONObject parsed = JSON.parseObject(json);
        assertEquals("订单事实模型", parsed.getString("name"));
        assertEquals("dw_order_fact", parsed.getString("tableName"));
        assertEquals("含'单引号'\n已有描述", parsed.getString("currentDesc"));
        assertEquals(2, parsed.getJSONArray("identifiers").size());
        assertEquals("primary", parsed.getJSONArray("identifiers").getJSONObject(0).getString("type"));
        assertEquals("partition_time", parsed.getJSONArray("dimensions").getJSONObject(0).getString("type"));
        assertEquals(1, parsed.getJSONArray("metrics").size());
        JSONArray measures = parsed.getJSONArray("measures");
        assertEquals(1, measures.size());
        assertEquals("运费", measures.getJSONObject(0).getString("name"));
    }

    @Test
    void generateModelDescriptionRendersCleanPromptAndSanitizesModelPrefix() {
        AtomicReference<String> capturedPrompt = new AtomicReference<>();
        AliasGenerateHelper helper = new AliasGenerateHelper() {
            @Override
            protected String getChatCompletion(Prompt prompt) {
                capturedPrompt.set(prompt.text());
                return "```text\n模型描述：以订单ID为主键记录交易事实，支持按日期统计订单金额。\n```";
            }
        };

        ModelDescReq req = new ModelDescReq();
        req.setName("订单事实模型");
        req.setBizName("order_fact");
        req.setIdentifiers(List.of(new Identify("订单ID", "primary", "order_id")));

        String result = helper.generateModelDescription(req);
        assertEquals("以订单ID为主键记录交易事实，支持按日期统计订单金额。", result);
        String promptText = capturedPrompt.get();
        assertNotNull(promptText);
        assertTrue(promptText.contains("严禁编造元数据中未出现的指标"));
        assertFalse(promptText.contains("4. 5."));
        assertFalse(promptText.contains("7. 补充要求"));

        req.setPrompt("突出订单粒度");
        helper.generateModelDescription(req);
        assertTrue(capturedPrompt.get().contains("7. 补充要求：突出订单粒度"));
    }

    @Test
    void buildMetricDescriptionMetadataJsonIncludesFormulaModelMeasuresAndFormat() {
        AliasGenerateHelper helper = new AliasGenerateHelper();
        DataFormat dataFormat = new DataFormat();
        dataFormat.setDecimalPlaces(2);
        dataFormat.setNeedMultiply100(true);

        Measure measure = new Measure("下载次数", "downloads", "downloads", "sum", "次", 1);
        measure.setConstraint("status = 'valid'");
        measure.setDescription("有效下载原始度量");

        AliasGenerateHelper.MetricDescContext context =
                AliasGenerateHelper.MetricDescContext.builder()
                        .name("下载转化率")
                        .bizName("download_rate")
                        .alias("下载率,转化率")
                        .description("已有口径含'单引号'\n和换行")
                        .modelName("歌手内容模型")
                        .modelBizName("singer_content")
                        .tableName("dw_singer_content")
                        .modelDescription("记录歌手作品曝光与下载行为")
                        .metricType("DERIVED")
                        .defineType("MEASURE")
                        .expr("downloads / impressions")
                        .filterSql("is_test = 0")
                        .measures(List.of(measure))
                        .dataFormatType("percent")
                        .dataFormat(dataFormat)
                        .classifications("核心指标,增长")
                        .sensitiveLevel(SensitiveLevelEnum.HIGH.getCode())
                        .isTag(0)
                        .build();

        String json = helper.buildMetricDescriptionMetadataJson(context);
        JSONObject parsed = JSON.parseObject(json);
        assertEquals("下载转化率", parsed.getString("name"));
        assertEquals("download_rate", parsed.getString("bizName"));
        assertEquals("已有口径含'单引号'\n和换行", parsed.getString("currentDesc"));
        assertEquals("DERIVED", parsed.getString("metricType"));
        assertEquals("MEASURE", parsed.getString("defineType"));
        assertEquals("downloads / impressions", parsed.getString("expr"));
        assertEquals("is_test = 0", parsed.getString("filterSql"));
        assertEquals("HIGH", parsed.getString("sensitiveLevel"));
        assertEquals("percent", parsed.getString("dataFormatType"));
        assertEquals(2, parsed.getJSONObject("dataFormat").getIntValue("decimalPlaces"));
        assertTrue(parsed.getJSONObject("dataFormat").getBooleanValue("needMultiply100"));
        assertEquals("歌手内容模型", parsed.getJSONObject("model").getString("name"));
        assertEquals("dw_singer_content", parsed.getJSONObject("model").getString("tableName"));
        assertEquals("sum", parsed.getJSONArray("measures").getJSONObject(0).getString("agg"));
        assertEquals("次", parsed.getJSONArray("measures").getJSONObject(0).getString("unit"));
        assertFalse(parsed.containsKey("isTag"));
    }

    @Test
    void generateMetricDescriptionRendersCleanPromptAndSanitizesPrefix() {
        AtomicReference<String> capturedPrompt = new AtomicReference<>();
        AliasGenerateHelper helper = new AliasGenerateHelper() {
            @Override
            protected String getChatCompletion(Prompt prompt) {
                capturedPrompt.set(prompt.text());
                return "```text\n指标业务口径：“统计歌手内容模型中的有效总下载次数（按 downloads 字段求和）。”\n```";
            }
        };

        AliasGenerateHelper.MetricDescContext context =
                AliasGenerateHelper.MetricDescContext.builder()
                        .name("下载量")
                        .bizName("downloads")
                        .defineType("MEASURE")
                        .expr("downloads")
                        .sensitiveLevel(SensitiveLevelEnum.LOW.getCode())
                        .build();

        String result = helper.generateMetricDescription(context);
        assertEquals("统计歌手内容模型中的有效总下载次数（按 downloads 字段求和）。", result);
        String promptText = capturedPrompt.get();
        assertNotNull(promptText);
        assertTrue(promptText.contains("严禁编造元数据中未出现的计算公式"));
        assertFalse(promptText.contains("4. 5."));
        assertFalse(promptText.contains("7. 补充要求"));

        context.setCustomPrompt("强调去重口径");
        helper.generateMetricDescription(context);
        assertTrue(capturedPrompt.get().contains("7. 补充要求：强调去重口径"));
    }

    @Test
    void buildDimensionDescriptionMetadataJsonIncludesExprModelTimeAndValueExamples() {
        AliasGenerateHelper helper = new AliasGenerateHelper();
        List<DimValueMap> valueMaps = new ArrayList<>();
        for (int i = 1; i <= AliasGenerateHelper.MAX_DIM_VALUE_EXAMPLES + 3; i++) {
            DimValueMap vm = new DimValueMap();
            vm.setTechName("code_" + i);
            vm.setBizName("渠道" + i);
            valueMaps.add(vm);
        }

        AliasGenerateHelper.DimensionDescContext timeContext =
                AliasGenerateHelper.DimensionDescContext.builder()
                        .name("数据日期")
                        .bizName("imp_date")
                        .modelName("歌手模型")
                        .tableName("dw_singer")
                        .type("partition_time")
                        .semanticType("CATEGORY")
                        .expr("imp_date")
                        .dataType("VARCHAR")
                        .timeFormat("yyyy-MM-dd")
                        .typeParams(new DimensionTimeTypeParams("true", "day"))
                        .sensitiveLevel(SensitiveLevelEnum.MID.getCode())
                        .dimValueMaps(valueMaps)
                        .build();

        String json = helper.buildDimensionDescriptionMetadataJson(timeContext);
        JSONObject parsed = JSON.parseObject(json);
        assertEquals("数据日期", parsed.getString("name"));
        assertEquals("partition_time", parsed.getString("type"));
        assertFalse(parsed.containsKey("semanticType"));
        assertEquals("yyyy-MM-dd", parsed.getString("timeFormat"));
        assertEquals("day", parsed.getString("timeGranularity"));
        assertTrue(parsed.getBooleanValue("isPrimaryTime"));
        assertEquals("MID", parsed.getString("sensitiveLevel"));
        assertEquals("歌手模型", parsed.getJSONObject("model").getString("name"));
        assertEquals(AliasGenerateHelper.MAX_DIM_VALUE_EXAMPLES,
                parsed.getJSONArray("valueExamples").size());
    }

    @Test
    void generateDimensionDescriptionRendersCleanPromptAndSanitizesPrefix() {
        AtomicReference<String> capturedPrompt = new AtomicReference<>();
        AliasGenerateHelper helper = new AliasGenerateHelper() {
            @Override
            protected String getChatCompletion(Prompt prompt) {
                capturedPrompt.set(prompt.text());
                return "维度描述：标识歌手所属音乐流派，用于按流派筛选与分组统计。";
            }
        };

        String result = helper.generateDimensionDescription(
                "流派", "genre", "风格", "categorical", 0, "", null);
        assertEquals("标识歌手所属音乐流派，用于按流派筛选与分组统计。", result);
        String promptText = capturedPrompt.get();
        assertNotNull(promptText);
        assertTrue(promptText.contains("\"sensitiveLevel\":\"LOW\""));
        assertFalse(promptText.contains("4. 5."));
        assertFalse(promptText.contains("7. 补充要求"));
    }

    @Test
    void extractShortNameFromCommentAndSanitizeSampleValues() {
        assertEquals("用户状态",
                AliasGenerateHelper.extractShortNameFromComment("用户状态（0禁用，1正常）"));
        assertEquals("支付方式",
                AliasGenerateHelper.extractShortNameFromComment("“支付方式：1微信 2支付宝”"));
        assertEquals("歌手流派", AliasGenerateHelper.extractShortNameFromComment("  歌手流派  "));
        assertEquals(null, AliasGenerateHelper.extractShortNameFromComment("   "));

        assertEquals("138****5678", AliasGenerateHelper.sanitizeSampleValue("13812345678"));
        assertEquals("1101**********123X",
                AliasGenerateHelper.sanitizeSampleValue("11010119900101123X"));
        assertEquals("a***@example.com",
                AliasGenerateHelper.sanitizeSampleValue("alice@example.com"));
        String longVal = "a".repeat(80);
        String sanitized = AliasGenerateHelper.sanitizeSampleValue(longVal);
        assertEquals(67, sanitized.length());
        assertTrue(sanitized.endsWith("..."));
    }

    @Test
    void inferFieldNamesAndGenerateCleanAliases() {
        AtomicReference<String> capturedPrompt = new AtomicReference<>();
        AliasGenerateHelper helper = new AliasGenerateHelper() {
            @Override
            protected String getChatCompletion(Prompt prompt) {
                capturedPrompt.set(prompt.text());
                if (prompt.text().contains("MODEL_FIELD_NAME")
                        || prompt.text().contains("sampleValues")) {
                    return "```json\n[{\"bizName\":\"stat_cd\",\"name\":\"支付状态\"}]\n```";
                }
                return "[\"支付状态\", \"stat_cd\", \"订单状态\", \"付款状态\", \"订单状态\"]";
            }
        };

        var inferred = helper.inferFieldNames("订单模型", "dw_order",
                List.of(AliasGenerateHelper.FieldNameCandidate.builder()
                        .bizName("stat_cd")
                        .dataType("VARCHAR")
                        .semanticRole("categorical")
                        .sampleValues(List.of("已支付", "待支付"))
                        .build()));
        assertEquals("支付状态", inferred.get("stat_cd"));
        assertTrue(capturedPrompt.get().contains("已支付"));

        String aliases = helper.generateCleanAliases(
                "dimension", "支付状态", "stat_cd", "订单模型", "订单支付状态");
        assertEquals("订单状态,付款状态", aliases);
    }

    @Test
    void generateCleanAliasesInjectsSiblingFieldsAndFiltersSiblingCollisions() {
        AtomicReference<String> capturedPrompt = new AtomicReference<>();
        AliasGenerateHelper helper = new AliasGenerateHelper() {
            @Override
            public String getChatCompletion(Prompt prompt) {
                capturedPrompt.set(prompt.text());
                return "[\"演唱者\", \"歌曲名称\", \"艺人\", \"歌手名称\"]";
            }
        };

        String aliases = helper.generateCleanAliases(
                "dimension", "歌手名称", "singer_name", "歌手", "歌手姓名维度",
                List.of("歌手名称", "歌曲名称", "活动区域", "音乐风格"));
        assertTrue(capturedPrompt.get().contains("#SameModelOtherFields:"));
        assertTrue(capturedPrompt.get().contains("歌曲名称"));
        assertFalse(capturedPrompt.get().contains("\"歌手名称\""));
        // 自身名称 "歌手名称" 和兄弟字段名 "歌曲名称" 均应被过滤
        assertEquals("演唱者,艺人", aliases);
    }
}
