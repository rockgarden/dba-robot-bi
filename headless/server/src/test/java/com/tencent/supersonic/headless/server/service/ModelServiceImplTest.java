package com.tencent.supersonic.headless.server.service;

import com.google.common.collect.Lists;
import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AggOperatorEnum;
import com.tencent.supersonic.common.pojo.enums.StatusEnum;
import com.tencent.supersonic.common.pojo.exception.CommonException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.util.JsonUtil;
import com.tencent.supersonic.headless.api.pojo.DBColumn;
import com.tencent.supersonic.headless.api.pojo.Dimension;
import com.tencent.supersonic.headless.api.pojo.DimensionTimeTypeParams;
import com.tencent.supersonic.headless.api.pojo.FieldParam;
import com.tencent.supersonic.headless.api.pojo.Identify;
import com.tencent.supersonic.headless.api.pojo.Measure;
import com.tencent.supersonic.headless.api.pojo.MetricDefineByFieldParams;
import com.tencent.supersonic.headless.api.pojo.MetricDefineByMeasureParams;
import com.tencent.supersonic.headless.api.pojo.ModelDetail;
import com.tencent.supersonic.headless.api.pojo.MetaFilter;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.enums.IdentifyType;
import com.tencent.supersonic.headless.api.pojo.enums.MetricDefineType;
import com.tencent.supersonic.headless.api.pojo.request.DimensionReq;
import com.tencent.supersonic.headless.api.pojo.request.MetricReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelDescReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelSmartFillReq;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.DimensionResp;
import com.tencent.supersonic.headless.api.pojo.response.MetricResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelSmartFillResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticQueryResp;
import com.tencent.supersonic.headless.server.persistence.dataobject.ModelDO;
import com.tencent.supersonic.headless.server.persistence.repository.DateInfoRepository;
import com.tencent.supersonic.headless.server.persistence.repository.ModelRepository;
import com.tencent.supersonic.headless.server.service.impl.ModelServiceImpl;
import com.tencent.supersonic.headless.server.utils.AliasGenerateHelper;
import com.tencent.supersonic.headless.server.utils.ModelConverter;
import com.tencent.supersonic.headless.server.utils.ManualCorrectionKeys;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.mockito.Mockito.when;

class ModelServiceImplTest {

    @Test
    void createModel() throws Exception {
        ModelRepository modelRepository = Mockito.mock(ModelRepository.class);
        ModelService modelService = mockModelService(modelRepository);
        ModelResp actualModelResp = modelService.createModel(mockModelReq(), User.getDefaultUser());
        ModelResp expectedModelResp = buildExpectedModelResp();
        Assertions.assertEquals(expectedModelResp, actualModelResp);
    }

    @Test
    void updateModel() throws Exception {
        ModelRepository modelRepository = Mockito.mock(ModelRepository.class);
        ModelService modelService = mockModelService(modelRepository);
        ModelReq modelReq = mockModelReq_update();
        ModelDO modelDO = ModelConverter.convert(mockModelReq(), User.getDefaultUser());
        when(modelRepository.getModelById(modelReq.getId())).thenReturn(modelDO);
        User user = User.getDefaultUser();
        user.setName("alice");
        ModelResp actualModelResp = modelService.updateModel(modelReq, user);
        ModelResp expectedModelResp = buildExpectedModelResp_update();
        Assertions.assertEquals(expectedModelResp, actualModelResp);
        Assertions.assertEquals("admin", actualModelResp.getCreatedBy());
        Assertions.assertEquals("alice", actualModelResp.getUpdatedBy());
    }

    @Test
    void updateModel_updateAdmin() throws Exception {
        ModelRepository modelRepository = Mockito.mock(ModelRepository.class);
        ModelService modelService = mockModelService(modelRepository);
        ModelReq modelReq = mockModelReq_updateAdmin();
        ModelDO modelDO = ModelConverter.convert(mockModelReq(), User.getDefaultUser());
        when(modelRepository.getModelById(modelReq.getId())).thenReturn(modelDO);
        ModelResp actualModelResp = modelService.updateModel(modelReq, User.getDefaultUser());
        ModelResp expectedModelResp = buildExpectedModelResp();
        Assertions.assertEquals(expectedModelResp, actualModelResp);
    }

