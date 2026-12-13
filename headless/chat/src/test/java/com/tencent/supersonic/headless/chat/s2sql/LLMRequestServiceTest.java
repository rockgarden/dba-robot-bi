package com.tencent.supersonic.headless.chat.s2sql;

import com.tencent.supersonic.common.pojo.DimensionConstants;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.DimensionTimeTypeParams;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaElementMatch;
import com.tencent.supersonic.headless.api.pojo.SchemaElementType;
import com.tencent.supersonic.headless.api.pojo.SemanticSchema;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.request.QueryNLReq;
import com.tencent.supersonic.headless.chat.ChatQueryContext;
import com.tencent.supersonic.headless.chat.mapper.PartitionTimeMapper;
import com.tencent.supersonic.headless.chat.parser.ParserConfig;
import com.tencent.supersonic.headless.chat.parser.llm.LLMRequestService;
import com.tencent.supersonic.headless.chat.parser.llm.PromptHelper;
import com.tencent.supersonic.headless.chat.query.llm.s2sql.LLMReq;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;

import static com.tencent.supersonic.headless.chat.parser.ParserConfig.PARSER_FIELDS_COUNT_THRESHOLD;
import static com.tencent.supersonic.headless.chat.parser.ParserConfig.PARSER_LINKING_VALUE_ENABLE;
import static com.tencent.supersonic.headless.chat.parser.ParserConfig.PARSER_STRATEGY_TYPE;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class LLMRequestServiceTest {

    @Test
    void rewrittenQuestionDoesNotChangeOriginalRequest() {
        ParserConfig config = mock(ParserConfig.class);
        when(config.getParameterValue(PARSER_FIELDS_COUNT_THRESHOLD)).thenReturn("6");
        when(config.getParameterValue(PARSER_LINKING_VALUE_ENABLE)).thenReturn("false");
        when(config.getParameterValue(PARSER_STRATEGY_TYPE)).thenReturn("ONE_PASS_SELF_CONSISTENCY");
        LLMRequestService service = new LLMRequestService();
        ReflectionTestUtils.setField(service, "parserConfig", config);

        DataSetSchema schema = new DataSetSchema();
        schema.setDataSet(SchemaElement.builder().id(1L).dataSetId(1L).name("sales").build());
        QueryNLReq request = new QueryNLReq();
        request.setQueryText("original question");
        ChatQueryContext context = new ChatQueryContext(request);
        context.setSemanticSchema(new SemanticSchema(Collections.singletonList(schema)));

        assertEquals("rewritten question", service.getLlmReq(context, 1L, "rewritten question")
                .getQueryText());
        assertEquals("original question", request.getQueryText());
        assertEquals("original question", service.getLlmReq(context, 1L).getQueryText());
    }

    @Test
    void populatesDataSetDescriptionAndRendersTableDescriptionWhenPresent() {
        ParserConfig config = mock(ParserConfig.class);
        when(config.getParameterValue(PARSER_FIELDS_COUNT_THRESHOLD)).thenReturn("6");
        when(config.getParameterValue(PARSER_LINKING_VALUE_ENABLE)).thenReturn("false");
        when(config.getParameterValue(PARSER_STRATEGY_TYPE)).thenReturn("ONE_PASS_SELF_CONSISTENCY");
        LLMRequestService service = new LLMRequestService();
        ReflectionTestUtils.setField(service, "parserConfig", config);
        PromptHelper promptHelper = new PromptHelper();

        DataSetSchema schemaWithDesc = new DataSetSchema();
        schemaWithDesc.setDataSet(SchemaElement.builder().id(1L).dataSetId(1L)
                .name("超音数数据集").description("包含超音数访问统计相关的指标和维度等").build());
        QueryNLReq request = new QueryNLReq();
        request.setQueryText("访问过超音数的部门有哪些？");
        ChatQueryContext context = new ChatQueryContext(request);
        context.setSemanticSchema(new SemanticSchema(Collections.singletonList(schemaWithDesc)));

        LLMReq llmReq = service.getLlmReq(context, 1L);
        assertEquals("包含超音数访问统计相关的指标和维度等", llmReq.getSchema().getDataSetDescription());
        String schemaStr = promptHelper.buildSchemaStr(llmReq);
        assertTrue(schemaStr.contains(
                "Table=[超音数数据集], TableDescription=[包含超音数访问统计相关的指标和维度等],"));

        DataSetSchema schemaWithoutDesc = new DataSetSchema();
        schemaWithoutDesc.setDataSet(
                SchemaElement.builder().id(2L).dataSetId(2L).name("歌手数据集").build());
        ChatQueryContext noDescCtx = new ChatQueryContext(request);
        noDescCtx.setSemanticSchema(new SemanticSchema(Collections.singletonList(schemaWithoutDesc)));
        String noDescSchemaStr = promptHelper.buildSchemaStr(service.getLlmReq(noDescCtx, 2L));
        assertTrue(noDescSchemaStr.contains("Table=[歌手数据集], PartitionTimeField="));
        assertFalse(noDescSchemaStr.contains("TableDescription="));
    }

    @Test
    void deduplicatesRepeatedDimensionsAcrossModelsInBuildSchemaStr() {
        PromptHelper promptHelper = new PromptHelper();
        LLMReq llmReq = new LLMReq();
        LLMReq.LLMSchema schema = new LLMReq.LLMSchema();
        schema.setDataSetName("企业数据集");
        schema.setMetrics(Collections.singletonList(
                SchemaElement.builder().id(1L).name("营收").bizName("revenue").build()));
        schema.setDimensions(Arrays.asList(
                SchemaElement.builder().id(10L).name("公司id").bizName("company_id")
                        .alias(Collections.singletonList("企业id")).build(),
                SchemaElement.builder().id(11L).name("公司id").bizName("company_id")
                        .description("公司唯一标识").build(),
                SchemaElement.builder().id(12L).name("公司名称").bizName("company_name").build()));
        llmReq.setSchema(schema);

        String schemaStr = promptHelper.buildSchemaStr(llmReq);
        assertEquals(1, schemaStr.split("<公司id", -1).length - 1);
        assertTrue(schemaStr.contains("ALIAS '企业id'"));
        assertTrue(schemaStr.contains("COMMENT '公司唯一标识'"));
        assertTrue(schemaStr.contains("<公司名称>"));
    }

    @Test
    void preservesFallbackTimeDimensionInMapperAndPrunedLlmSchema() {
        ParserConfig config = mock(ParserConfig.class);
        when(config.getParameterValue(PARSER_FIELDS_COUNT_THRESHOLD)).thenReturn("1");
        when(config.getParameterValue(PARSER_LINKING_VALUE_ENABLE)).thenReturn("false");
        when(config.getParameterValue(PARSER_STRATEGY_TYPE)).thenReturn("ONE_PASS_SELF_CONSISTENCY");
        LLMRequestService service = new LLMRequestService();
        ReflectionTestUtils.setField(service, "parserConfig", config);

        SchemaElement companyDim = SchemaElement.builder().id(10L).dataSetId(2L).name("公司名称")
                .type(SchemaElementType.DIMENSION).build();
        SchemaElement brandDim = SchemaElement.builder().id(11L).dataSetId(2L).name("品牌名称")
                .type(SchemaElementType.DIMENSION).build();
        // 普通 time 维度（非 partition_time），与 demo 中 `财年` 一致
        SchemaElement yearTimeDim = SchemaElement.builder().id(12L).dataSetId(2L).name("财年")
                .type(SchemaElementType.DIMENSION)
                .extInfo(Collections.singletonMap(DimensionConstants.DIMENSION_TYPE,
                        DimensionType.time))
                .build();
        SchemaElement revenueMetric = SchemaElement.builder().id(20L).dataSetId(2L).name("营收")
                .type(SchemaElementType.METRIC).build();

        DataSetSchema schema = new DataSetSchema();
        schema.setDatabaseType("H2");
        schema.setDataSet(SchemaElement.builder().id(2L).dataSetId(2L).name("企业数据集").build());
        schema.setDimensions(new HashSet<>(Arrays.asList(companyDim, brandDim, yearTimeDim)));
        schema.setMetrics(new HashSet<>(Collections.singletonList(revenueMetric)));

        QueryNLReq request = new QueryNLReq();
        request.setQueryText("2024年营收最高的公司名称");
        ChatQueryContext context = new ChatQueryContext(request);
        context.setSemanticSchema(new SemanticSchema(Collections.singletonList(schema)));
        List<SchemaElementMatch> initialMatches = new ArrayList<>(Arrays.asList(
                SchemaElementMatch.builder().word("公司名称").element(companyDim).build(),
                SchemaElementMatch.builder().word("营收").element(revenueMetric).build()));
        context.getMapInfo().setMatchedElements(2L, initialMatches);

        // 1. 即使未经过 PartitionTimeMapper，字段裁剪分支也应兜底保留主时间维度
        LLMReq llmReq = service.getLlmReq(context, 2L);
        assertTrue(llmReq.getSchema().getDimensions().stream()
                .anyMatch(dim -> "财年".equals(dim.getName())));

        // 2. PartitionTimeMapper 应自动补入普通 time 维度且重复执行不产生重复项
        PartitionTimeMapper mapper = new PartitionTimeMapper();
        mapper.doMap(context);
        mapper.doMap(context);
        long yearMatches = context.getMapInfo().getMatchedElements(2L).stream()
                .filter(m -> m.getElement() != null && "财年".equals(m.getElement().getName()))
                .count();
        assertEquals(1L, yearMatches);
    }

    @Test
    void selectsFactTableTimeDimensionDeterministicallyAndRetainsAllTimeDimensions() {
        ParserConfig config = mock(ParserConfig.class);
        when(config.getParameterValue(PARSER_FIELDS_COUNT_THRESHOLD)).thenReturn("1");
        when(config.getParameterValue(PARSER_LINKING_VALUE_ENABLE)).thenReturn("false");
        when(config.getParameterValue(PARSER_STRATEGY_TYPE)).thenReturn("ONE_PASS_SELF_CONSISTENCY");
        LLMRequestService service = new LLMRequestService();
        ReflectionTestUtils.setField(service, "parserConfig", config);

        // 模拟企业数据集：成立时间 / 品牌成立时间 / 财年 均为普通 time 维度，且 财年 配有 typeParams 且归属事实表
        SchemaElement companyEstTime = SchemaElement.builder().id(3L).dataSetId(2L).model(1L)
                .name("成立时间").type(SchemaElementType.DIMENSION)
                .extInfo(Collections.singletonMap(DimensionConstants.DIMENSION_TYPE,
                        DimensionType.time))
                .build();
        SchemaElement brandEstTime = SchemaElement.builder().id(7L).dataSetId(2L).model(2L)
                .name("品牌成立时间").type(SchemaElementType.DIMENSION)
                .extInfo(Collections.singletonMap(DimensionConstants.DIMENSION_TYPE,
                        DimensionType.time))
                .build();
        SchemaElement fiscalYear = SchemaElement.builder().id(9L).dataSetId(2L).model(3L)
                .name("财年").type(SchemaElementType.DIMENSION)
                .typeParams(new DimensionTimeTypeParams("false", "year"))
                .extInfo(Collections.singletonMap(DimensionConstants.DIMENSION_TYPE,
                        DimensionType.time))
                .build();
        SchemaElement companyDim = SchemaElement.builder().id(10L).dataSetId(2L).model(1L)
                .name("公司名称").type(SchemaElementType.DIMENSION).build();
        SchemaElement revenueMetric = SchemaElement.builder().id(20L).dataSetId(2L).model(3L)
                .name("营收").type(SchemaElementType.METRIC).build();
        SchemaElement profitMetric = SchemaElement.builder().id(21L).dataSetId(2L).model(3L)
                .name("利润").type(SchemaElementType.METRIC).build();

        DataSetSchema schema = new DataSetSchema();
        schema.setDatabaseType("H2");
        schema.setDataSet(SchemaElement.builder().id(2L).dataSetId(2L).name("企业数据集").build());
        schema.setDimensions(new HashSet<>(
                Arrays.asList(companyEstTime, brandEstTime, fiscalYear, companyDim)));
        schema.setMetrics(new HashSet<>(Arrays.asList(revenueMetric, profitMetric)));

        // 无论 HashSet 内部顺序如何，getPartitionDimension 必须确定性选中「财年」而非「成立时间」
        assertEquals("财年", schema.getPartitionDimension().getName());

        QueryNLReq request = new QueryNLReq();
        request.setQueryText("2023年营收最高的是哪个公司");
        ChatQueryContext context = new ChatQueryContext(request);
        context.setSemanticSchema(new SemanticSchema(Collections.singletonList(schema)));
        context.getMapInfo().setMatchedElements(2L, new ArrayList<>(Arrays.asList(
                SchemaElementMatch.builder().word("公司名称").element(companyDim).build(),
                SchemaElementMatch.builder().word("营收").element(revenueMetric).build())));

        LLMReq llmReq = service.getLlmReq(context, 2L);
        assertEquals("财年", llmReq.getSchema().getPartitionTime().getName());
        assertTrue(llmReq.getSchema().getDimensions().stream()
                .anyMatch(d -> "财年".equals(d.getName())));
        assertTrue(llmReq.getSchema().getDimensions().stream()
                .anyMatch(d -> "成立时间".equals(d.getName())));

        // 未设置 LatestDataTime 时不输出该字段；设置后自动透传到 SideInfo
        PromptHelper promptHelper = new PromptHelper();
        assertFalse(promptHelper.buildSideInformation(llmReq).contains("LatestDataTime="));

        context.setLatestDataTime(2L, "2024");
        LLMReq llmReqWithLatest = service.getLlmReq(context, 2L);
        assertEquals("2024", llmReqWithLatest.getLatestDataTime());
        String sideInfo = promptHelper.buildSideInformation(llmReqWithLatest);
        assertTrue(sideInfo.contains("CurrentDate=["));
        assertTrue(sideInfo.contains("LatestDataTime=[2024]"));
    }

    @Test
    void passesFullSchemaForSmallDatasetAndIgnoresNonFieldMatchesInThreshold() {
        ParserConfig config = mock(ParserConfig.class);
        when(config.getParameterValue(PARSER_FIELDS_COUNT_THRESHOLD)).thenReturn("20");
        when(config.getParameterValue(PARSER_LINKING_VALUE_ENABLE)).thenReturn("false");
        when(config.getParameterValue(PARSER_STRATEGY_TYPE)).thenReturn("ONE_PASS_SELF_CONSISTENCY");
        LLMRequestService service = new LLMRequestService();
        ReflectionTestUtils.setField(service, "parserConfig", config);

        SchemaElement dataSetEl = SchemaElement.builder().id(2L).dataSetId(2L).name("企业数据集")
                .type(SchemaElementType.DATASET).build();
        SchemaElement companyName = SchemaElement.builder().id(8L).dataSetId(2L).name("公司名称")
                .type(SchemaElementType.DIMENSION).build();
        SchemaElement companyId = SchemaElement.builder().id(13L).dataSetId(2L).name("公司id")
                .type(SchemaElementType.DIMENSION).build();
        SchemaElement brandName = SchemaElement.builder().id(14L).dataSetId(2L).name("品牌名称")
                .type(SchemaElementType.DIMENSION).build();
        SchemaElement ceo = SchemaElement.builder().id(12L).dataSetId(2L).name("首席执行官")
                .type(SchemaElementType.DIMENSION).build();
        SchemaElement profitGrowth = SchemaElement.builder().id(11L).dataSetId(2L).name("利润同比增长")
                .type(SchemaElementType.METRIC).build();
        SchemaElement valueMatch = SchemaElement.builder().id(8L).dataSetId(2L).name("公司名称")
                .type(SchemaElementType.VALUE).build();

        DataSetSchema schema = new DataSetSchema();
        schema.setDatabaseType("H2");
        schema.setDataSet(dataSetEl);
        schema.setDimensions(new HashSet<>(Arrays.asList(companyName, companyId, brandName, ceo)));
        schema.setMetrics(new HashSet<>(Collections.singletonList(profitGrowth)));

        ChatQueryContext context = new ChatQueryContext(new QueryNLReq());
        context.setSemanticSchema(new SemanticSchema(Collections.singletonList(schema)));
        // 模拟 EmbeddingLlmFilter 遗漏 公司名称，但命中了其余字段 + DATASET + VALUE
        context.getMapInfo().setMatchedElements(2L, new ArrayList<>(Arrays.asList(
                SchemaElementMatch.builder().word("企业数据集").element(dataSetEl).build(),
                SchemaElementMatch.builder().word("公司id").element(companyId).build(),
                SchemaElementMatch.builder().word("品牌名称").element(brandName).build(),
                SchemaElementMatch.builder().word("首席执行官").element(ceo).build(),
                SchemaElementMatch.builder().word("利润同比增长").element(profitGrowth).build(),
                SchemaElementMatch.builder().word("英伟达").element(valueMatch).build())));

        // 1. 中小数据集（总字段数 5 <= 20）：必须传全量字段，保留未被映射的 公司名称
        LLMReq smallDsReq = service.getLlmReq(context, 2L);
        assertTrue(smallDsReq.getSchema().getDimensions().stream()
                .anyMatch(d -> "公司名称".equals(d.getName())));

        // 2. 大数据集阈值场景（总字段数 5 > 4，但去重有效语义字段仅 4 <= 4，DATASET/VALUE 不计入）：仍传全量字段
        when(config.getParameterValue(PARSER_FIELDS_COUNT_THRESHOLD)).thenReturn("4");
        LLMReq nonFieldNoiseReq = service.getLlmReq(context, 2L);
        assertTrue(nonFieldNoiseReq.getSchema().getDimensions().stream()
                .anyMatch(d -> "公司名称".equals(d.getName())));
    }

    @Test
    void sortsMetricsDeterministicallyByRelevanceFirstAndPropagatesPriorExts() {
        ParserConfig config = mock(ParserConfig.class);
        when(config.getParameterValue(PARSER_FIELDS_COUNT_THRESHOLD)).thenReturn("20");
        when(config.getParameterValue(PARSER_LINKING_VALUE_ENABLE)).thenReturn("false");
        when(config.getParameterValue(PARSER_STRATEGY_TYPE)).thenReturn("ONE_PASS_SELF_CONSISTENCY");
        LLMRequestService service = new LLMRequestService();
        ReflectionTestUtils.setField(service, "parserConfig", config);
        PromptHelper promptHelper = new PromptHelper();

        SchemaElement annualTurnover = SchemaElement.builder().id(5L).dataSetId(2L).name("年营业额")
                .bizName("annual_turnover").type(SchemaElementType.METRIC).build();
        SchemaElement revenue = SchemaElement.builder().id(8L).dataSetId(2L).name("营收")
                .bizName("revenue").type(SchemaElementType.METRIC).build();
        SchemaElement profit = SchemaElement.builder().id(9L).dataSetId(2L).name("利润")
                .bizName("profit").type(SchemaElementType.METRIC).build();
        SchemaElement employeeCount = SchemaElement.builder().id(6L).dataSetId(2L).name("员工数")
                .bizName("employee_count").type(SchemaElementType.METRIC).build();

        DataSetSchema schema = new DataSetSchema();
        schema.setDatabaseType("H2");
        schema.setDataSet(SchemaElement.builder().id(2L).dataSetId(2L).name("企业数据集").build());
        schema.setMetrics(new HashSet<>(Arrays.asList(annualTurnover, revenue, profit, employeeCount)));

        QueryNLReq request = new QueryNLReq();
        request.setQueryText("2024年哪些公司的收入超过250亿？");
        request.setPriorExts("口径消歧参考：优先使用 营收");
        ChatQueryContext context = new ChatQueryContext(request);
        context.setSemanticSchema(new SemanticSchema(Collections.singletonList(schema)));
        // 模拟 营收 召回分 0.93 > 年营业额 0.91；员工数与利润未命中
        context.getMapInfo().setMatchedElements(2L, new ArrayList<>(Arrays.asList(
                SchemaElementMatch.builder().word("收入").similarity(0.91).element(annualTurnover).build(),
                SchemaElementMatch.builder().word("收入").similarity(0.93).element(revenue).build())));

        LLMReq llmReq = service.getLlmReq(context, 2L);
        List<SchemaElement> orderedMetrics = llmReq.getSchema().getMetrics();
        assertEquals(4, orderedMetrics.size());
        // 命中项按 similarity 降序排前，未命中项按 name 字典序稳定排列
        assertEquals("营收", orderedMetrics.get(0).getName());
        assertEquals("年营业额", orderedMetrics.get(1).getName());
        assertEquals("利润", orderedMetrics.get(2).getName());
        assertEquals("员工数", orderedMetrics.get(3).getName());

        // 验证 priorExts 透传并渲染到 SideInfo
        assertEquals("口径消歧参考：优先使用 营收", llmReq.getPriorExts());
        String sideInfo = promptHelper.buildSideInformation(llmReq);
        assertTrue(sideInfo.contains("PriorKnowledge=[口径消歧参考：优先使用 营收]"), sideInfo);
    }
}
