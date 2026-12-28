package com.tencent.supersonic.auth.authorization.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.auth.api.authorization.pojo.AuthGroup;
import com.tencent.supersonic.auth.api.authorization.pojo.ModelAdminInfo;
import com.tencent.supersonic.auth.api.authorization.request.QueryAuthResReq;
import com.tencent.supersonic.auth.api.authorization.response.AuthorizedResourceResp;
import com.tencent.supersonic.auth.api.authorization.service.AuthService;
import com.tencent.supersonic.auth.api.authorization.service.ModelAdminInfoResolver;
import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;

@RestController
@RequestMapping("/api/auth")
@Slf4j
public class AuthController {

    private final AuthService authService;
    private final ModelAdminInfoResolver modelAdminInfoResolver;
    private final SemanticObjectPermissionChecker semanticObjectPermissionChecker;

    public AuthController(AuthService authService,
            ModelAdminInfoResolver modelAdminInfoResolver,
            SemanticObjectPermissionChecker semanticObjectPermissionChecker) {
        this.authService = authService;
        this.modelAdminInfoResolver = modelAdminInfoResolver;
        this.semanticObjectPermissionChecker = semanticObjectPermissionChecker;
    }

    @GetMapping("/queryGroup")
    public List<AuthGroup> queryAuthGroup(@RequestParam("modelId") String modelId,
            @RequestParam(value = "groupId", required = false) Integer groupId) {
        return authService.queryAuthGroups(modelId, groupId);
    }

    /** 新建权限组 */
    @PostMapping("/createGroup")
    public void newAuthGroup(@RequestBody AuthGroup group, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireAuthGroupAdmin(user, group);
        group.setGroupId(null);
        authService.addOrUpdateAuthGroup(group);
    }

    @PostMapping("/removeGroup")
    public void removeAuthGroup(@RequestBody AuthGroup group, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireAuthGroupAdmin(user, group);
        authService.removeAuthGroup(group);
    }

    /**
     * 更新权限组
     *
     * @param group
     */
    @PostMapping("/updateGroup")
    public void updateAuthGroup(@RequestBody AuthGroup group, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireAuthGroupAdmin(user, group);
        if (group.getGroupId() == null || group.getGroupId() == 0) {
            throw new RuntimeException("groupId is empty");
        }
        authService.addOrUpdateAuthGroup(group);
    }

    /**
     * 查询有权限访问的受限资源id
     *
     * @param req
     * @return
     */
    @PostMapping("/queryAuthorizedRes")
    public AuthorizedResourceResp queryAuthorizedResources(@RequestBody QueryAuthResReq req,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return authService.queryAuthorizedResources(req, user);
    }

    /** backend-fix-plan B3-3 S3：权限组无自有 admin 字段，挂所属 model 管理面（model.admins ∪
     * model.createdBy，adminOrgs 由 checker 与用户组织求交）；model 悬空时仅 superAdmin。 */
    void requireAuthGroupAdmin(User user, AuthGroup group) {
        ModelAdminInfo info = group.getModelId() == null ? null
                : modelAdminInfoResolver.getModelAdminInfo(group.getModelId());
        List<String> admins = new ArrayList<>();
        List<String> adminOrgs = new ArrayList<>();
        if (info != null) {
            if (info.getAdmins() != null) {
                admins.addAll(info.getAdmins());
            }
            if (StringUtils.hasText(info.getCreatedBy())
                    && !admins.contains(info.getCreatedBy())) {
                admins.add(info.getCreatedBy());
            }
            if (info.getAdminOrgs() != null) {
                adminOrgs.addAll(info.getAdminOrgs());
            }
        }
        semanticObjectPermissionChecker.requireAdmin(user, null, admins, adminOrgs, "AuthGroup");
    }
}
