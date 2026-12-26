package com.tencent.supersonic.demo;

import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.MetaFilter;
import com.tencent.supersonic.headless.api.pojo.request.MetricReq;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.api.pojo.response.MetricResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.service.DomainService;
import com.tencent.supersonic.headless.server.service.MetricService;
import com.tencent.supersonic.headless.server.service.ModelService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class S2DeptBudgetDemoMetricTest {

    @Test
    void assignsUnitsToExactBizNamesAndLeavesUnrelatedMetricUntouched() throws Exception {
        MetricService metricService = Mockito.mock(MetricService.class);
        S2DeptBudgetDemo demo = newDemo(metricService);
        ModelResp model = model(7L);

        MetricResp headcount = metric(2L, "headcount", null, "编制人数");
        MetricResp visits = metric(3L, "visits", "人", "访客数");
        MetricResp budget = metric(1L, "annual_budget", "人",
                "部门编制人数（单位：人）");
        when(metricService.getMetrics(any(MetaFilter.class)))
                .thenReturn(List.of(headcount, visits, budget));

        demo.ensureMetricUnits(model, false);

        ArgumentCaptor<MetricReq> captor = ArgumentCaptor.forClass(MetricReq.class);
        verify(metricService, times(2)).updateMetric(captor.capture(), any(User.class));
        List<MetricReq> requests = captor.getAllValues();
        assertEquals(2, requests.size());

        MetricReq budgetReq = request(requests, "annual_budget");
        assertEquals("万元", budgetReq.getUnit());
        assertEquals("部门年度预算（单位：万元）", budgetReq.getDescription());

        MetricReq headcountReq = request(requests, "headcount");
        assertEquals("人", headcountReq.getUnit());
        assertEquals("部门编制人数（单位：人）", headcountReq.getDescription());

        assertTrue(requests.stream().noneMatch(req -> "visits".equals(req.getBizName())));
    }

    @Test
    void skipsUpdatesWhenMetadataIsAlreadyCorrect() throws Exception {
        MetricService metricService = Mockito.mock(MetricService.class);
        S2DeptBudgetDemo demo = newDemo(metricService);
        when(metricService.getMetrics(any(MetaFilter.class))).thenReturn(List.of(
                metric(1L, "annual_budget", "万元", "部门年度预算（单位：万元）"),
                metric(2L, "headcount", "人", "部门编制人数（单位：人）")));

        demo.ensureMetricUnits(model(7L), false);

        verify(metricService, never()).updateMetric(any(), any());
    }

    @Test
    void repairOnlySkipsHealthyOrCustomisedMetadata() throws Exception {
        MetricService metricService = Mockito.mock(MetricService.class);
        S2DeptBudgetDemo demo = newDemo(metricService);
        when(metricService.getMetrics(any(MetaFilter.class))).thenReturn(List.of(
                metric(1L, "annual_budget", "元", "自定义年度预算"),
                metric(2L, "headcount", "人", "自定义编制人数")));

        demo.ensureMetricUnits(model(7L), true);

        verify(metricService, never()).updateMetric(any(), any());
    }

    @Test
    void repairOnlyHealsMetadataWithKnownPollutionSignature() throws Exception {
        MetricService metricService = Mockito.mock(MetricService.class);
        S2DeptBudgetDemo demo = newDemo(metricService);
        when(metricService.getMetrics(any(MetaFilter.class))).thenReturn(List.of(
                metric(1L, "annual_budget", "人", "部门编制人数（单位：人）"),
                metric(2L, "headcount", "人", "编制人数")));

        demo.ensureMetricUnits(model(7L), true);

        verify(metricService, times(2)).updateMetric(any(MetricReq.class), any(User.class));
    }

    @Test
    void existingDomainTriggersTargetedMetadataRepair() throws Exception {
        MetricService metricService = Mockito.mock(MetricService.class);
        DomainService domainService = Mockito.mock(DomainService.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        S2DeptBudgetDemo demo = newDemo(metricService, domainService, modelService);

        DomainResp domain = new DomainResp();
        domain.setId(5L);
        domain.setBizName("dept_budget");
        when(domainService.getDomainList()).thenReturn(List.of(domain));
        ModelResp model = model(7L);
        model.setBizName("s2_dept_budget");
        when(modelService.getModelByDomainIds(List.of(5L))).thenReturn(List.of(model));
        when(metricService.getMetrics(any(MetaFilter.class))).thenReturn(List.of(
                metric(1L, "annual_budget", "人", "部门编制人数（单位：人）"),
                metric(2L, "headcount", "人", "编制人数")));

        assertFalse(demo.checkNeedToRun());

        verify(metricService, times(2)).updateMetric(any(MetricReq.class), any(User.class));
    }

    private MetricReq request(List<MetricReq> requests, String bizName) {
        return requests.stream()
                .filter(req -> bizName.equals(req.getBizName()))
                .findFirst()
                .orElseThrow(AssertionError::new);
    }

    private S2DeptBudgetDemo newDemo(MetricService metricService) {
        return newDemo(metricService, null, null);
    }

    private S2DeptBudgetDemo newDemo(MetricService metricService, DomainService domainService,
            ModelService modelService) {
        DemoSupport demoSupport = new DemoSupport(null, domainService, modelService, null, null,
                metricService, null, null, null, null, null, null, null, null, null, null, null,
                null, null);
        return new S2DeptBudgetDemo(demoSupport);
    }

    private ModelResp model(Long id) {
        ModelResp model = new ModelResp();
        model.setId(id);
        return model;
    }

    private MetricResp metric(Long id, String bizName, String unit, String description) {
        MetricResp metric = new MetricResp();
        metric.setId(id);
        metric.setBizName(bizName);
        metric.setUnit(unit);
        metric.setDescription(description);
        return metric;
    }
}
