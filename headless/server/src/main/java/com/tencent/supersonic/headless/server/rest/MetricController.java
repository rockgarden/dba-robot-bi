package com.tencent.supersonic.headless.server.rest;

import com.github.pagehelper.PageInfo;
import com.google.common.collect.Lists;
import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.SensitiveLevelEnum;
import com.tencent.supersonic.headless.api.pojo.DrillDownDimension;
import com.tencent.supersonic.headless.api.pojo.MetaFilter;
import com.tencent.supersonic.headless.api.pojo.MetricQueryDefaultConfig;
import com.tencent.supersonic.headless.api.pojo.request.MetaBatchReq;
import com.tencent.supersonic.headless.api.pojo.request.MetricBaseReq;
import com.tencent.supersonic.headless.api.pojo.request.MetricReq;
import com.tencent.supersonic.headless.api.pojo.request.PageMetricReq;
import com.tencent.supersonic.headless.api.pojo.response.MetricResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.pojo.MetricFilter;
import com.tencent.supersonic.headless.server.service.MetricService;
import com.tencent.supersonic.headless.server.service.ModelService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

@RestController
@RequestMapping("/api/semantic/metric")
public class MetricController {

    private MetricService metricService;
    private ModelService modelService;
    private SemanticObjectPermissionChecker semanticObjectPermissionChecker;

    public MetricController(MetricService metricService, ModelService modelService,
            SemanticObjectPermissionChecker semanticObjectPermissionChecker) {
        this.metricService = metricService;
        this.modelService = modelService;
        this.semanticObjectPermissionChecker = semanticObjectPermissionChecker;
    }

    @PostMapping("/createMetric")
    public MetricResp createMetric(@RequestBody MetricReq metricReq, HttpServletRequest request,
            HttpServletResponse response) throws Exception {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-3 语义层对象授权：指标无自有 admin 字段，创建挂所属 model 管理面
        requireModelAdminFace(user, metricReq.getModelId(), null, "Metric");
        return metricService.createMetric(metricReq, user);
    }

    @PostMapping("/updateMetric")
    public MetricResp updateMetric(@RequestBody MetricReq metricReq, HttpServletRequest request,
            HttpServletResponse response) throws Exception {
        User user = UserHolder.findUser(request, response);
        requireMetricAdmin(user, metricService.getMetric(metricReq.getId()));
        return metricService.updateMetric(metricReq, user);
    }

    @PostMapping("/batchUpdateStatus")
    public Boolean batchUpdateStatus(@RequestBody MetaBatchReq metaBatchReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-3：批量写与单写同一越权面，逐指标校验
        requireMetricBatchAdmin(user, metaBatchReq);
        metricService.batchUpdateStatus(metaBatchReq, user);
        return true;
    }

    @PostMapping("/batchPublish")
    public Boolean batchPublish(@RequestBody MetaBatchReq metaBatchReq, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireMetricBatchAdmin(user, metaBatchReq);
        metricService.batchPublish(metaBatchReq.getIds(), user);
        return true;
    }

    @PostMapping("/batchUnPublish")
    public Boolean batchUnPublish(@RequestBody MetaBatchReq metaBatchReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireMetricBatchAdmin(user, metaBatchReq);
        metricService.batchUnPublish(metaBatchReq.getIds(), user);
        return true;
    }

    @PostMapping("/batchUpdateClassifications")
    public Boolean batchUpdateClassifications(@RequestBody MetaBatchReq metaBatchReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireMetricBatchAdmin(user, metaBatchReq);
        metricService.batchUpdateClassifications(metaBatchReq, user);
        return true;
    }

    @PostMapping("/batchUpdateSensitiveLevel")
    public Boolean batchUpdateSensitiveLevel(@RequestBody MetaBatchReq metaBatchReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireMetricBatchAdmin(user, metaBatchReq);
        metricService.batchUpdateSensitiveLevel(metaBatchReq, user);
        return true;
    }

    @PostMapping("/mockMetricAlias")
    public List<String> mockMetricAlias(@RequestBody MetricBaseReq metricReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return metricService.mockAlias(metricReq, "indicator", user);
    }

    @PostMapping("/mockMetricDescription")
    public String mockMetricDescription(@RequestBody MetricReq metricReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return metricService.mockMetricDescription(metricReq, user);
    }

    @GetMapping("/getMetricList/{modelId}")
    public List<MetricResp> getMetricList(@PathVariable("modelId") Long modelId) {
        MetaFilter metaFilter = new MetaFilter(Lists.newArrayList(modelId));
        return metricService.getMetrics(metaFilter);
    }

