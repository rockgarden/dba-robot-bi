package com.tencent.supersonic.headless.server.rest;

import com.google.common.collect.Lists;
import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AuthType;
import com.tencent.supersonic.headless.api.pojo.ModelSchema;
import com.tencent.supersonic.headless.api.pojo.request.FieldRemovedReq;
import com.tencent.supersonic.headless.api.pojo.request.MetaBatchReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelBuildReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelDescReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelSmartFillReq;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelSmartFillResp;
import com.tencent.supersonic.headless.api.pojo.response.UnAvailableItemResp;
import com.tencent.supersonic.headless.server.pojo.ModelFilter;
import com.tencent.supersonic.headless.server.service.DomainService;
import com.tencent.supersonic.headless.server.service.ModelService;
import com.tencent.supersonic.headless.server.utils.DatabaseConverter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/semantic/model")
public class ModelController {

    private ModelService modelService;
    private DomainService domainService;
    private SemanticObjectPermissionChecker semanticObjectPermissionChecker;

    public ModelController(ModelService modelService, DomainService domainService,
            SemanticObjectPermissionChecker semanticObjectPermissionChecker) {
        this.modelService = modelService;
        this.domainService = domainService;
        this.semanticObjectPermissionChecker = semanticObjectPermissionChecker;
    }

    @PostMapping("/mockModelDescription")
    public String mockModelDescription(@RequestBody ModelDescReq req, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return modelService.mockModelDescription(req, user);
    }

    @PostMapping("/createModel")
    public Boolean createModel(@RequestBody ModelReq modelReq, HttpServletRequest request,
            HttpServletResponse response) throws Exception {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-3 语义层对象授权：创建挂所属 domain 管理面
        requireDomainAdminFace(user, modelReq.getDomainId());
        modelService.createModel(modelReq, user);
        return true;
    }

    @PostMapping("/createModelBatch")
    public Boolean createModelBatch(@RequestBody ModelBuildReq modelBuildReq,
            HttpServletRequest request, HttpServletResponse response) throws Exception {
        User user = UserHolder.findUser(request, response);
        requireDomainAdminFace(user, modelBuildReq.getDomainId());
        modelService.createModel(modelBuildReq, user);
        return true;
    }

    @PostMapping("/updateModel")
    public Boolean updateModel(@RequestBody ModelReq modelReq, HttpServletRequest request,
            HttpServletResponse response) throws Exception {
        User user = UserHolder.findUser(request, response);
        requireModelObjectAdmin(user, modelService.getModel(modelReq.getId()));
        modelService.updateModel(modelReq, user);
        return true;
    }

    @PostMapping("/smartFillFields")
    public ModelSmartFillResp smartFillFields(@RequestBody ModelSmartFillReq req,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return modelService.smartFillFields(req, user);
    }

    @DeleteMapping("/deleteModel/{modelId}")
    public Boolean deleteModel(@PathVariable("modelId") Long modelId, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireModelObjectAdmin(user, modelService.getModel(modelId));
        modelService.deleteModel(modelId, user);
        return true;
    }

    @GetMapping("/getModelList/{domainId}")
    public List<ModelResp> getModelList(@PathVariable("domainId") Long domainId,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return modelService.getModelListWithAuth(user, domainId, AuthType.ADMIN);
    }

    @GetMapping("/getModel/{id}")
    public ModelResp getModel(@PathVariable("id") Long id) {
        return modelService.getModel(id);
    }

    @GetMapping("/getModelListByIds/{modelIds}")
    public List<ModelResp> getModelListByIds(@PathVariable("modelIds") String modelIds) {
        List<Long> ids = Arrays.stream(modelIds.split(",")).map(Long::parseLong)
                .collect(Collectors.toList());
        ModelFilter modelFilter = new ModelFilter();
        modelFilter.setIds(ids);
        return modelService.getModelList(modelFilter);
    }

    @GetMapping("/getAllModelByDomainId")
    public List<ModelResp> getAllModelByDomainId(@RequestParam("domainId") Long domainId) {
        return modelService.getAllModelByDomainIds(Lists.newArrayList(domainId));
    }

    @GetMapping("/getModelDatabase/{modelId}")
    public DatabaseResp getModelDatabase(@PathVariable("modelId") Long modelId,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B1-5(审计 #5):第四出口补对象权限(getDatabaseByModelId 内
        // getDatabase(id,user))+password 脱敏,与 P2 三出口同款
        return DatabaseConverter.maskPassword(modelService.getDatabaseByModelId(modelId, user));
    }

    @PostMapping("/batchUpdateStatus")
    public Boolean batchUpdateStatus(@RequestBody MetaBatchReq metaBatchReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-3：批量状态写与单写同一越权面，逐模型校验
        if (metaBatchReq.getIds() != null) {
            for (Long id : metaBatchReq.getIds()) {
                requireModelObjectAdmin(user, modelService.getModel(id));
            }
        }
        modelService.batchUpdateStatus(metaBatchReq, user);
        return true;
    }

    /** backend-fix-plan B3-3 语义层对象授权（最小矩阵）。model 不存在时保持原 not-found 行为。 */
    void requireModelObjectAdmin(User user, ModelResp model) {
        if (model == null) {
            return;
        }
        semanticObjectPermissionChecker.requireAdmin(user, model.getCreatedBy(),
                model.getAdmins(), model.getAdminOrgs(), "Model");
    }

    /** 父对象托管：domain.admins ∪ domain.createdBy（产品既有语义创建人等价管理员，
     * 见 DomainServiceImpl.checkAdminPermission），adminOrgs 由 checker 与用户组织求交。 */
    void requireDomainAdminFace(User user, Long domainId) {
        DomainResp domain = domainService.getDomain(domainId);
        if (domain == null) {
            return;
        }
        List<String> admins = domain.getAdmins() == null
                ? new ArrayList<>() : new ArrayList<>(domain.getAdmins());
        if (StringUtils.hasText(domain.getCreatedBy()) && !admins.contains(domain.getCreatedBy())) {
            admins.add(domain.getCreatedBy());
        }
        semanticObjectPermissionChecker.requireAdmin(user, null, admins,
                domain.getAdminOrgs(), "Domain");
    }

    @PostMapping("/getUnAvailableItem")
    public UnAvailableItemResp getUnAvailableItem(@RequestBody FieldRemovedReq fieldRemovedReq) {
        return modelService.getUnAvailableItem(fieldRemovedReq);
    }

    @PostMapping("/buildModelSchema")
    public Map<String, ModelSchema> buildModelSchema(@RequestBody ModelBuildReq modelBuildReq)
            throws SQLException {
        return modelService.buildModelSchema(modelBuildReq);
    }
}
