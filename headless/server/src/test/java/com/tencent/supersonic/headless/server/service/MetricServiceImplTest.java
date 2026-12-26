package com.tencent.supersonic.headless.server.service;

import com.google.common.collect.Lists;
import com.tencent.supersonic.common.pojo.DataFormat;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.DataFormatTypeEnum;
import com.tencent.supersonic.common.pojo.enums.SensitiveLevelEnum;
import com.tencent.supersonic.common.pojo.enums.StatusEnum;
import com.tencent.supersonic.common.pojo.enums.TypeEnums;
import com.tencent.supersonic.common.pojo.exception.CommonException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.headless.api.pojo.DrillDownDimension;
import com.tencent.supersonic.headless.api.pojo.Field;
import com.tencent.supersonic.headless.api.pojo.FieldParam;
import com.tencent.supersonic.headless.api.pojo.Measure;
import com.tencent.supersonic.headless.api.pojo.MeasureParam;
import com.tencent.supersonic.headless.api.pojo.MetricDefineByFieldParams;
import com.tencent.supersonic.headless.api.pojo.MetricDefineByMeasureParams;
import com.tencent.supersonic.headless.api.pojo.MetricDefineByMetricParams;
import com.tencent.supersonic.headless.api.pojo.MetricParam;
import com.tencent.supersonic.headless.api.pojo.ModelDetail;
import com.tencent.supersonic.headless.api.pojo.RelateDimension;
import com.tencent.supersonic.headless.api.pojo.enums.MetricDefineType;
import com.tencent.supersonic.headless.api.pojo.enums.MetricType;
import com.tencent.supersonic.headless.api.pojo.request.MetricReq;
import com.tencent.supersonic.headless.api.pojo.response.MetricResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.facade.service.ChatLayerService;
import com.tencent.supersonic.headless.server.persistence.dataobject.MetricDO;
import com.tencent.supersonic.headless.server.persistence.repository.MetricRepository;
import com.tencent.supersonic.headless.server.service.impl.DataSetServiceImpl;
import com.tencent.supersonic.headless.server.service.impl.MetricServiceImpl;
import com.tencent.supersonic.headless.server.utils.AliasGenerateHelper;
import com.tencent.supersonic.headless.server.utils.MetricConverter;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.context.ApplicationEventPublisher;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

public class MetricServiceImplTest {

