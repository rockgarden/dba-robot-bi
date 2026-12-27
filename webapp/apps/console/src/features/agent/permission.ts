// 助理行级编辑权限启发式(签字采纳:任务包 §0.b-7)。
// 后端 checkAdminPermission(AgentServiceImpl.java:558-576)= superadmin/createdBy/admins/adminOrgs;
// 前端不做 org 匹配(adminOrgs 数据不可得),启发式只看 superadmin/createdBy/admins,
// 不一致时由后端 403 兜底真实呈现(不隐藏失败)。
import type { Agent, User } from './api';

export type CurrentUserLike = Pick<User, 'name' | 'superAdmin'>;

/** 当前用户是否可编辑该助理(superadmin 恒可;创建人或 admins 成员可)。 */
export function canEditAgent(agent: Agent, user: CurrentUserLike | null | undefined): boolean {
  if (!user?.name) {
    return false;
  }
  if (user.superAdmin === true) {
    return true;
  }
  if (agent.createdBy === user.name) {
    return true;
  }
  return agent.admins?.includes(user.name) ?? false;
}