    @Test
    void mockModelDescriptionUsesModelFieldsAndPassesMetadataToGenerator() {
        ModelRepository modelRepository = Mockito.mock(ModelRepository.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(modelRepository,
                Mockito.mock(DatabaseService.class), dimensionService, metricService,
                Mockito.mock(DomainService.class), Mockito.mock(UserService.class),
                Mockito.mock(DataSetService.class), Mockito.mock(DateInfoRepository.class),
                Mockito.mock(ModelRelaService.class),
                Mockito.mock(ApplicationEventPublisher.class));
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        ModelDescReq req = new ModelDescReq();
        req.setModelId(12L);
        req.setName("订单模型");
        req.setBizName("order_model");
        req.setDescription("订单业务数据");
        req.setPrompt("强调订单履约分析");
        DimensionResp dimension = new DimensionResp();
        dimension.setName("下单日期");
        dimension.setBizName("order_date");
        dimension.setDescription("订单创建日期");
        MetricResp metric = new MetricResp();
        metric.setName("订单金额");
        metric.setBizName("order_amount");
        metric.setDescription("订单商品金额合计");

        ModelDetail modelDetail = new ModelDetail();
        modelDetail.setTableQuery("dw_order_fact");
        modelDetail.setIdentifiers(List.of(new Identify("订单ID", "primary", "order_id")));
        modelDetail.setMeasures(List.of(new Measure("运费", "shipping_fee", "shipping_fee", "sum", "元", 0)));
        ModelDO modelDO = new ModelDO();
        modelDO.setId(12L);
        modelDO.setName("订单模型");
        modelDO.setBizName("order_model");
        modelDO.setModelDetail(JsonUtil.toString(modelDetail));

        Mockito.when(modelRepository.getModelById(12L)).thenReturn(modelDO);
        Mockito.when(dimensionService.getDimensions(Mockito.any(MetaFilter.class)))
                .thenReturn(List.of(dimension));
        Mockito.when(metricService.getMetrics(Mockito.any(MetaFilter.class)))
                .thenReturn(List.of(metric));
        Mockito.when(aliasGenerateHelper.generateModelDescription(req))
                .thenReturn("订单履约及金额分析");

        String result = modelService.mockModelDescription(req, User.getDefaultUser());

        Assertions.assertEquals("订单履约及金额分析", result);
        Assertions.assertEquals("dw_order_fact", req.getTableName());
        Assertions.assertEquals(1, req.getIdentifiers().size());
        Assertions.assertEquals(1, req.getMeasures().size());
        Assertions.assertEquals(List.of(dimension), req.getDimensions());
        Assertions.assertEquals(List.of(metric), req.getMetrics());
        MetaFilter expectedFilter = new MetaFilter();
        expectedFilter.setModelIds(Lists.newArrayList(12L));
        expectedFilter.setStatus(StatusEnum.ONLINE.getCode());
        Mockito.verify(dimensionService).getDimensions(expectedFilter);
        Mockito.verify(metricService).getMetrics(expectedFilter);
        Mockito.verify(aliasGenerateHelper).generateModelDescription(req);
    }

    @Test
    void mockModelDescriptionSupportsDraftModeAndValidatesInputs() {
        ModelRepository modelRepository = Mockito.mock(ModelRepository.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(modelRepository, null,
                dimensionService, metricService, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        Assertions.assertThrows(InvalidArgumentException.class,
                () -> modelService.mockModelDescription(null, User.getDefaultUser()));
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> modelService.mockModelDescription(new ModelDescReq(), User.getDefaultUser()));

        ModelDescReq noNameReq = new ModelDescReq();
        noNameReq.setModelId(12L);
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> modelService.mockModelDescription(noNameReq, User.getDefaultUser()));

        ModelDescReq emptyFieldsReq = new ModelDescReq();
        emptyFieldsReq.setModelId(12L);
        emptyFieldsReq.setName("空模型");
        Mockito.when(dimensionService.getDimensions(Mockito.any(MetaFilter.class))).thenReturn(List.of());
        Mockito.when(metricService.getMetrics(Mockito.any(MetaFilter.class))).thenReturn(List.of());
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> modelService.mockModelDescription(emptyFieldsReq, User.getDefaultUser()));

        // 新建模型草稿模式（modelId 为空但传入向导审阅后的草稿维度/指标）
        ModelDescReq draftReq = new ModelDescReq();
        draftReq.setName("新建歌手模型");
        draftReq.setTableName("dw_singer");
        DimensionResp draftDim = new DimensionResp();
        draftDim.setName("流派");
        draftDim.setBizName("genre");
        draftDim.setDescription("音乐流派分类");
        draftReq.setDimensions(List.of(draftDim));
        Mockito.when(aliasGenerateHelper.generateModelDescription(draftReq))
                .thenReturn("记录歌手档案及流派分类信息。");

        String draftResult = modelService.mockModelDescription(draftReq, User.getDefaultUser());
        Assertions.assertEquals("记录歌手档案及流派分类信息。", draftResult);
    }

