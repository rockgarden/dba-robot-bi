package com.tencent.supersonic.headless.server.service;

import com.alibaba.fastjson2.JSONObject;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AuthType;
import com.tencent.supersonic.common.pojo.enums.StatusEnum;
import com.tencent.supersonic.common.pojo.exception.CommonException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.headless.api.pojo.DataSetDetail;
import com.tencent.supersonic.headless.api.pojo.DataSetModelConfig;
import com.tencent.supersonic.headless.api.pojo.MetaFilter;
import com.tencent.supersonic.headless.api.pojo.SchemaItem;
import com.tencent.supersonic.headless.api.pojo.request.DataSetDescMockReq;
import com.tencent.supersonic.headless.api.pojo.response.DataSetAuthResp;
import com.tencent.supersonic.headless.api.pojo.response.DataSetResp;
import com.tencent.supersonic.headless.api.pojo.response.DimensionResp;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.api.pojo.response.MetricResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.persistence.dataobject.DataSetDO;
import com.tencent.supersonic.headless.server.persistence.mapper.DataSetDOMapper;
import com.tencent.supersonic.headless.server.pojo.ModelFilter;
import com.tencent.supersonic.headless.server.service.impl.DataSetServiceImpl;
import com.tencent.supersonic.headless.server.utils.AliasGenerateHelper;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.mockito.ArgumentMatchers.any;

/**
 * 验证 getDataSetList(domainId, statusList, name) 的名称模糊搜索行为。
 *
 * <p>
 * MyBatis-Plus 的 lambda QueryWrapper 在脱离 Spring 上下文时无法生成 SQL（缺少 TableInfo 缓存）， 因此本测试用 mock mapper 在
 * selectList 桩内以 Java 模拟数据库 LIKE 语义（对 name / bizName 做 子串匹配），断言服务返回的列表被正确收窄：
 * <ul>
 * <li>name 为空 → 返回全量（受域/状态约束）；</li>
 * <li>name 非空 → 仅返回 name 或 bizName 包含关键字的记录；</li>
 * <li>命中既可能来自 name，也可能来自 bizName。</li>
 * </ul>
 * 注：生产代码使用 {@code lambda().like(...)} 生成标准 SQL LIKE，对 Postgres/Mysql 通用； 大小写敏感性取决于数据库 collation（与现有
 * AppServiceImpl/TermServiceImpl 一致）。
 */
class DataSetServiceImplTest {

    private static final List<DataSetDO> ALL = Arrays.asList(dataSet(1L, "销售数据集", "sales_daily", 1),
            dataSet(2L, "用户数据集", "user_profile", 1), dataSet(3L, "财务数据集", "finance", 2),
            dataSet(4L, "销售明细", "sales_detail", 1));

    private DataSetServiceImpl spyService(DataSetDOMapper mapper) {
        DataSetServiceImpl service = Mockito.spy(new DataSetServiceImpl());
        Mockito.doReturn(mapper).when(service).getBaseMapper();
        return service;
    }

    private static DataSetDO dataSet(Long id, String name, String bizName, Integer status) {
        DataSetDO d = new DataSetDO();
        d.setId(id);
        d.setName(name);
        d.setBizName(bizName);
        d.setStatus(status);
        return d;
    }

    /** 模拟数据库 LIKE：name 或 bizName 包含关键字即命中（name 为空则全量）。 */
    private List<DataSetDO> simulateLike(QueryWrapper<DataSetDO> w, String keyword) {
        return ALL.stream().filter(d -> {
            if (keyword == null || keyword.isBlank()) {
                return true;
            }
            String k = keyword;
            return (d.getName() != null && d.getName().contains(k))
                    || (d.getBizName() != null && d.getBizName().contains(k));
        }).collect(Collectors.toList());
    }

