package com.tencent.supersonic.auth.api.authorization.service;

import com.tencent.supersonic.common.pojo.User;

import java.util.List;

/**
 * backend-fix-plan B3-3 语义层对象最小授权矩阵：
 * superAdmin ∨ createdBy ∨ admins ∋ user ∨ adminOrgs ∩ 用户组织。
 * 语义对齐 AgentVersionPermissionServiceImpl（chat 侧）与
 * DomainServiceImpl.checkAdminPermission（语义层既有 admin 语义）。
 * 实现见 auth/authorization 模块 SemanticObjectPermissionCheckerImpl。
 */
public interface SemanticObjectPermissionChecker {

    /**
     * 校验用户是否具备对象管理权限，不通过抛 ResponseStatusException(FORBIDDEN)。
     *
     * @param createdBy  对象创建人（子对象可传其自有 createdBy，父对象托管创建可传 null）
     * @param admins     对象管理员名单（无自有 admin 字段的对象传所属父对象 admins，
     *                   父对象 createdBy 需由调用方并入该名单）
     * @param adminOrgs  对象管理员组织名单
     * @param objectDesc 403 文案用的对象类型名，如 "Domain"
     */
    void requireAdmin(User user, String createdBy, List<String> admins, List<String> adminOrgs,
            String objectDesc);
}
