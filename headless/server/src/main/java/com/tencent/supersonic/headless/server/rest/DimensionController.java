package com.tencent.supersonic.headless.server.rest;

import com.github.pagehelper.PageInfo;
import com.google.common.collect.Lists;
import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.SensitiveLevelEnum;
import com.tencent.supersonic.headless.api.pojo.DimValueMap;
import com.tencent.supersonic.headless.api.pojo.MetaFilter;
import com.tencent.supersonic.headless.api.pojo.request.DimValueAliasReq;
import com.tencent.supersonic.headless.api.pojo.request.DimensionReq;
import com.tencent.supersonic.headless.api.pojo.request.DimensionValueReq;
import com.tencent.supersonic.headless.api.pojo.request.MetaBatchReq;
import com.tencent.supersonic.headless.api.pojo.request.PageDimensionReq;
import com.tencent.supersonic.headless.api.pojo.response.DimensionResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticQueryResp;
import com.tencent.supersonic.headless.server.facade.service.SemanticLayerService;
import com.tencent.supersonic.headless.server.pojo.DimensionFilter;
import com.tencent.supersonic.headless.server.service.DimensionService;
import com.tencent.supersonic.headless.server.service.ModelService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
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

@RestController
@RequestMapping("/api/semantic/dimension")
public class DimensionController {

    @Autowired
    private DimensionService dimensionService;

    @Autowired
    private SemanticLayerService queryService;

    @Autowired
    private ModelService modelService;

    @Autowired
    private SemanticObjectPermissionChecker semanticObjectPermissionChecker;

    /**
     * 创建维度
     *
     * @param dimensionReq
     */
    @PostMapping("/createDimension")
    public DimensionResp createDimension(@RequestBody DimensionReq dimensionReq,
            HttpServletRequest request, HttpServletResponse response) throws Exception {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-3 语义层对象授权：维度无自有 admin 字段，创建挂所属 model 管理面
        requireModelAdminFace(user, dimensionReq.getModelId(), null, "Dimension");
        return dimensionService.createDimension(dimensionReq, user);
    }

    @PostMapping("/updateDimension")
    public Boolean updateDimension(@RequestBody DimensionReq dimensionReq,
            HttpServletRequest request, HttpServletResponse response) throws Exception {
        User user = UserHolder.findUser(request, response);
        requireDimensionAdmin(user, dimensionService.getDimension(dimensionReq.getId()));
        dimensionService.updateDimension(dimensionReq, user);
        return true;
    }

    @PostMapping("/updateDimension/alias/value")
    public Boolean updateDimValueAlias(@RequestBody DimValueAliasReq req,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireDimensionAdmin(user, dimensionService.getDimension(req.getId()));
        dimensionService.updateDimValueAlias(req, user);
        return true;
    }

    @PostMapping("/batchUpdateStatus")
    public Boolean batchUpdateStatus(@RequestBody MetaBatchReq metaBatchReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-3：批量写与单写同一越权面，逐维度校验
        requireDimensionBatchAdmin(user, metaBatchReq);
        dimensionService.batchUpdateStatus(metaBatchReq, user);
        return true;
    }

    @PostMapping("/batchUpdateSensitiveLevel")
    public Boolean batchUpdateSensitiveLevel(@RequestBody MetaBatchReq metaBatchReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireDimensionBatchAdmin(user, metaBatchReq);
        dimensionService.batchUpdateSensitiveLevel(metaBatchReq, user);
        return true;
    }

    @PostMapping("/mockDimensionAlias")
    public List<String> mockMetricAlias(@RequestBody DimensionReq dimensionReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return dimensionService.mockAlias(dimensionReq, "dimension", user);
    }

    @PostMapping("/mockDimensionDescription")
    public String mockDimensionDescription(@RequestBody DimensionReq dimensionReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return dimensionService.mockDimensionDescription(dimensionReq, user);
    }

    @PostMapping("/mockDimensionValuesAlias")
    public List<DimValueMap> mockDimensionValuesAlias(@RequestBody DimensionReq dimensionReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return dimensionService.mockDimensionValueAlias(dimensionReq, user);
    }

    @GetMapping("/getDimensionList/{modelId}")
    public List<DimensionResp> getDimension(@PathVariable("modelId") Long modelId) {
        DimensionFilter dimensionFilter = new DimensionFilter();
        dimensionFilter.setModelIds(Lists.newArrayList(modelId));
        return dimensionService.getDimensions(dimensionFilter);
    }

    @GetMapping("/getDimensionInModelCluster/{modelId}")
    public List<DimensionResp> getDimensionInModelCluster(@PathVariable("modelId") Long modelId) {
        return dimensionService.getDimensionInModelCluster(modelId);
    }

    @GetMapping("/{modelId}/{dimensionName}")
    public DimensionResp getDimensionDescByNameAndId(@PathVariable("modelId") Long modelId,
            @PathVariable("dimensionName") String dimensionBizName) {
        return dimensionService.getDimension(dimensionBizName, modelId);
    }

    @PostMapping("/queryDimension")
    public PageInfo<DimensionResp> queryDimension(@RequestBody PageDimensionReq pageDimensionReq) {
        return dimensionService.queryDimension(pageDimensionReq);
    }

    @PostMapping("/queryDimValue")
    public SemanticQueryResp queryDimValue(@RequestBody DimensionValueReq dimensionValueReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return queryService.queryDimensionValue(dimensionValueReq, user);
    }

    @DeleteMapping("deleteDimension/{id}")
    public Boolean deleteDimension(@PathVariable("id") Long id, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireDimensionAdmin(user, dimensionService.getDimension(id));
        dimensionService.deleteDimension(id, user);
        return true;
    }

    /** backend-fix-plan B3-3：维度无自有 admin 字段，挂所属 model 管理面，更新/删除保留维度
     * 创建人自有权限；dimension 不存在时保持原 not-found 行为。 */
    void requireDimensionAdmin(User user, DimensionResp dimension) {
        if (dimension == null) {
            return;
        }
        requireModelAdminFace(user, dimension.getModelId(), dimension.getCreatedBy(),
                "Dimension");
    }

    private void requireDimensionBatchAdmin(User user, MetaBatchReq metaBatchReq) {
        if (metaBatchReq.getIds() == null) {
            return;
        }
        for (Long id : metaBatchReq.getIds()) {
            requireDimensionAdmin(user, dimensionService.getDimension(id));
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

    @GetMapping("/getAllHighSensitiveDimension")
    public List<DimensionResp> getAllHighSensitiveDimension() {
        MetaFilter metaFilter = new MetaFilter();
        metaFilter.setSensitiveLevel(SensitiveLevelEnum.HIGH.getCode());
        return dimensionService.getDimensions(metaFilter);
    }
}
