package com.tencent.supersonic.auth.api.authentication.utils;

import com.tencent.supersonic.auth.api.authentication.service.UserStrategy;
import com.tencent.supersonic.common.config.SystemConfig;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.common.service.SystemConfigService;
import com.tencent.supersonic.common.util.ContextUtils;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.util.CollectionUtils;

public final class UserHolder {

    private static UserStrategy REPO;

    public static synchronized void setStrategy(UserStrategy strategy) {
        REPO = strategy;
    }

    public static User findUser(HttpServletRequest request, HttpServletResponse response) {
        User user = REPO.findUser(request, response);
        return getUser(user);
    }

    public static User findUser(String token, String appKey) {
        User user = REPO.findUser(token, appKey);
        return getUser(user);
    }

    /** 登录校验统一入口(backend-fix-plan B1 总原则 3):findUser 无 token 返回 visit 用户而非
     * null,user==null 判断拦不住匿名——写入口一律走这里,未登录统一抛 AccessException(401)。 */
    public static void requireRealUser(User user) {
        if (user == null || user.isVisitUser()) {
            throw new AccessException("请先登录");
        }
    }

    /** 超管校验(backend-fix-plan B1-4):isSuperAdmin 由 SystemConfig.admins 驱动,
     * admins 变更已剥离出通用保存,普通用户无法自助进入该名单。 */
    public static void requireSuperAdmin(User user) {
        requireRealUser(user);
        if (!user.isSuperAdmin()) {
            throw new InvalidPermissionException("需要超级管理员权限");
        }
    }

    private static User getUser(User user) {
        SystemConfigService sysParameterService = ContextUtils.getBean(SystemConfigService.class);
        SystemConfig systemConfig = sysParameterService.getSystemConfig();
        if (!CollectionUtils.isEmpty(systemConfig.getAdmins())
                && systemConfig.getAdmins().contains(user.getName())) {
            user.setIsAdmin(1);
        }
        return user;
    }
}