    @GetMapping("/getMetricsToCreateNewMetric/{modelId}")
    public List<MetricResp> getMetricsToCreateNewMetric(@PathVariable("modelId") Long modelId) {
        return metricService.getMetricsToCreateNewMetric(modelId);
    }

    @PostMapping("/queryMetric")
    public PageInfo<MetricResp> queryMetric(@RequestBody PageMetricReq pageMetricReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return metricService.queryMetricMarket(pageMetricReq, user);
    }

    @Deprecated
    @GetMapping("getMetric/{modelId}/{bizName}")
    public MetricResp getMetric(@PathVariable("modelId") Long modelId,
            @PathVariable("bizName") String bizName) {
        return metricService.getMetric(modelId, bizName);
    }

    @GetMapping("getMetric/{id}")
    public MetricResp getMetric(@PathVariable("id") Long id, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return metricService.getMetric(id, user);
    }

    @DeleteMapping("deleteMetric/{id}")
    public Boolean deleteMetric(@PathVariable("id") Long id, HttpServletRequest request,
            HttpServletResponse response) throws Exception {
        User user = UserHolder.findUser(request, response);
        requireMetricAdmin(user, metricService.getMetric(id));
        metricService.deleteMetric(id, user);
        return true;
    }

    @GetMapping("/getAllHighSensitiveMetric")
    public List<MetricResp> getAllHighSensitiveMetric() {
        MetricFilter metricFilter = new MetricFilter();
        metricFilter.setSensitiveLevel(SensitiveLevelEnum.HIGH.getCode());
        return metricService.getMetrics(metricFilter);
    }

    @Deprecated
    @GetMapping("/getMetricTags")
    public Set<String> getMetricTags() {
        return metricService.getMetricTags();
    }

    @GetMapping("/getMetricClassifications")
    public Set<String> getMetricClassifications() {
        return metricService.getMetricTags();
    }

    @GetMapping("/getDrillDownDimension")
    public List<DrillDownDimension> getDrillDownDimension(Long metricId) {
        return metricService.getDrillDownDimension(metricId);
    }

    @PostMapping("/saveMetricQueryDefaultConfig")
    public boolean saveMetricQueryDefaultConfig(
            @RequestBody MetricQueryDefaultConfig queryDefaultConfig, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireMetricAdmin(user, metricService.getMetric(queryDefaultConfig.getMetricId()));
        metricService.saveMetricQueryDefaultConfig(queryDefaultConfig, user);
        return true;
    }

    @RequestMapping("getMetricQueryDefaultConfig/{metricId}")
    public MetricQueryDefaultConfig getMetricQueryDefaultConfig(
            @PathVariable("metricId") Long metricId, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return metricService.getMetricQueryDefaultConfig(metricId, user);
    }

    /** backend-fix-plan B3-3：指标无自有 admin 字段，挂所属 model 管理面，更新/删除保留指标
     * 创建人自有权限；metric 不存在时保持原 not-found 行为。 */
    void requireMetricAdmin(User user, MetricResp metric) {
        if (metric == null) {
            return;
        }
        requireModelAdminFace(user, metric.getModelId(), metric.getCreatedBy(), "Metric");
    }

    private void requireMetricBatchAdmin(User user, MetaBatchReq metaBatchReq) {
        if (metaBatchReq.getIds() == null) {
            return;
        }
        for (Long id : metaBatchReq.getIds()) {
            requireMetricAdmin(user, metricService.getMetric(id));
        }
    }

    /** model 管理面 = model.admins ∪ model.createdBy（产品既有语义创建人等价管理员，
     * 见 ModelServiceImpl.checkAdminPermission），adminOrgs 由 checker 与用户组织求交；
     * objectCreatedBy 为子对象自有创建人（create 场景传 null）。 */
    void requireModelAdminFace(User user, Long modelId, String objectCreatedBy,
            String objectDesc) {
        ModelResp model = modelService.getModel(modelId);
        List<String> admins = new ArrayList<>();
        List<String> adminOrgs = new ArrayList<>();
        String createdBy = objectCreatedBy;
        if (model != null) {
            if (model.getAdmins() != null) {
                admins.addAll(model.getAdmins());
            }
            if (StringUtils.hasText(model.getCreatedBy())
                    && !admins.contains(model.getCreatedBy())) {
                admins.add(model.getCreatedBy());
            }
            if (model.getAdminOrgs() != null) {
                adminOrgs.addAll(model.getAdminOrgs());
            }
            if (!StringUtils.hasText(createdBy)) {
                createdBy = model.getCreatedBy();
            }
        }
        semanticObjectPermissionChecker.requireAdmin(user, createdBy, admins, adminOrgs,
                objectDesc);
    }
}
