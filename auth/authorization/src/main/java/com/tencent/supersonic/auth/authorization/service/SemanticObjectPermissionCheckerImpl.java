package com.tencent.supersonic.auth.authorization.service;

import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Set;

/**
 * backend-fix-plan B3-3 语义层对象最小授权矩阵实现。
 * 拒绝时抛 ResponseStatusException(FORBIDDEN)，由 launchers/common
 * RestExceptionHandler 映射为统一 envelope code:403（HTTP 仍 200）。
 */
@Service
@Slf4j
public class SemanticObjectPermissionCheckerImpl implements SemanticObjectPermissionChecker {

    private final UserService userService;

    public SemanticObjectPermissionCheckerImpl(UserService userService) {
        this.userService = userService;
    }

    @Override
    public void requireAdmin(User user, String createdBy, List<String> admins,
            List<String> adminOrgs, String objectDesc) {
        String message = objectDesc + " admin permission required";
        if (user == null || !StringUtils.hasText(user.getName())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, message);
        }
        if (user.isSuperAdmin()) {
            return;
        }
        if (StringUtils.hasText(createdBy) && user.getName().equals(createdBy)) {
            return;
        }
        if (!CollectionUtils.isEmpty(admins) && admins.contains(user.getName())) {
            return;
        }
        if (!CollectionUtils.isEmpty(adminOrgs)) {
            Set<String> orgIds = userService.getUserAllOrgId(user.getName());
            if (!CollectionUtils.isEmpty(orgIds)
                    && orgIds.stream().anyMatch(adminOrgs::contains)) {
                return;
            }
        }
        log.warn("semantic object admin check failed: user={}, objectDesc={}, createdBy={}",
                user.getName(), objectDesc, createdBy);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }
}