    @Test
    void mockModelDescriptionThrowsCommonExceptionOnLlmFailureOrBlank() {
        ModelRepository modelRepository = Mockito.mock(ModelRepository.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(modelRepository, null,
                dimensionService, metricService, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        DimensionResp dim = new DimensionResp();
        dim.setName("下单日期");
        Mockito.when(dimensionService.getDimensions(Mockito.any(MetaFilter.class)))
                .thenReturn(List.of(dim));
        Mockito.when(metricService.getMetrics(Mockito.any(MetaFilter.class)))
                .thenReturn(List.of());

        ModelDescReq req = new ModelDescReq();
        req.setModelId(12L);
        req.setName("订单模型");

        Mockito.when(aliasGenerateHelper.generateModelDescription(req)).thenReturn("   ");
        Assertions.assertThrows(CommonException.class,
                () -> modelService.mockModelDescription(req, User.getDefaultUser()));

        Mockito.when(aliasGenerateHelper.generateModelDescription(req))
                .thenThrow(new RuntimeException("llm timeout"));
        CommonException ex = Assertions.assertThrows(CommonException.class,
                () -> modelService.mockModelDescription(req, User.getDefaultUser()));
        Assertions.assertTrue(ex.getMessage().contains("llm timeout"));
    }

    @Test
    void smartFillFieldsUsesDbCommentThenDataInferenceAndGeneratesDescAndAlias() throws Exception {
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(null, databaseService, dimensionService,
                metricService, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        DatabaseResp db = new DatabaseResp();
        db.setId(5L);
        db.setType("mysql");
        when(databaseService.getDatabase(5L, User.getDefaultUser())).thenReturn(db);
        when(databaseService.getColumns(5L, "", "demo", "t_singer")).thenReturn(List.of(
                new DBColumn("genre", "VARCHAR", "歌手流派（华语/欧美等）", null),
                new DBColumn("dl_cnt", "BIGINT", "", null)));

        SemanticQueryResp sampleResp = new SemanticQueryResp();
        sampleResp.setResultList(List.of(
                Map.of("genre", "华语", "dl_cnt", 120),
                Map.of("genre", "欧美", "dl_cnt", 340)));
        when(databaseService.executeSql("SELECT * FROM demo.t_singer LIMIT 5", db))
                .thenReturn(sampleResp);

        when(aliasGenerateHelper.inferFieldNames(Mockito.eq("歌手模型"), Mockito.eq("demo.t_singer"),
                Mockito.anyList())).thenReturn(Map.of("dl_cnt", "下载次数"));
        when(aliasGenerateHelper.generateDimensionDescription(
                Mockito.any(AliasGenerateHelper.DimensionDescContext.class)))
                .thenReturn("标识歌手所属音乐流派，用于分组筛选。");
        when(aliasGenerateHelper.generateMetricDescription(
                Mockito.any(AliasGenerateHelper.MetricDescContext.class)))
                .thenReturn("按 sum 聚合统计歌手作品累计下载次数。");
        when(aliasGenerateHelper.generateCleanAliases(Mockito.eq("dimension"), Mockito.eq("歌手流派"),
                Mockito.eq("genre"), Mockito.anyString(), Mockito.anyString(),
                Mockito.anyCollection()))
                .thenReturn("音乐流派,曲风");
        when(aliasGenerateHelper.generateCleanAliases(Mockito.eq("indicator"), Mockito.eq("下载次数"),
                Mockito.eq("dl_cnt"), Mockito.anyString(), Mockito.anyString(),
                Mockito.anyCollection()))
                .thenReturn("下载量,总下载");

        ModelSmartFillReq req = ModelSmartFillReq.builder()
                .databaseId(5L)
                .name("歌手模型")
                .bizName("singer_model")
                .queryType("table_query")
                .tableQuery("demo.t_singer")
                .fields(List.of(
                        ModelSmartFillReq.FieldItem.builder()
                                .bizName("genre")
                                .dataType("VARCHAR")
                                .type("categorical")
                                .isCreateDimension(1)
                                .build(),
                        ModelSmartFillReq.FieldItem.builder()
                                .bizName("dl_cnt")
                                .dataType("BIGINT")
                                .type("measures")
                                .agg("sum")
                                .isCreateMetric(1)
                                .build()))
                .build();

        ModelSmartFillResp resp = modelService.smartFillFields(req, User.getDefaultUser());
        Assertions.assertEquals(2, resp.getSampledRowCount());
        Assertions.assertNull(resp.getSamplingWarning());
        Assertions.assertEquals(2, resp.getFields().size());

        var genreField = resp.getFields().get(0);
        Assertions.assertEquals("歌手流派", genreField.getName());
        Assertions.assertEquals("DB_COMMENT", genreField.getNameSource());
        Assertions.assertEquals("标识歌手所属音乐流派，用于分组筛选。", genreField.getDescription());
        Assertions.assertTrue(genreField.isDescriptionGenerated());
        Assertions.assertEquals("音乐流派,曲风", genreField.getAlias());
        Assertions.assertTrue(genreField.isAliasGenerated());

        var dlField = resp.getFields().get(1);
        Assertions.assertEquals("下载次数", dlField.getName());
        Assertions.assertEquals("DATA_INFERRED", dlField.getNameSource());
        Assertions.assertEquals("按 sum 聚合统计歌手作品累计下载次数。", dlField.getDescription());
        Assertions.assertEquals("下载量,总下载", dlField.getAlias());
    }

    @Test
    void smartFillFieldsRespectsManualLocksAndDegradesOnSamplingError() {
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(null, databaseService, dimensionService,
                metricService, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        when(databaseService.getDatabase(5L, User.getDefaultUser()))
                .thenThrow(new RuntimeException("no db permission"));

        DimensionResp savedDim = new DimensionResp();
        savedDim.setBizName("order_date");
        savedDim.setDescription("人工锁定描述");
        savedDim.setAlias("人工锁定别名");
        savedDim.setExt(Map.of(
                ManualCorrectionKeys.DESCRIPTION, true,
                ManualCorrectionKeys.ALIAS, true));
        when(dimensionService.getDimensions(Mockito.any(MetaFilter.class)))
                .thenReturn(List.of(savedDim));
        when(metricService.getMetrics(Mockito.any(MetaFilter.class))).thenReturn(List.of());

        ModelSmartFillReq req = ModelSmartFillReq.builder()
                .modelId(12L)
                .databaseId(5L)
                .name("订单模型")
                .tableQuery("dw_order")
                .fields(List.of(ModelSmartFillReq.FieldItem.builder()
                        .bizName("order_date")
                        .name("下单日期")
                        .type("partition_time")
                        .isCreateDimension(1)
                        .build()))
                .build();

        ModelSmartFillResp resp = modelService.smartFillFields(req, User.getDefaultUser());
        Assertions.assertEquals(0, resp.getSampledRowCount());
        Assertions.assertNotNull(resp.getSamplingWarning());
        var field = resp.getFields().get(0);
        Assertions.assertTrue(field.isDescriptionLocked());
        Assertions.assertTrue(field.isAliasLocked());
        Assertions.assertEquals("人工锁定描述", field.getDescription());
        Assertions.assertEquals("人工锁定别名", field.getAlias());
        Mockito.verify(aliasGenerateHelper, Mockito.never())
                .generateDimensionDescription(Mockito.any(AliasGenerateHelper.DimensionDescContext.class));
        Mockito.verify(aliasGenerateHelper, Mockito.never())
                .generateCleanAliases(Mockito.any(), Mockito.any(), Mockito.any(), Mockito.any(),
                        Mockito.any(), Mockito.anyCollection());
    }

    @Test
    void smartFillFieldsFallsBackToUnqualifiedTableWhenQualifiedSampleSqlFails() {
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(null, databaseService, null,
                null, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        DatabaseResp dbResp = new DatabaseResp();
        dbResp.setId(1L);
        dbResp.setType("h2");
        when(databaseService.getDatabase(1L, User.getDefaultUser())).thenReturn(dbResp);

        when(databaseService.executeSql(Mockito.eq("SELECT * FROM semantic.singer LIMIT 5"),
                Mockito.eq(dbResp)))
                .thenThrow(new RuntimeException(
                        "StatementCallback; bad SQL grammar [SELECT * FROM semantic.singer LIMIT 5]",
                        new RuntimeException("Schema \"semantic\" not found")));

        SemanticQueryResp fallbackResp = new SemanticQueryResp();
        fallbackResp.setResultList(List.of(Map.of("singer_name", "周杰伦")));
        when(databaseService.executeSql(Mockito.eq("SELECT * FROM singer LIMIT 5"),
                Mockito.eq(dbResp)))
                .thenReturn(fallbackResp);

        when(aliasGenerateHelper.inferFieldNames(Mockito.anyString(), Mockito.anyString(),
                Mockito.anyList()))
                .thenReturn(Map.of("singer_name", "歌手名称"));
        when(aliasGenerateHelper.generateDimensionDescription(
                Mockito.any(AliasGenerateHelper.DimensionDescContext.class)))
                .thenReturn("记录歌手名称，用于按歌手维度分组统计。");

        ModelSmartFillReq req = ModelSmartFillReq.builder()
                .databaseId(1L)
                .name("歌手")
                .queryType("table_query")
                .tableQuery("semantic.singer")
                .fillNames(true)
                .fillDescriptions(true)
                .fillAliases(false)
                .fields(List.of(ModelSmartFillReq.FieldItem.builder()
                        .bizName("singer_name")
                        .type("categorical")
                        .isCreateDimension(1)
                        .build()))
                .build();

        ModelSmartFillResp resp = modelService.smartFillFields(req, User.getDefaultUser());
        Assertions.assertEquals(1, resp.getSampledRowCount());
        Assertions.assertNull(resp.getSamplingWarning());
        Assertions.assertEquals("歌手名称", resp.getFields().get(0).getName());
        Mockito.verify(databaseService)
                .executeSql("SELECT * FROM semantic.singer LIMIT 5", dbResp);
        Mockito.verify(databaseService)
                .executeSql("SELECT * FROM singer LIMIT 5", dbResp);
    }

    @Test
    void smartFillFieldsDoesNotFallbackToUnqualifiedTableForMysql() {
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(null, databaseService, null,
                null, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        DatabaseResp dbResp = new DatabaseResp();
        dbResp.setId(2L);
        dbResp.setType("mysql");
        when(databaseService.getDatabase(2L, User.getDefaultUser())).thenReturn(dbResp);

        when(databaseService.executeSql(Mockito.eq("SELECT * FROM finance_db.orders LIMIT 5"),
                Mockito.eq(dbResp)))
                .thenThrow(new RuntimeException("SELECT command denied for table 'orders'"));
        when(aliasGenerateHelper.inferFieldNames(Mockito.anyString(), Mockito.anyString(),
                Mockito.anyList()))
                .thenReturn(Map.of("order_id", "订单ID"));

        ModelSmartFillReq req = ModelSmartFillReq.builder()
                .databaseId(2L)
                .name("订单")
                .queryType("table_query")
                .tableQuery("finance_db.orders")
                .fillNames(true)
                .fillDescriptions(false)
                .fillAliases(false)
                .fields(List.of(ModelSmartFillReq.FieldItem.builder()
                        .bizName("order_id")
                        .type("primary")
                        .build()))
                .build();

        ModelSmartFillResp resp = modelService.smartFillFields(req, User.getDefaultUser());
        Assertions.assertEquals(0, resp.getSampledRowCount());
        Assertions.assertNotNull(resp.getSamplingWarning());
        Mockito.verify(databaseService)
                .executeSql("SELECT * FROM finance_db.orders LIMIT 5", dbResp);
        Mockito.verify(databaseService, Mockito.never())
                .executeSql("SELECT * FROM orders LIMIT 5", dbResp);
    }

    @Test
    void smartFillFieldsResolvesCrossFieldAliasConflicts() {
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(null, databaseService, null,
                null, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        // 模拟:
        // 1) singer_name 和 song_name 都碰撞生成了 "歌名" (平手歧义 -> 双方均剔除)
        // 2) singer_name 生成了与 genre 中文名冲突的 "音乐风格" -> 剔除
        // 3) song_name 生成了与既有未改写字段 genre 受保护别名冲突的 "曲风" -> 剔除
        // 4) singer_name ("歌手名称") 和 play_cnt ("播放次数") 都生成了 "歌手" -> "歌手名称" 直接包含 "歌手" 胜出
        when(aliasGenerateHelper.generateCleanAliases(Mockito.eq("dimension"), Mockito.eq("歌手名称"),
                Mockito.eq("singer_name"), Mockito.anyString(), Mockito.any(),
                Mockito.anyCollection()))
                .thenReturn("演唱者,歌名,音乐风格,艺人,歌手");
        when(aliasGenerateHelper.generateCleanAliases(Mockito.eq("dimension"), Mockito.eq("歌曲名称"),
                Mockito.eq("song_name"), Mockito.anyString(), Mockito.any(),
                Mockito.anyCollection()))
                .thenReturn("曲目,歌名,曲风,作品名称");
        when(aliasGenerateHelper.generateCleanAliases(Mockito.eq("indicator"), Mockito.eq("播放次数"),
                Mockito.eq("play_cnt"), Mockito.anyString(), Mockito.any(),
                Mockito.anyCollection()))
                .thenReturn("播放量,歌手,总播放数");

        ModelSmartFillReq req = ModelSmartFillReq.builder()
                .name("歌手")
                .fillNames(false)
                .fillDescriptions(false)
                .fillAliases(true)
                .fields(List.of(
                        ModelSmartFillReq.FieldItem.builder()
                                .bizName("singer_name")
                                .name("歌手名称")
                                .type("categorical")
                                .isCreateDimension(1)
                                .build(),
                        ModelSmartFillReq.FieldItem.builder()
                                .bizName("song_name")
                                .name("歌曲名称")
                                .type("categorical")
                                .isCreateDimension(1)
                                .build(),
                        ModelSmartFillReq.FieldItem.builder()
                                .bizName("genre")
                                .name("音乐风格")
                                .alias("曲风,流派")
                                .type("categorical")
                                .isCreateDimension(1)
                                .build(),
                        ModelSmartFillReq.FieldItem.builder()
                                .bizName("play_cnt")
                                .name("播放次数")
                                .type("measures")
                                .agg("sum")
                                .isCreateMetric(1)
                                .build()))
                .build();

        ModelSmartFillResp resp = modelService.smartFillFields(req, User.getDefaultUser());
        Map<String, String> aliasByBiz = new java.util.HashMap<>();
        resp.getFields().forEach(f -> aliasByBiz.put(f.getBizName(), f.getAlias()));

        Assertions.assertEquals("演唱者,艺人,歌手", aliasByBiz.get("singer_name"));
        Assertions.assertEquals("曲目,作品名称", aliasByBiz.get("song_name"));
        Assertions.assertEquals("曲风,流派", aliasByBiz.get("genre"));
        Assertions.assertEquals("播放量,总播放数", aliasByBiz.get("play_cnt"));
    }

    @Test
    void smartFillFieldsOverridesConflictingDefaultTimeFormatFromSampleValues() {
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(null, databaseService, null,
                null, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        DatabaseResp dbResp = new DatabaseResp();
        dbResp.setId(1L);
        dbResp.setType("h2");
        when(databaseService.getDatabase(1L, User.getDefaultUser())).thenReturn(dbResp);

        SemanticQueryResp sampleResp = new SemanticQueryResp();
        sampleResp.setResultList(List.of(
                Map.of("company_established_time", "1975"),
                Map.of("company_established_time", "2003"),
                Map.of("company_established_time", "1998")));
        when(databaseService.executeSql("SELECT * FROM PUBLIC.company LIMIT 5", dbResp))
                .thenReturn(sampleResp);

        var ctxCaptor = org.mockito.ArgumentCaptor
                .forClass(AliasGenerateHelper.DimensionDescContext.class);
        when(aliasGenerateHelper.generateDimensionDescription(ctxCaptor.capture()))
                .thenReturn("记录企业成立年份（4位年份，如1975、2003）。");

        ModelSmartFillReq req = ModelSmartFillReq.builder()
                .databaseId(1L)
                .name("公司维度")
                .queryType("table_query")
                .tableQuery("PUBLIC.company")
                .fillNames(false)
                .fillDescriptions(true)
                .fillAliases(false)
                .fields(List.of(ModelSmartFillReq.FieldItem.builder()
                        .bizName("company_established_time")
                        .name("成立时间")
                        .type("time")
                        .dateFormat("yyyy-MM-dd")
                        .timeGranularity("day")
                        .isCreateDimension(1)
                        .build()))
                .build();

        modelService.smartFillFields(req, User.getDefaultUser());
        AliasGenerateHelper.DimensionDescContext captured = ctxCaptor.getValue();
        Assertions.assertEquals("yyyy", captured.getTimeFormat());
        Assertions.assertNotNull(captured.getTypeParams());
        Assertions.assertEquals("year", captured.getTypeParams().getTimeGranularity());
    }

    @Test
    void updateModelSyncsChangedUnlockedMetadataToExistingDimsAndMetrics() throws Exception {
        ModelRepository modelRepository = Mockito.mock(ModelRepository.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        ModelServiceImpl modelService = new ModelServiceImpl(modelRepository,
                Mockito.mock(DatabaseService.class), dimensionService, metricService,
                Mockito.mock(DomainService.class), Mockito.mock(UserService.class),
                Mockito.mock(DataSetService.class), Mockito.mock(DateInfoRepository.class),
                Mockito.mock(ModelRelaService.class),
                Mockito.mock(ApplicationEventPublisher.class));

        // 原模型：维度 page 与度量 pv 均无描述/别名，维度 imp_date 已有描述且未改动
        ModelReq oldReq = mockModelReq();
        ModelDO oldModelDO = ModelConverter.convert(oldReq, User.getDefaultUser());
        when(modelRepository.getModelById(1L)).thenReturn(oldModelDO);

        // 已有库中维度/指标：page 未锁定；pv 的 description 被人工锁定但 alias 未锁定
        DimensionResp savedPage = new DimensionResp();
        savedPage.setId(101L);
        savedPage.setModelId(1L);
        savedPage.setBizName("page");
        savedPage.setName("页面");
        savedPage.setType(DimensionType.categorical);
        savedPage.setDescription("页面");

        MetricResp savedPv = new MetricResp();
        savedPv.setId(201L);
        savedPv.setModelId(1L);
        savedPv.setBizName("s2_pv_uv_statis_pv");
        savedPv.setName("访问次数");
        MetricDefineByMeasureParams pvParams = new MetricDefineByMeasureParams();
        pvParams.setExpr("pv");
        savedPv.setMetricDefineByMeasureParams(pvParams);
        savedPv.setDescription("人工锁定旧口径");
        savedPv.setExt(Map.of(ManualCorrectionKeys.DESCRIPTION, true));

        when(dimensionService.getDimensions(Mockito.any(MetaFilter.class)))
                .thenReturn(List.of(savedPage));
        when(metricService.getMetrics(Mockito.any(MetaFilter.class)))
                .thenReturn(List.of(savedPv));

        // 编辑后请求：向导为 page 补了描述和别名，为 pv 补了描述和别名
        ModelReq updatedReq = mockModelReq();
        updatedReq.getModelDetail().getDimensions().get(1).setDescription("访问页面路径，用于页面维分组");
        updatedReq.getModelDetail().getDimensions().get(1).setAlias("页面名称,访问页");
        updatedReq.getModelDetail().getMeasures().get(0).setDescription("AI生成PV口径");
        updatedReq.getModelDetail().getMeasures().get(0).setAlias("浏览量,点击数");

        modelService.updateModel(updatedReq, User.getDefaultUser());

        // page 未锁定：描述与别名均同步更新到 s2_dimension
        var dimCaptor = org.mockito.ArgumentCaptor.forClass(DimensionReq.class);
        Mockito.verify(dimensionService).updateDimension(dimCaptor.capture(), Mockito.any());
        Assertions.assertEquals(101L, dimCaptor.getValue().getId());
        Assertions.assertEquals("访问页面路径，用于页面维分组", dimCaptor.getValue().getDescription());
        Assertions.assertEquals("页面名称,访问页", dimCaptor.getValue().getAlias());

        // pv（前缀 bizName 按 expr 匹配）：description 已锁定保留原值，未锁定的 alias 同步更新
        var metricCaptor = org.mockito.ArgumentCaptor.forClass(MetricReq.class);
        Mockito.verify(metricService).updateMetric(metricCaptor.capture(), Mockito.any());
        Assertions.assertEquals(201L, metricCaptor.getValue().getId());
        Assertions.assertEquals("人工锁定旧口径", metricCaptor.getValue().getDescription());
        Assertions.assertEquals("浏览量,点击数", metricCaptor.getValue().getAlias());
    }

    @Test
    void smartFillFieldsMatchesPrefixedMetricByExprAndSkipsJoinSqlComments() throws Exception {
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ModelServiceImpl modelService = new ModelServiceImpl(null, databaseService, dimensionService,
                metricService, null, null, null, null, null, null);
        ReflectionTestUtils.setField(modelService, "aliasGenerateHelper", aliasGenerateHelper);

        MetricResp savedPrefixed = new MetricResp();
        savedPrefixed.setBizName("order_model_pv");
        MetricDefineByMeasureParams mp = new MetricDefineByMeasureParams();
        mp.setExpr("pv");
        savedPrefixed.setMetricDefineByMeasureParams(mp);
        savedPrefixed.setDescription("已锁定前缀指标口径");
        savedPrefixed.setExt(Map.of(ManualCorrectionKeys.DESCRIPTION, true));
        when(dimensionService.getDimensions(Mockito.any(MetaFilter.class))).thenReturn(List.of());
        when(metricService.getMetrics(Mockito.any(MetaFilter.class))).thenReturn(List.of(savedPrefixed));

        ModelSmartFillReq req = ModelSmartFillReq.builder()
                .modelId(9L)
                .databaseId(5L)
                .name("多表模型")
                .queryType("sql_query")
                .sqlQuery("SELECT a.pv FROM db.t1 a JOIN db.t2 b ON a.id = b.id")
                .includeSampleData(false)
                .fillAliases(false)
                .fields(List.of(ModelSmartFillReq.FieldItem.builder()
                        .bizName("pv")
                        .name("访问量")
                        .type("measures")
                        .agg("sum")
                        .isCreateMetric(1)
                        .build()))
                .build();

        ModelSmartFillResp resp = modelService.smartFillFields(req, User.getDefaultUser());
        // JOIN SQL 不应误拉单表注释
        Mockito.verify(databaseService, Mockito.never())
                .getColumns(Mockito.anyLong(), Mockito.any(), Mockito.any(), Mockito.any());
        // 按 expr 匹配到已锁定的前缀指标，跳过生成
        Assertions.assertTrue(resp.getFields().get(0).isDescriptionLocked());
        Assertions.assertEquals("已锁定前缀指标口径", resp.getFields().get(0).getDescription());
        Mockito.verify(aliasGenerateHelper, Mockito.never())
                .generateMetricDescription(Mockito.any(AliasGenerateHelper.MetricDescContext.class));
    }

    @Test
    void updateModelByDimAndMetricPreservesMeasuresWhenAddingFieldMetric() {
        ModelRepository modelRepository = Mockito.mock(ModelRepository.class);
        ModelService modelService = mockModelService(modelRepository);

        ModelDetail existingDetail = new ModelDetail();
        existingDetail.setMeasures(Lists.newArrayList(
                new Measure("播放量", "js_play_cnt", "sum", 1),
                new Measure("下载量", "down_cnt", "sum", 1)));
        ModelDO modelDO = new ModelDO();
        modelDO.setId(7L);
        modelDO.setModelDetail(JsonUtil.toString(existingDetail));
        when(modelRepository.getModelById(7L)).thenReturn(modelDO);

        MetricReq fieldMetric = new MetricReq();
        fieldMetric.setModelId(7L);
        fieldMetric.setName("歌手数");
        fieldMetric.setBizName("singer_count");
        fieldMetric.setMetricDefineType(MetricDefineType.FIELD);
        MetricDefineByFieldParams fieldParams = new MetricDefineByFieldParams();
        fieldParams.setExpr("count(distinct singer_name)");
        fieldParams.setFields(Lists.newArrayList(new FieldParam("singer_name")));
        fieldMetric.setMetricDefineByFieldParams(fieldParams);

        modelService.updateModelByDimAndMetric(7L, null, Lists.newArrayList(fieldMetric),
                User.getDefaultUser());

        ModelDetail saved = JsonUtil.toObject(modelDO.getModelDetail(), ModelDetail.class);
        Assertions.assertEquals(2, saved.getMeasures().size());
        Assertions.assertEquals("js_play_cnt", saved.getMeasures().get(0).getBizName());
        Assertions.assertEquals("sum", saved.getMeasures().get(0).getAgg());

        // MEASURE-type metric updates should still update existing measures properly
        MetricReq measureMetric = new MetricReq();
        measureMetric.setModelId(7L);
        measureMetric.setName("播放量");
        measureMetric.setBizName("js_play_cnt");
        measureMetric.setMetricDefineType(MetricDefineType.MEASURE);
        MetricDefineByMeasureParams measureParams = new MetricDefineByMeasureParams();
        measureParams.setExpr("js_play_cnt");
        measureParams.setMeasures(Lists.newArrayList(new Measure("总播放量", "js_play_cnt", "SUM", 1)));
        measureMetric.setMetricDefineByMeasureParams(measureParams);

        modelService.updateModelByDimAndMetric(7L, null, Lists.newArrayList(measureMetric),
                User.getDefaultUser());

        ModelDetail updated = JsonUtil.toObject(modelDO.getModelDetail(), ModelDetail.class);
        Assertions.assertEquals(2, updated.getMeasures().size());
        Assertions.assertEquals("SUM", updated.getMeasures().get(0).getAgg());
        Assertions.assertEquals("总播放量", updated.getMeasures().get(0).getName());
    }

    private ModelService mockModelService(ModelRepository modelRepository) {
        MetricService metricService = Mockito.mock(MetricService.class);
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        DomainService domainService = Mockito.mock(DomainService.class);
        UserService userService = Mockito.mock(UserService.class);
        DateInfoRepository dateInfoRepository = Mockito.mock(DateInfoRepository.class);
        DataSetService viewService = Mockito.mock(DataSetService.class);
        ModelRelaService modelRelaService = Mockito.mock(ModelRelaService.class);
        ApplicationEventPublisher eventPublisher = Mockito.mock(ApplicationEventPublisher.class);
        return new ModelServiceImpl(modelRepository, databaseService, dimensionService,
                metricService, domainService, userService, viewService, dateInfoRepository,
                modelRelaService, eventPublisher);
    }

    private ModelReq mockModelReq() {
        ModelReq modelReq = new ModelReq();
        modelReq.setId(1L);
        modelReq.setName("PVUV统计");
        modelReq.setBizName("s2_pv_uv_statis");
        modelReq.setDescription("PVUV统计");
        modelReq.setDatabaseId(1L);
        modelReq.setAlias("访问次数统计,PVUV统计");
        modelReq.setAdmins(Lists.newArrayList("admin", "tom"));
        modelReq.setViewers(Lists.newArrayList("alice", "lucy"));
        ModelDetail modelDetail = new ModelDetail();
        List<Identify> identifiers = new ArrayList<>();
        identifiers.add(new Identify("用户名", IdentifyType.primary.name(), "user_name"));
        modelDetail.setIdentifiers(identifiers);
        List<Dimension> dimensions = new ArrayList<>();
        Dimension dimension1 = new Dimension("", "imp_date", DimensionType.partition_time, 0);
        dimension1.setTypeParams(new DimensionTimeTypeParams());
        dimensions.add(dimension1);
        Dimension dimension2 = new Dimension("", "page", DimensionType.categorical, 0);
        dimension2.setExpr("page");
        dimensions.add(dimension2);
        modelDetail.setDimensions(dimensions);
        List<Measure> measures = new ArrayList<>();
        Measure measure1 = new Measure("访问次数", "pv", AggOperatorEnum.SUM.name(), 1);
        measures.add(measure1);
        Measure measure2 = new Measure("访问人数", "uv", AggOperatorEnum.COUNT_DISTINCT.name(), 1);
        measures.add(measure2);
        modelDetail.setMeasures(measures);
        modelDetail.setSqlQuery(
                "SELECT imp_date, user_name, page, 1 as pv, user_name as uv FROM s2_pv_uv_statis");
        modelDetail.setQueryType("sql_query");
        modelReq.setDomainId(1L);
        modelReq.setFilterSql("where user_name = 'alice'");
        modelReq.setModelDetail(modelDetail);
        return modelReq;
    }

    private ModelReq mockModelReq_update() {
        ModelReq modelReq = new ModelReq();
        modelReq.setId(1L);
        modelReq.setName("PVUV统计_a");
        modelReq.setBizName("s2_pv_uv_statis_a");
        modelReq.setDescription("PVUV统计_a");
        modelReq.setDatabaseId(2L);
        modelReq.setDomainId(1L);
        modelReq.setAlias("访问次数统计,PVUV统计");
        modelReq.setAdmins(Lists.newArrayList("admin"));
        modelReq.setViewers(Lists.newArrayList("alice"));
        ModelDetail modelDetail = new ModelDetail();
        List<Identify> identifiers = new ArrayList<>();
        identifiers.add(new Identify("用户名_a", IdentifyType.primary.name(), "user_name_a"));
        modelDetail.setIdentifiers(identifiers);

        List<Dimension> dimensions = new ArrayList<>();
        Dimension dimension1 = new Dimension("", "imp_date_a", DimensionType.partition_time, 0);
        dimension1.setTypeParams(new DimensionTimeTypeParams());
        dimensions.add(dimension1);
        Dimension dimension2 = new Dimension("", "page_a", DimensionType.categorical, 0);
        dimension2.setExpr("page_a");
        dimensions.add(dimension2);
        modelDetail.setDimensions(dimensions);

        List<Measure> measures = new ArrayList<>();
        Measure measure1 = new Measure("访问次数_a", "pv_a", AggOperatorEnum.SUM.name(), 1);
        measures.add(measure1);

        Measure measure2 = new Measure("访问人数_a", "uv_a", AggOperatorEnum.COUNT_DISTINCT.name(), 1);
        measures.add(measure2);

        modelDetail.setMeasures(measures);
        modelDetail.setSqlQuery("SELECT imp_date_a, user_name_a, page_a, 1 as pv_a,"
                + " user_name as uv_a FROM s2_pv_uv_statis");
        modelDetail.setQueryType("sql_query");
        modelReq.setDomainId(1L);
        modelReq.setFilterSql("where user_name = 'tom'");
        modelReq.setModelDetail(modelDetail);
        return modelReq;
    }

    private ModelReq mockModelReq_updateAdmin() {
        ModelReq modelReq = new ModelReq();
        modelReq.setId(1L);
        modelReq.setName("PVUV统计");
        modelReq.setBizName("s2_pv_uv_statis");
        ModelDetail modelDetail = new ModelDetail();
        List<Identify> identifiers = new ArrayList<>();
        identifiers.add(new Identify("用户名", IdentifyType.primary.name(), "user_name"));
        modelDetail.setIdentifiers(identifiers);
        List<Dimension> dimensions = new ArrayList<>();
        Dimension dimension1 = new Dimension("", "imp_date", DimensionType.partition_time, 0);
        dimension1.setTypeParams(new DimensionTimeTypeParams());
        dimensions.add(dimension1);
        Dimension dimension2 = new Dimension("", "page", DimensionType.categorical, 0);
        dimension2.setExpr("page");
        dimensions.add(dimension2);
        modelDetail.setDimensions(dimensions);
        List<Measure> measures = new ArrayList<>();
        Measure measure1 = new Measure("访问次数", "pv", AggOperatorEnum.SUM.name(), 1);
        measures.add(measure1);
        Measure measure2 = new Measure("访问人数", "uv", AggOperatorEnum.COUNT_DISTINCT.name(), 1);
        measures.add(measure2);
        modelDetail.setMeasures(measures);
        modelDetail.setSqlQuery("SELECT imp_date, user_name, page, 1 as pv, "
                + "user_name as uv FROM s2_pv_uv_statis");
        modelDetail.setQueryType("sql_query");
        modelReq.setModelDetail(modelDetail);
        return modelReq;
    }

    private ModelResp buildExpectedModelResp() {
        ModelResp modelResp = new ModelResp();
        modelResp.setName("PVUV统计");
        modelResp.setBizName("s2_pv_uv_statis");
        modelResp.setDescription("PVUV统计");
        modelResp.setDatabaseId(1L);
        modelResp.setDomainId(1L);
        modelResp.setAlias("访问次数统计,PVUV统计");
        modelResp.setAdmins(Lists.newArrayList("admin", "tom"));
        modelResp.setViewers(Lists.newArrayList("alice", "lucy"));
        modelResp.setStatus(StatusEnum.ONLINE.getCode());
        modelResp.createdBy("admin");
        ModelDetail modelDetail = new ModelDetail();
        List<Identify> identifiers = new ArrayList<>();
        identifiers.add(new Identify("用户名", IdentifyType.primary.name(), "user_name"));
        modelDetail.setIdentifiers(identifiers);

        List<Dimension> dimensions = new ArrayList<>();
        Dimension dimension1 = new Dimension("", "imp_date", DimensionType.partition_time, 0);
        dimension1.setTypeParams(new DimensionTimeTypeParams());
        dimensions.add(dimension1);
        Dimension dimension2 = new Dimension("", "page", DimensionType.categorical, 0);
        dimension2.setExpr("page");
        dimensions.add(dimension2);
        modelDetail.setDimensions(dimensions);

        List<Measure> measures = new ArrayList<>();
        Measure measure1 = new Measure("访问次数", "s2_pv_uv_statis_pv", AggOperatorEnum.SUM.name(), 1);
        measure1.setExpr("pv");
        measures.add(measure1);

        Measure measure2 =
                new Measure("访问人数", "s2_pv_uv_statis_uv", AggOperatorEnum.COUNT_DISTINCT.name(), 1);
        measure2.setExpr("uv");
        measures.add(measure2);

        modelDetail.setMeasures(measures);
        modelDetail.setSqlQuery(
                "SELECT imp_date, user_name, page, 1 as pv, user_name as uv FROM s2_pv_uv_statis");
        modelDetail.setQueryType("sql_query");
        modelResp.setModelDetail(modelDetail);
        modelResp.setId(1L);
        modelResp.setFilterSql("where user_name = 'alice'");
        return modelResp;
    }

    private ModelResp buildExpectedModelResp_update() {
        ModelResp modelResp = new ModelResp();
        modelResp.setName("PVUV统计_a");
        modelResp.setBizName("s2_pv_uv_statis_a");
        modelResp.setDescription("PVUV统计_a");
        modelResp.setDatabaseId(2L);
        modelResp.setDomainId(1L);
        modelResp.setStatus(StatusEnum.ONLINE.getCode());
        modelResp.setAlias("访问次数统计,PVUV统计");
        modelResp.setAdmins(Lists.newArrayList("admin"));
        modelResp.setViewers(Lists.newArrayList("alice"));
        ModelDetail modelDetail = new ModelDetail();
        List<Identify> identifiers = new ArrayList<>();
        identifiers.add(new Identify("用户名_a", IdentifyType.primary.name(), "user_name_a"));
        modelDetail.setIdentifiers(identifiers);

        List<Dimension> dimensions = new ArrayList<>();
        Dimension dimension1 = new Dimension("", "imp_date_a", DimensionType.partition_time, 0);
        dimension1.setTypeParams(new DimensionTimeTypeParams());
        dimensions.add(dimension1);
        Dimension dimension2 = new Dimension("", "page_a", DimensionType.categorical, 0);
        dimension2.setExpr("page_a");
        dimensions.add(dimension2);
        modelDetail.setDimensions(dimensions);

        List<Measure> measures = new ArrayList<>();
        Measure measure1 =
                new Measure("访问次数_a", "s2_pv_uv_statis_a_pv_a", AggOperatorEnum.SUM.name(), 1);
        measure1.setExpr("pv_a");
        measures.add(measure1);

        Measure measure2 = new Measure("访问人数_a", "s2_pv_uv_statis_a_uv_a",
                AggOperatorEnum.COUNT_DISTINCT.name(), 1);
        measure2.setExpr("uv_a");
        measures.add(measure2);

        modelDetail.setMeasures(measures);
        modelDetail.setSqlQuery("SELECT imp_date_a, user_name_a, page_a, 1 as pv_a, "
                + "user_name as uv_a FROM s2_pv_uv_statis");
        modelDetail.setQueryType("sql_query");
        modelResp.setModelDetail(modelDetail);
        modelResp.setId(1L);
        modelResp.setFilterSql("where user_name = 'tom'");
        return modelResp;
    }
}