    private MetricServiceImpl buildService(MetricRepository metricRepository,
            ModelService modelService, AliasGenerateHelper aliasGenerateHelper) {
        CollectService collectService = Mockito.mock(CollectService.class);
        ApplicationEventPublisher eventPublisher = Mockito.mock(ApplicationEventPublisher.class);
        DataSetService dataSetService = Mockito.mock(DataSetServiceImpl.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        ChatLayerService chatLayerService = Mockito.mock(ChatLayerService.class);
        return new MetricServiceImpl(metricRepository, modelService, aliasGenerateHelper,
                collectService, dataSetService, eventPublisher, dimensionService, chatLayerService);
    }

    @Test
    void getMetricByModelAndBizNameReturnsExactMetricRegardlessOfResultOrder() {
        MetricRepository metricRepository = Mockito.mock(MetricRepository.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        MetricServiceImpl service = buildService(metricRepository, modelService, aliasGenerateHelper);

        MetricDO budget = new MetricDO();
        budget.setId(1L);
        budget.setModelId(7L);
        budget.setName("年度预算");
        budget.setBizName("annual_budget");
        budget.setUnit("人");
        budget.setDescription("部门编制人数（单位：人）");
        MetricDO headcount = new MetricDO();
        headcount.setId(2L);
        headcount.setModelId(7L);
        headcount.setName("编制人数");
        headcount.setBizName("headcount");
        headcount.setUnit("人");
        headcount.setDescription("部门编制人数（单位：人）");

        when(metricRepository.getMetric(any())).thenReturn(List.of(budget, headcount));
        when(modelService.getModelMap(any())).thenReturn(new HashMap<>());

        MetricResp result = service.getMetric(7L, "headcount");
        Assertions.assertNotNull(result);
        assertEquals(Long.valueOf(2L), result.getId());
        assertEquals("headcount", result.getBizName());
        assertEquals("部门编制人数（单位：人）", result.getDescription());
        assertEquals(Long.valueOf(2L), service.getMetric(7L, " HEADCOUNT ").getId());
        assertNull(service.getMetric(7L, "unknown"));
        assertNull(service.getMetric(null, "headcount"));
        assertNull(service.getMetric(7L, " "));
    }

    @Test
    void mockMetricDescriptionEnrichesMeasureAndModelContext() {
        MetricRepository metricRepository = Mockito.mock(MetricRepository.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        MetricServiceImpl service = buildService(metricRepository, modelService, aliasGenerateHelper);

        ModelResp model = new ModelResp();
        model.setId(7L);
        model.setName("歌手内容模型");
        model.setBizName("singer_content");
        model.setDescription("记录歌手作品下载与曝光");
        ModelDetail detail = new ModelDetail();
        detail.setTableQuery("dw_singer_content");
        Measure modelMeasure = new Measure("下载量", "downloads", "download_cnt", "sum", "次", 1);
        modelMeasure.setDescription("单日有效下载次数");
        detail.setMeasures(List.of(modelMeasure));
        model.setModelDetail(detail);
        when(modelService.getModel(7L)).thenReturn(model);

        when(aliasGenerateHelper.generateMetricDescription(
                any(AliasGenerateHelper.MetricDescContext.class)))
                .thenReturn("统计歌手作品的累计有效下载次数。");

        MetricReq req = new MetricReq();
        req.setModelId(7L);
        req.setName("下载量");
        req.setBizName("downloads");
        req.setMetricDefineType(MetricDefineType.MEASURE);
        MetricDefineByMeasureParams params = new MetricDefineByMeasureParams();
        params.setExpr("downloads");
        Measure reqMeasure = new Measure();
        reqMeasure.setBizName("downloads");
        reqMeasure.setConstraint("is_valid = 1");
        params.setMeasures(List.of(reqMeasure));
        req.setMetricDefineByMeasureParams(params);
        Map<String, Object> ext = new HashMap<>();
        ext.put("prompt", null);
        req.setExt(ext);

        String result = service.mockMetricDescription(req, User.getDefaultUser());
        assertEquals("统计歌手作品的累计有效下载次数。", result);

        ArgumentCaptor<AliasGenerateHelper.MetricDescContext> captor =
                ArgumentCaptor.forClass(AliasGenerateHelper.MetricDescContext.class);
        Mockito.verify(aliasGenerateHelper).generateMetricDescription(captor.capture());
        AliasGenerateHelper.MetricDescContext ctx = captor.getValue();
        assertEquals("歌手内容模型", ctx.getModelName());
        assertEquals("dw_singer_content", ctx.getTableName());
        assertEquals("MEASURE", ctx.getDefineType());
        assertEquals("downloads", ctx.getExpr());
        assertNull(ctx.getCustomPrompt());
        assertEquals(1, ctx.getMeasures().size());
        assertEquals("sum", ctx.getMeasures().get(0).getAgg());
        assertEquals("次", ctx.getMeasures().get(0).getUnit());
        assertEquals("is_valid = 1", ctx.getMeasures().get(0).getConstraint());
    }

    @Test
    void mockMetricDescriptionResolvesDerivedSubMetricsAndFieldTypes() {
        MetricRepository metricRepository = Mockito.mock(MetricRepository.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        MetricServiceImpl service = buildService(metricRepository, modelService, aliasGenerateHelper);

        ModelResp model = new ModelResp();
        model.setId(7L);
        model.setName("内容模型");
        ModelDetail detail = new ModelDetail();
        detail.setFields(List.of(Field.builder().fieldName("dl_cnt").dataType("BIGINT").build()));
        model.setModelDetail(detail);
        when(modelService.getModel(7L)).thenReturn(model);

        MetricDO subDo = new MetricDO();
        subDo.setId(101L);
        subDo.setModelId(7L);
        subDo.setName("下载量");
        subDo.setBizName("downloads");
        subDo.setDescription("有效下载总数");
        when(metricRepository.getMetric(any())).thenReturn(List.of(subDo));
        when(aliasGenerateHelper.generateMetricDescription(
                any(AliasGenerateHelper.MetricDescContext.class)))
                .thenReturn("下载量除以曝光量计算的下载转化率。");

        // 1) METRIC 派生定义
        MetricReq derivedReq = new MetricReq();
        derivedReq.setModelId(7L);
        derivedReq.setName("下载转化率");
        derivedReq.setBizName("dl_rate");
        derivedReq.setMetricDefineType(MetricDefineType.METRIC);
        MetricDefineByMetricParams metricParams = new MetricDefineByMetricParams();
        metricParams.setExpr("downloads / impressions");
        metricParams.setMetrics(List.of(new MetricParam(101L, "downloads")));
        derivedReq.setMetricDefineByMetricParams(metricParams);

        service.mockMetricDescription(derivedReq, User.getDefaultUser());
        ArgumentCaptor<AliasGenerateHelper.MetricDescContext> captor =
                ArgumentCaptor.forClass(AliasGenerateHelper.MetricDescContext.class);
        Mockito.verify(aliasGenerateHelper).generateMetricDescription(captor.capture());
        assertEquals("DERIVED", captor.getValue().getMetricType());
        assertEquals(1, captor.getValue().getReferencedMetrics().size());
        assertEquals("有效下载总数", captor.getValue().getReferencedMetrics().get(0).getDescription());

        // 2) FIELD 定义
        MetricReq fieldReq = new MetricReq();
        fieldReq.setModelId(7L);
        fieldReq.setName("独立下载数");
        fieldReq.setBizName("uv_dl");
        fieldReq.setMetricDefineType(MetricDefineType.FIELD);
        MetricDefineByFieldParams fieldParams = new MetricDefineByFieldParams();
        fieldParams.setExpr("COUNT(DISTINCT dl_cnt)");
        fieldParams.setFields(List.of(new FieldParam("dl_cnt")));
        fieldReq.setMetricDefineByFieldParams(fieldParams);

        service.mockMetricDescription(fieldReq, User.getDefaultUser());
        Mockito.verify(aliasGenerateHelper, Mockito.times(2))
                .generateMetricDescription(captor.capture());
        assertEquals("FIELD", captor.getValue().getDefineType());
        assertEquals("BIGINT", captor.getValue().getFields().get(0).getDataType());
    }

    @Test
    void mockMetricDescriptionValidatesEmptyInputAndBlankLlmOutput() {
        MetricRepository metricRepository = Mockito.mock(MetricRepository.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        MetricServiceImpl service = buildService(metricRepository, modelService, aliasGenerateHelper);

        assertThrows(InvalidArgumentException.class,
                () -> service.mockMetricDescription(null, User.getDefaultUser()));
        assertThrows(InvalidArgumentException.class,
                () -> service.mockMetricDescription(new MetricReq(), User.getDefaultUser()));

        when(aliasGenerateHelper.generateMetricDescription(
                any(AliasGenerateHelper.MetricDescContext.class))).thenReturn("   ");
        MetricReq req = new MetricReq();
        req.setName("下载量");
        assertThrows(CommonException.class,
                () -> service.mockMetricDescription(req, User.getDefaultUser()));
    }

    @Test
    void mockMetricDescriptionDoesNotEmitFabricatedDefineTypeWhenParamsEmptyAndRespectsIsTagToggleOff() {
        MetricRepository metricRepository = Mockito.mock(MetricRepository.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        MetricServiceImpl service = buildService(metricRepository, modelService, aliasGenerateHelper);

        MetricDO savedDo = new MetricDO();
        savedDo.setId(13L);
        savedDo.setModelId(7L);
        savedDo.setName("下载量");
        savedDo.setBizName("downloads");
        savedDo.setIsTag(1);
        when(metricRepository.getMetricById(13L)).thenReturn(savedDo);

        MetricDO subMetricDo = new MetricDO();
        subMetricDo.setId(88L);
        subMetricDo.setName("曝光量");
        subMetricDo.setBizName("impressions");
        subMetricDo.setDescription("总曝光次数");
        when(metricRepository.getMetricById(88L)).thenReturn(subMetricDo);

        when(aliasGenerateHelper.generateMetricDescription(
                any(AliasGenerateHelper.MetricDescContext.class)))
                .thenReturn("下载量业务口径。");

        // 1) 空定义参数（如新建第 1 步尚未配置公式）不得伪造 defineType/metricType，且编辑态关闭 isTag=0 不得被库值 1 覆写
        MetricReq emptyStep0Req = new MetricReq();
        emptyStep0Req.setId(13L);
        emptyStep0Req.setName("下载量");
        emptyStep0Req.setIsTag(0);
        emptyStep0Req.setMetricDefineType(MetricDefineType.MEASURE);
        MetricDefineByMeasureParams emptyParams = new MetricDefineByMeasureParams();
        emptyParams.setExpr("");
        emptyParams.setMeasures(List.of());
        emptyStep0Req.setMetricDefineByMeasureParams(emptyParams);

        service.mockMetricDescription(emptyStep0Req, User.getDefaultUser());
        ArgumentCaptor<AliasGenerateHelper.MetricDescContext> captor =
                ArgumentCaptor.forClass(AliasGenerateHelper.MetricDescContext.class);
        Mockito.verify(aliasGenerateHelper).generateMetricDescription(captor.capture());
        assertNull(captor.getValue().getDefineType());
        assertNull(captor.getValue().getMetricType());
        assertEquals(0, captor.getValue().getIsTag());

        // 2) 未传 modelId 时，派生指标引用的子指标仍能按 id 兜底反查口径
        MetricReq noModelDerivedReq = new MetricReq();
        noModelDerivedReq.setName("曝光下载比");
        noModelDerivedReq.setMetricDefineType(MetricDefineType.METRIC);
        MetricDefineByMetricParams mp = new MetricDefineByMetricParams();
        mp.setExpr("downloads / impressions");
        mp.setMetrics(List.of(new MetricParam(88L, "impressions")));
        noModelDerivedReq.setMetricDefineByMetricParams(mp);

        service.mockMetricDescription(noModelDerivedReq, User.getDefaultUser());
        Mockito.verify(aliasGenerateHelper, Mockito.times(2))
                .generateMetricDescription(captor.capture());
        assertEquals(1, captor.getValue().getReferencedMetrics().size());
        assertEquals("总曝光次数", captor.getValue().getReferencedMetrics().get(0).getDescription());
    }
    //
    // @Test
    // void createMetric() throws Exception {
    // MetricRepository metricRepository = Mockito.mock(MetricRepository.class);
    // ModelService modelService = Mockito.mock(ModelService.class);
    // MetricService metricService = mockMetricService(metricRepository, modelService);
    // MetricReq metricReq = buildMetricReq();
    // when(modelService.getModel(metricReq.getModelId())).thenReturn(mockModelResp());
    // when(modelService.getModelByDomainIds(any())).thenReturn(Lists.newArrayList());
    // MetricResp actualMetricResp = metricService.createMetric(metricReq, User.getDefaultUser());
    // MetricResp expectedMetricResp = buildExpectedMetricResp();
    // Assertions.assertEquals(expectedMetricResp, actualMetricResp);
    // }
    //
    // @Test
    // void updateMetric() throws Exception {
    // MetricRepository metricRepository = Mockito.mock(MetricRepository.class);
    // ModelService modelService = Mockito.mock(ModelService.class);
    // MetricService metricService = mockMetricService(metricRepository, modelService);
    // MetricReq metricReq = buildMetricUpdateReq();
    // when(modelService.getModel(metricReq.getModelId())).thenReturn(mockModelResp());
    // when(modelService.getModelByDomainIds(any())).thenReturn(Lists.newArrayList());
    // MetricDO metricDO = MetricConverter.convert2MetricDO(buildMetricReq());
    // when(metricRepository.getMetricById(metricDO.getId())).thenReturn(metricDO);
    // MetricResp actualMetricResp = metricService.updateMetric(metricReq, User.getDefaultUser());
    // MetricResp expectedMetricResp = buildExpectedMetricResp();
    // Assertions.assertEquals(expectedMetricResp, actualMetricResp);
    // }
    //
    // private MetricService mockMetricService(MetricRepository metricRepository,
    // ModelService modelService) {
    // AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
    // CollectService collectService = Mockito.mock(CollectService.class);
    // ApplicationEventPublisher eventPublisher = Mockito.mock(ApplicationEventPublisher.class);
    // DataSetService dataSetService = Mockito.mock(DataSetServiceImpl.class);
    // DimensionService dimensionService = Mockito.mock(DimensionService.class);
    // ChatLayerService chatLayerService = Mockito.mock(ChatLayerService.class);
    // return new MetricServiceImpl(metricRepository, modelService, aliasGenerateHelper,
    // collectService, dataSetService, eventPublisher, dimensionService, chatLayerService);
    // }
    //
    // private MetricReq buildMetricReq() {
    // MetricReq metricReq = new MetricReq();
    // metricReq.setId(1L);
    // metricReq.setName("hr部门的访问次数");
    // metricReq.setBizName("pv");
    // metricReq.setDescription("SuperSonic的访问情况");
    // metricReq.setAlias("pv");
    // metricReq.setMetricDefineType(MetricDefineType.MEASURE);
    // metricReq.setModelId(2L);
    // metricReq.setDataFormatType(DataFormatTypeEnum.PERCENT.getName());
    // DataFormat dataFormat = new DataFormat();
    // dataFormat.setDecimalPlaces(3);
    // dataFormat.setNeedMultiply100(false);
    // metricReq.setDataFormat(dataFormat);
    // MetricDefineByMeasureParams typeParams = new MetricDefineByMeasureParams();
    // typeParams.setMeasures(Lists.newArrayList(new MeasureParam("s2_pv", "department='hr'"),
    // new MeasureParam("s2_uv", "department='hr'")));
    // typeParams.setExpr("s2_pv/s2_uv");
    // metricReq.setMetricDefineByMeasureParams(typeParams);
    // metricReq.setClassifications(Lists.newArrayList("核心指标"));
    // metricReq.setRelateDimension(RelateDimension.builder().drillDownDimensions(
    // Lists.newArrayList(new DrillDownDimension(1L), new DrillDownDimension(1L, false)))
    // .build());
    // metricReq.setSensitiveLevel(SensitiveLevelEnum.LOW.getCode());
    // metricReq.setExt(new HashMap<>());
    // return metricReq;
    // }
    //
    // private MetricResp buildExpectedMetricResp() {
    // MetricResp metricResp = new MetricResp();
    // metricResp.setId(1L);
    // metricResp.setName("hr部门的访问次数");
    // metricResp.setBizName("pv");
    // metricResp.setDescription("SuperSonic的访问情况");
    // metricResp.setAlias("pv");
    // metricResp.setMetricDefineType(MetricDefineType.MEASURE);
    // metricResp.setModelId(2L);
    // metricResp.setDataFormatType(DataFormatTypeEnum.PERCENT.getName());
    // DataFormat dataFormat = new DataFormat();
    // dataFormat.setDecimalPlaces(3);
    // dataFormat.setNeedMultiply100(false);
    // metricResp.setDataFormat(dataFormat);
    // MetricDefineByMeasureParams typeParams = new MetricDefineByMeasureParams();
    // typeParams.setMeasures(Lists.newArrayList(new MeasureParam("s2_pv", "department='hr'"),
    // new MeasureParam("s2_uv", "department='hr'")));
    // typeParams.setExpr("s2_pv/s2_uv");
    // metricResp.setMetricDefineByMeasureParams(typeParams);
    // metricResp.setClassifications("核心指标");
    // metricResp.setRelateDimension(RelateDimension.builder().drillDownDimensions(
    // Lists.newArrayList(new DrillDownDimension(1L), new DrillDownDimension(1L, false)))
    // .build());
    // metricResp.setSensitiveLevel(SensitiveLevelEnum.LOW.getCode());
    // metricResp.setExt(new HashMap<>());
    // metricResp.setTypeEnum(TypeEnums.METRIC);
    // metricResp.setIsCollect(false);
    // metricResp.setType(MetricType.DERIVED.name());
    // metricResp.setStatus(StatusEnum.ONLINE.getCode());
    // return metricResp;
    // }
    //
    // private MetricReq buildMetricUpdateReq() {
    // MetricReq metricReq = new MetricReq();
    // metricReq.setId(1L);
    // metricReq.setName("hr部门的访问次数");
    // metricReq.setBizName("pv");
    // metricReq.setMetricDefineType(MetricDefineType.MEASURE);
    // MetricDefineByMeasureParams typeParams = new MetricDefineByMeasureParams();
    // typeParams.setMeasures(Lists.newArrayList(new MeasureParam("s2_pv", "department='hr'"),
    // new MeasureParam("s2_uv", "department='hr'")));
    // typeParams.setExpr("s2_pv/s2_uv");
    // metricReq.setMetricDefineByMeasureParams(typeParams);
    // return metricReq;
    // }
    //
    // private ModelResp mockModelResp() {
    // ModelResp modelResp = new ModelResp();
    // modelResp.setId(2L);
    // modelResp.setDomainId(1L);
    // return modelResp;
    // }
}