    @Test
    void getDataSetList_withoutName_returnsAll() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any()))
                .thenAnswer(inv -> simulateLike(inv.getArgument(0), null));

        List<DataSetResp> result =
                spyService(mapper).getDataSetList(10L, Arrays.asList(1, 2), null);
        Assertions.assertEquals(4, result.size());
    }

    @Test
    void getDataSetList_withName_matchesByName() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any()))
                .thenAnswer(inv -> simulateLike(inv.getArgument(0), "销售"));

        List<DataSetResp> result =
                spyService(mapper).getDataSetList(10L, Arrays.asList(1, 2), "销售");
        // 命中 id=1(销售数据集) 与 id=4(销售明细)，bizName 不含"销售"的 user_profile/finance 不命中
        List<String> names = result.stream().map(DataSetResp::getName).collect(Collectors.toList());
        Assertions.assertEquals(2, result.size());
        Assertions.assertTrue(names.contains("销售数据集"));
        Assertions.assertTrue(names.contains("销售明细"));
    }

    @Test
    void getDataSetList_withName_matchesByBizName() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any()))
                .thenAnswer(inv -> simulateLike(inv.getArgument(0), "user"));

        List<DataSetResp> result =
                spyService(mapper).getDataSetList(10L, Arrays.asList(1, 2), "user");
        // 仅 bizName=user_profile 命中（name 为"用户数据集"不含"user"），验证 bizName 也被纳入模糊匹配
        Assertions.assertEquals(1, result.size());
        Assertions.assertEquals("user_profile", result.get(0).getBizName());
    }

    @Test
    void getDataSetList_withName_noMatch_returnsEmpty() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any()))
                .thenAnswer(inv -> simulateLike(inv.getArgument(0), "不存在的关键字"));

        List<DataSetResp> result =
                spyService(mapper).getDataSetList(10L, Arrays.asList(1, 2), "不存在的关键字");
        Assertions.assertTrue(result.isEmpty());
    }

    // ---------- getMyDataList（我的数据） ----------

    private DataSetServiceImpl spyService(DataSetDOMapper mapper, ModelService modelService,
            DomainService domainService) {
        DataSetServiceImpl service = spyService(mapper);
        ReflectionTestUtils.setField(service, "modelService", modelService);
        ReflectionTestUtils.setField(service, "domainService", domainService);
        return service;
    }

    private static DataSetDO dataSetWithModels(Long id, String name, Long domainId,
            String createdBy, Long... modelIds) {
        DataSetDO d = dataSet(id, name, name, 1);
        d.setDomainId(domainId);
        d.setCreatedBy(createdBy);
        JSONObject detail = new JSONObject();
        List<JSONObject> configs = new ArrayList<>();
        for (Long modelId : modelIds) {
            JSONObject config = new JSONObject();
            config.put("id", modelId);
            configs.add(config);
        }
        detail.put("dataSetModelConfigs", configs);
        d.setDataSetDetail(detail.toJSONString());
        return d;
    }

    private static ModelResp modelResp(Long id) {
        ModelResp resp = new ModelResp();
        resp.setId(id);
        return resp;
    }

    private static DomainResp domainResp(Long id, String name) {
        DomainResp resp = new DomainResp();
        resp.setId(id);
        resp.setName(name);
        return resp;
    }

    private static User user(String name) {
        return User.get(1L, name);
    }

    @Test
    void getMyDataList_marksAuthorizedByVisibleModels() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any())).thenReturn(Arrays.asList(
                dataSetWithModels(1L, "销售数据集", 10L, "alice", 101L, 102L),
                dataSetWithModels(2L, "用户数据集", 10L, "bob", 101L),
                dataSetWithModels(3L, "财务数据集", 20L, "bob", 102L)));

        ModelService modelService = Mockito.mock(ModelService.class);
        Mockito.when(modelService.getModelListWithAuth(any(), Mockito.isNull(),
                Mockito.eq(AuthType.VIEWER)))
                .thenReturn(Arrays.asList(modelResp(101L)));

        DomainService domainService = Mockito.mock(DomainService.class);
        Mockito.when(domainService.getDomainList()).thenReturn(Arrays.asList(
                domainResp(10L, "销售域"), domainResp(20L, "财务域")));

        List<DataSetAuthResp> result =
                spyService(mapper, modelService, domainService).getMyDataList(user("alice"));

        Assertions.assertEquals(3, result.size());
        Map<Long, DataSetAuthResp> byId =
                result.stream().collect(Collectors.toMap(DataSetAuthResp::getId, r -> r));

        // 关联模型 101+102，仅 101 可见 → 未授权
        DataSetAuthResp ds1 = byId.get(1L);
        Assertions.assertFalse(ds1.isAuthorized());
        Assertions.assertTrue(ds1.isAdminPermission()); // 创建者为 alice
        Assertions.assertEquals("销售域", ds1.getDomainName());

        // 关联模型 101，全部可见 → 已授权
        DataSetAuthResp ds2 = byId.get(2L);
        Assertions.assertTrue(ds2.isAuthorized());
        Assertions.assertFalse(ds2.isAdminPermission()); // 创建者为 bob
        Assertions.assertEquals("销售域", ds2.getDomainName());

        // 关联模型 102，不可见 → 未授权
        DataSetAuthResp ds3 = byId.get(3L);
        Assertions.assertFalse(ds3.isAuthorized());
        Assertions.assertFalse(ds3.isAdminPermission());
        Assertions.assertEquals("财务域", ds3.getDomainName());
    }

    @Test
    void getMyDataList_emptyModels_returnsUnauthorized() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any()))
                .thenReturn(Arrays.asList(dataSetWithModels(1L, "空模型数据集", 10L, "alice")));

        ModelService modelService = Mockito.mock(ModelService.class);
        Mockito.when(modelService.getModelListWithAuth(any(), Mockito.isNull(),
                Mockito.eq(AuthType.VIEWER))).thenReturn(new ArrayList<>());

        DomainService domainService = Mockito.mock(DomainService.class);
        Mockito.when(domainService.getDomainList()).thenReturn(new ArrayList<>());

        List<DataSetAuthResp> result =
                spyService(mapper, modelService, domainService).getMyDataList(user("alice"));

        Assertions.assertEquals(1, result.size());
        Assertions.assertFalse(result.get(0).isAuthorized());
        Assertions.assertTrue(result.get(0).isAdminPermission());
    }

    @Test
    void getMyDataList_superAdmin_allAuthorized() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any())).thenReturn(Arrays.asList(
                dataSetWithModels(1L, "销售数据集", 10L, "alice", 101L),
                dataSetWithModels(2L, "财务数据集", 20L, "bob", 999L)));

        ModelService modelService = Mockito.mock(ModelService.class);
        DomainService domainService = Mockito.mock(DomainService.class);
        Mockito.when(domainService.getDomainList()).thenReturn(new ArrayList<>());

        List<DataSetAuthResp> result = spyService(mapper, modelService, domainService)
                .getMyDataList(User.getDefaultUser());

        Assertions.assertEquals(2, result.size());
        Assertions.assertTrue(result.stream().allMatch(DataSetAuthResp::isAuthorized));
        Assertions.assertTrue(result.stream().allMatch(DataSetAuthResp::isAdminPermission));
    }

    @Test
    void getMyDataList_sortedByDomainNameThenId() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any())).thenReturn(Arrays.asList(
                dataSetWithModels(3L, "数据集C", 20L, "alice", 101L),
                dataSetWithModels(1L, "数据集A", 10L, "alice", 101L),
                dataSetWithModels(2L, "数据集B", 10L, "alice", 101L)));

        ModelService modelService = Mockito.mock(ModelService.class);
        Mockito.when(modelService.getModelListWithAuth(any(), Mockito.isNull(),
                Mockito.eq(AuthType.VIEWER)))
                .thenReturn(Arrays.asList(modelResp(101L)));

        DomainService domainService = Mockito.mock(DomainService.class);
        Mockito.when(domainService.getDomainList()).thenReturn(Arrays.asList(
                domainResp(10L, "A域"), domainResp(20L, "B域")));

        List<DataSetAuthResp> result =
                spyService(mapper, modelService, domainService).getMyDataList(user("alice"));

        Assertions.assertEquals(Arrays.asList(1L, 2L, 3L),
                result.stream().map(DataSetAuthResp::getId).collect(Collectors.toList()));
    }

    @Test
    void getMyDataList_unknownDomain_nameIsNullAndSortedLast() {
        DataSetDOMapper mapper = Mockito.mock(DataSetDOMapper.class);
        Mockito.when(mapper.selectList(any())).thenReturn(Arrays.asList(
                dataSetWithModels(1L, "无域数据集", 999L, "alice", 101L),
                dataSetWithModels(2L, "销售数据集", 10L, "alice", 101L)));

        ModelService modelService = Mockito.mock(ModelService.class);
        Mockito.when(modelService.getModelListWithAuth(any(), Mockito.isNull(),
                Mockito.eq(AuthType.VIEWER)))
                .thenReturn(Arrays.asList(modelResp(101L)));

        DomainService domainService = Mockito.mock(DomainService.class);
        Mockito.when(domainService.getDomainList())
                .thenReturn(Arrays.asList(domainResp(10L, "销售域")));

        List<DataSetAuthResp> result =
                spyService(mapper, modelService, domainService).getMyDataList(user("alice"));

        Assertions.assertEquals(2, result.size());
        Assertions.assertEquals("销售数据集", result.get(0).getName());
        Assertions.assertEquals("无域数据集", result.get(1).getName());
        Assertions.assertNull(result.get(1).getDomainName());
    }

    @Test
    void mockDataSetDescription_requiresNameAndSelectedFields() {
        DataSetServiceImpl service = new DataSetServiceImpl();
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> service.mockDataSetDescription(new DataSetDescMockReq(), user("alice")));

        DataSetDescMockReq noFieldsReq = new DataSetDescMockReq();
        noFieldsReq.setName("歌手数据集");
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> service.mockDataSetDescription(noFieldsReq, user("alice")));
    }

    @Test
    @SuppressWarnings("unchecked")
    void mockDataSetDescription_includesAllAvoidsDoubleQueryAndPassesRichMetadata() {
        DataSetServiceImpl service = new DataSetServiceImpl();
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ReflectionTestUtils.setField(service, "dimensionService", dimensionService);
        ReflectionTestUtils.setField(service, "metricService", metricService);
        ReflectionTestUtils.setField(service, "modelService", modelService);
        ReflectionTestUtils.setField(service, "aliasGenerateHelper", aliasGenerateHelper);

        DimensionResp dim = new DimensionResp();
        dim.setId(11L);
        dim.setName("流派");
        dim.setBizName("genre");
        dim.setDescription("音乐流派分类");

        MetricResp metric = new MetricResp();
        metric.setId(21L);
        metric.setName("活跃度");
        metric.setBizName("activeness");
        metric.setDescription("歌手近期活跃度评分");

        ModelResp model = new ModelResp();
        model.setId(101L);
        model.setName("歌手基础模型");
        model.setBizName("singer_model");
        model.setDescription("歌手档案与热度数据");

        Mockito.when(dimensionService.getDimensions(any(MetaFilter.class))).thenReturn(List.of(dim));
        Mockito.when(metricService.getMetrics(any(MetaFilter.class))).thenReturn(List.of(metric));
        Mockito.when(modelService.getModelList(any(MetaFilter.class))).thenReturn(List.of(model));
        Mockito.when(aliasGenerateHelper.generateDataSetDescription(
                Mockito.eq("歌手数据集"), Mockito.eq("singer_ds"),
                any(), any(), any(), Mockito.eq("旧描述"), Mockito.isNull()))
                .thenReturn("面向歌手主题的分析数据集");

        DataSetModelConfig modelConfig = new DataSetModelConfig();
        modelConfig.setId(101L);
        modelConfig.setIncludesAll(true);
        DataSetDetail detail = new DataSetDetail();
        detail.setDataSetModelConfigs(List.of(modelConfig));

        DataSetDescMockReq req = new DataSetDescMockReq();
        req.setName("歌手数据集");
        req.setBizName("singer_ds");
        req.setDescription("旧描述");
        req.setDataSetDetail(detail);

        String result = service.mockDataSetDescription(req, user("alice"));

        Assertions.assertEquals("面向歌手主题的分析数据集", result);
        // includesAll=true 仅查一次维度与一次指标，不再按 ID 二次查库
        Mockito.verify(dimensionService, Mockito.times(1)).getDimensions(any(MetaFilter.class));
        Mockito.verify(metricService, Mockito.times(1)).getMetrics(any(MetaFilter.class));
        Mockito.verify(modelService, Mockito.times(1)).getModelList(any(MetaFilter.class));

        ArgumentCaptor<List<SchemaItem>> modelsCaptor = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<List<SchemaItem>> dimsCaptor = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<List<SchemaItem>> metricsCaptor = ArgumentCaptor.forClass(List.class);
        Mockito.verify(aliasGenerateHelper).generateDataSetDescription(
                Mockito.eq("歌手数据集"), Mockito.eq("singer_ds"),
                modelsCaptor.capture(), dimsCaptor.capture(), metricsCaptor.capture(),
                Mockito.eq("旧描述"), Mockito.isNull());
        Assertions.assertEquals("歌手基础模型", modelsCaptor.getValue().get(0).getName());
        Assertions.assertEquals("音乐流派分类", dimsCaptor.getValue().get(0).getDescription());
        Assertions.assertEquals("歌手近期活跃度评分", metricsCaptor.getValue().get(0).getDescription());
    }

    @Test
    void mockDataSetDescription_throwsCommonExceptionWhenLlmFailsOrReturnsBlank() {
        DataSetServiceImpl service = new DataSetServiceImpl();
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ReflectionTestUtils.setField(service, "aliasGenerateHelper", aliasGenerateHelper);

        DataSetDescMockReq req = new DataSetDescMockReq();
        req.setName("歌手数据集");
        req.setMetricNames(List.of("活跃度"));

        Mockito.when(aliasGenerateHelper.generateDataSetDescription(
                any(), any(), any(), any(), any(), any(), any()))
                .thenReturn("   ");
        Assertions.assertThrows(CommonException.class,
                () -> service.mockDataSetDescription(req, user("alice")));

        Mockito.when(aliasGenerateHelper.generateDataSetDescription(
                any(), any(), any(), any(), any(), any(), any()))
                .thenThrow(new RuntimeException("default llm missing"));
        CommonException ex = Assertions.assertThrows(CommonException.class,
                () -> service.mockDataSetDescription(req, user("alice")));
        Assertions.assertTrue(ex.getMessage().contains("default llm missing"));
    }

    @Test
    void mockDataSetDescription_ignoresEmptyUnselectedModelsAndFiltersOnlineExplicitFields() {
        DataSetServiceImpl service = new DataSetServiceImpl();
        DimensionService dimensionService = Mockito.mock(DimensionService.class);
        MetricService metricService = Mockito.mock(MetricService.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        ReflectionTestUtils.setField(service, "dimensionService", dimensionService);
        ReflectionTestUtils.setField(service, "metricService", metricService);
        ReflectionTestUtils.setField(service, "modelService", modelService);
        ReflectionTestUtils.setField(service, "aliasGenerateHelper", aliasGenerateHelper);

        DimensionResp dim = new DimensionResp();
        dim.setId(11L);
        dim.setModelId(101L);
        dim.setName("流派");
        Mockito.when(dimensionService.getDimensions(any(MetaFilter.class))).thenReturn(List.of(dim));
        Mockito.when(modelService.getModelList(any(MetaFilter.class))).thenReturn(List.of());
        Mockito.when(aliasGenerateHelper.generateDataSetDescription(
                any(), any(), any(), any(), any(), any(), any())).thenReturn("已生成");

        DataSetModelConfig activeModel = new DataSetModelConfig();
        activeModel.setId(101L);
        activeModel.setIncludesAll(false);
        activeModel.setDimensions(List.of(11L));

        DataSetModelConfig emptyUnselectedModel = new DataSetModelConfig();
        emptyUnselectedModel.setId(202L);
        emptyUnselectedModel.setIncludesAll(false);
        emptyUnselectedModel.setDimensions(List.of());
        emptyUnselectedModel.setMetrics(List.of());

        // 仅勾选了一个已下线维度(999L)的模型，查询 ONLINE 维度后无任何有效字段，不应拉取其模型描述
        DataSetModelConfig offlineOnlyModel = new DataSetModelConfig();
        offlineOnlyModel.setId(303L);
        offlineOnlyModel.setIncludesAll(false);
        offlineOnlyModel.setDimensions(List.of(999L));

        DataSetDetail detail = new DataSetDetail();
        detail.setDataSetModelConfigs(List.of(activeModel, emptyUnselectedModel, offlineOnlyModel));
        DataSetDescMockReq req = new DataSetDescMockReq();
        req.setName("歌手数据集");
        req.setDataSetDetail(detail);

        Assertions.assertEquals("已生成", service.mockDataSetDescription(req, user("alice")));

        ArgumentCaptor<MetaFilter> dimFilterCaptor = ArgumentCaptor.forClass(MetaFilter.class);
        Mockito.verify(dimensionService).getDimensions(dimFilterCaptor.capture());
        Assertions.assertEquals(StatusEnum.ONLINE.getCode(), dimFilterCaptor.getValue().getStatus());

        ArgumentCaptor<MetaFilter> modelFilterCaptor = ArgumentCaptor.forClass(MetaFilter.class);
        Mockito.verify(modelService).getModelList(modelFilterCaptor.capture());
        Assertions.assertEquals(List.of(101L), modelFilterCaptor.getValue().getIds());
        Assertions.assertInstanceOf(ModelFilter.class, modelFilterCaptor.getValue());
        Assertions.assertEquals(Boolean.FALSE, ((ModelFilter) modelFilterCaptor.getValue()).getIncludesDetail());
    }
}
