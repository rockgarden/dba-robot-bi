package com.tencent.supersonic.headless.server.service.impl;

import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.headless.api.pojo.request.DomainReq;
import com.tencent.supersonic.headless.api.pojo.request.DomainUpdateReq;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.server.persistence.dataobject.DataSetDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.DimensionDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.DomainDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.MetricDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.ModelDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.TermDO;
import com.tencent.supersonic.headless.server.persistence.mapper.DataSetDOMapper;
import com.tencent.supersonic.headless.server.persistence.mapper.DimensionDOMapper;
import com.tencent.supersonic.headless.server.persistence.mapper.MetricDOMapper;
import com.tencent.supersonic.headless.server.persistence.mapper.ModelDOMapper;
import com.tencent.supersonic.headless.server.persistence.mapper.TermMapper;
import com.tencent.supersonic.headless.server.persistence.repository.DomainRepository;
import com.tencent.supersonic.headless.server.service.ModelService;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DomainServiceImplTest {

    private DomainRepository domainRepository;
    private ModelService modelService;
    private UserService userService;
    private DataSetDOMapper dataSetDOMapper;
    private ModelDOMapper modelDOMapper;
    private MetricDOMapper metricDOMapper;
    private DimensionDOMapper dimensionDOMapper;
    private TermMapper termMapper;
    private DomainServiceImpl domainService;

    @BeforeEach
    void setUp() {
        domainRepository = Mockito.mock(DomainRepository.class);
        modelService = Mockito.mock(ModelService.class);
        userService = Mockito.mock(UserService.class);
        dataSetDOMapper = Mockito.mock(DataSetDOMapper.class);
        modelDOMapper = Mockito.mock(ModelDOMapper.class);
        metricDOMapper = Mockito.mock(MetricDOMapper.class);
        dimensionDOMapper = Mockito.mock(DimensionDOMapper.class);
        termMapper = Mockito.mock(TermMapper.class);
        domainService = new DomainServiceImpl(domainRepository, modelService, userService,
                dataSetDOMapper, modelDOMapper, metricDOMapper, dimensionDOMapper, termMapper);
    }

    @Test
    void createAndUpdateDomainPersistDescriptionAndIcon() {
        User admin = new User(1L, "admin", "Admin", "admin@example.com", 1, null);

        DomainReq createReq = new DomainReq();
        createReq.setName("经营指标域");
        createReq.setBizName("biz_kpi");
        createReq.setDescription("核心经营指标域");
        createReq.setIcon("  📊  ");

        DomainResp created = domainService.createDomain(createReq, admin);
        ArgumentCaptor<DomainDO> createCaptor = ArgumentCaptor.forClass(DomainDO.class);
        verify(domainRepository).createDomain(createCaptor.capture());
        Assertions.assertEquals("核心经营指标域", createCaptor.getValue().getDescription());
        Assertions.assertEquals("📊", createCaptor.getValue().getIcon());
        Assertions.assertEquals("核心经营指标域", created.getDescription());
        Assertions.assertEquals("📊", created.getIcon());

        DomainDO stored = createCaptor.getValue();
        stored.setId(10L);
        when(domainRepository.getDomainById(10L)).thenReturn(stored);

        DomainUpdateReq updateReq = new DomainUpdateReq();
        updateReq.setId(10L);
        updateReq.setName("经营指标域V2");
        updateReq.setBizName("biz_kpi");
        updateReq.setDescription("更新后的描述");
        updateReq.setIcon("📈");

        DomainResp updated = domainService.updateDomain(updateReq, admin);
        ArgumentCaptor<DomainDO> updateCaptor = ArgumentCaptor.forClass(DomainDO.class);
        verify(domainRepository).updateDomain(updateCaptor.capture());
        Assertions.assertEquals("更新后的描述", updateCaptor.getValue().getDescription());
        Assertions.assertEquals("📈", updateCaptor.getValue().getIcon());
        Assertions.assertEquals("更新后的描述", updated.getDescription());
        Assertions.assertEquals("📈", updated.getIcon());
    }

    @Test
    void invalidIconRejectedOnCreateAndUpdate() {
        User admin = new User(1L, "admin", "Admin", "admin@example.com", 1, null);

        DomainReq xssReq = new DomainReq();
        xssReq.setName("域A");
        xssReq.setBizName("domain_a");
        xssReq.setIcon("<script>alert(1)</script>");
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> domainService.createDomain(xssReq, admin));

        DomainReq tooLongReq = new DomainReq();
        tooLongReq.setName("域B");
        tooLongReq.setBizName("domain_b");
        tooLongReq.setIcon("a".repeat(65));
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> domainService.createDomain(tooLongReq, admin));

        DomainUpdateReq badUpdate = new DomainUpdateReq();
        badUpdate.setId(1L);
        badUpdate.setIcon("bad\"icon");
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> domainService.updateDomain(badUpdate, admin));

        DomainReq longDescReq = new DomainReq();
        longDescReq.setName("域C");
        longDescReq.setBizName("domain_c");
        longDescReq.setDescription("x".repeat(501));
        Assertions.assertThrows(InvalidArgumentException.class,
                () -> domainService.createDomain(longDescReq, admin));
    }

    @Test
    void getDomainListAndGetDomainPopulateCountsWithoutNPlusOne() {
        DomainDO d1 = new DomainDO();
        d1.setId(1L);
        d1.setName("域一");
        d1.setBizName("domain_1");
        d1.setParentId(0L);
        d1.setDescription("域一说明");
        d1.setIcon("📊");

        DomainDO d2 = new DomainDO();
        d2.setId(2L);
        d2.setName("域二");
        d2.setBizName("domain_2");
        d2.setParentId(0L);

        when(domainRepository.getDomainList()).thenReturn(Arrays.asList(d1, d2));
        when(domainRepository.getDomainById(1L)).thenReturn(d1);

        DataSetDO ds1 = new DataSetDO();
        ds1.setDomainId(1L);
        DataSetDO ds2 = new DataSetDO();
        ds2.setDomainId(1L);
        when(dataSetDOMapper.selectList(any())).thenReturn(Arrays.asList(ds1, ds2));

        ModelDO m1 = new ModelDO();
        m1.setId(101L);
        m1.setDomainId(1L);
        ModelDO m2 = new ModelDO();
        m2.setId(102L);
        m2.setDomainId(1L);
        when(modelDOMapper.selectList(any())).thenReturn(Arrays.asList(m1, m2));

        MetricDO met1 = new MetricDO();
        met1.setModelId(101L);
        MetricDO met2 = new MetricDO();
        met2.setModelId(101L);
        MetricDO met3 = new MetricDO();
        met3.setModelId(102L);
        MetricDO met4 = new MetricDO();
        met4.setModelId(102L);
        MetricDO met5 = new MetricDO();
        met5.setModelId(102L);
        when(metricDOMapper.selectList(any()))
                .thenReturn(Arrays.asList(met1, met2, met3, met4, met5));

        DimensionDO dim1 = new DimensionDO();
        dim1.setModelId(101L);
        DimensionDO dim2 = new DimensionDO();
        dim2.setModelId(101L);
        DimensionDO dim3 = new DimensionDO();
        dim3.setModelId(102L);
        DimensionDO dim4 = new DimensionDO();
        dim4.setModelId(102L);
        when(dimensionDOMapper.selectList(any()))
                .thenReturn(Arrays.asList(dim1, dim2, dim3, dim4));

        TermDO t1 = new TermDO();
        t1.setDomainId(1L);
        TermDO t2 = new TermDO();
        t2.setDomainId(1L);
        TermDO t3 = new TermDO();
        t3.setDomainId(1L);
        when(termMapper.selectList(any())).thenReturn(Arrays.asList(t1, t2, t3));

        List<DomainResp> list = domainService.getDomainList();
        Map<Long, DomainResp> byId = list.stream()
                .collect(Collectors.toMap(DomainResp::getId, r -> r));

        DomainResp r1 = byId.get(1L);
        Assertions.assertEquals("域一说明", r1.getDescription());
        Assertions.assertEquals("📊", r1.getIcon());
        Assertions.assertEquals(2, r1.getDatasetCount());
        Assertions.assertEquals(2, r1.getModelCount());
        Assertions.assertEquals(5, r1.getMetricCount());
        Assertions.assertEquals(4, r1.getDimensionCount());
        Assertions.assertEquals(3, r1.getTermCount());

        DomainResp r2 = byId.get(2L);
        Assertions.assertEquals(0, r2.getDatasetCount());
        Assertions.assertEquals(0, r2.getModelCount());
        Assertions.assertEquals(0, r2.getMetricCount());
        Assertions.assertEquals(0, r2.getDimensionCount());
        Assertions.assertEquals(0, r2.getTermCount());

        // 零 N+1：2 个域下每张资源表仅批量查询 1 次
        verify(dataSetDOMapper, times(1)).selectList(any());
        verify(modelDOMapper, times(1)).selectList(any());
        verify(metricDOMapper, times(1)).selectList(any());
        verify(dimensionDOMapper, times(1)).selectList(any());
        verify(termMapper, times(1)).selectList(any());

        // 单域查询同样填充五维统计
        when(domainRepository.getDomainList()).thenReturn(Collections.singletonList(d1));
        DomainResp single = domainService.getDomain(1L);
        Assertions.assertEquals(2, single.getDatasetCount());
        Assertions.assertEquals(2, single.getModelCount());
        Assertions.assertEquals(5, single.getMetricCount());
        Assertions.assertEquals(4, single.getDimensionCount());
        Assertions.assertEquals(3, single.getTermCount());
    }

    @Test
    void getDomainListWithAdminAuthPopulatesCountsOnceAndDeleteSkipsCounts() {
        User admin = new User(1L, "admin", "Admin", "admin@example.com", 1, null);
        DomainDO parent = new DomainDO();
        parent.setId(1L);
        parent.setName("父域");
        parent.setBizName("parent_d");
        parent.setParentId(0L);
        parent.setCreatedBy("admin");

        DomainDO child = new DomainDO();
        child.setId(2L);
        child.setName("子域");
        child.setBizName("child_d");
        child.setParentId(1L);
        child.setCreatedBy("admin");

        when(domainRepository.getDomainList()).thenReturn(Arrays.asList(parent, child));
        when(userService.getUserAllOrgId("admin")).thenReturn(Collections.emptySet());
        when(modelService.getModelAuthList(admin, null,
                com.tencent.supersonic.common.pojo.enums.AuthType.ADMIN))
                .thenReturn(Collections.emptyList());

        List<DomainResp> authList = domainService.getDomainListWithAdminAuth(admin);
        Assertions.assertEquals(2, authList.size());
        // 单次 getDomainListWithAdminAuth 仅执行 1 轮资源统计，绝不重复 3 轮
        verify(dataSetDOMapper, times(1)).selectList(any());
        verify(modelDOMapper, times(1)).selectList(any());
        verify(termMapper, times(1)).selectList(any());

        // deleteDomain 仅校验子域，不触发资源统计 SQL
        when(modelService.getModelByDomainIds(Collections.singletonList(2L)))
                .thenReturn(Collections.emptyList());
        domainService.deleteDomain(2L);
        verify(domainRepository).deleteDomain(2L);
        verify(dataSetDOMapper, times(1)).selectList(any());
        verify(modelDOMapper, times(1)).selectList(any());
        verify(termMapper, times(1)).selectList(any());
    }
}
