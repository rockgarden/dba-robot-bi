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

export type PermSummary = {
  /** true=全员公开(isOpen=1);false=指定范围。 */
  open: boolean;
  adminsCount: number;
  viewersCount: number;
};

/**
 * Ⓚ 权限摘要卡数据(任务包签字用例 3:公开|指定范围 n·n)。
 * isOpen 语义随旧版(1=公开);undefined 视作未公开(范围态兜底,由保存体显式传递)。
 */
export function buildPermSummary(
  isOpen: number | boolean | null | undefined,
  admins: string[] | null | undefined,
  viewers: string[] | null | undefined,
): PermSummary {
  return {
    open: isOpen === 1 || isOpen === true,
    adminsCount: admins?.length ?? 0,
    viewersCount: viewers?.length ?? 0,
  };
}

// ---------------------------------------------------------------------------
// 权限页签草稿(切片 p3-3;显式保存修正旧版 onValuesChange 自动保存缺陷,签字点 4)。
// ---------------------------------------------------------------------------

/** 权限页签草稿(全部非版本化;isMap 语义 1=公开)。 */
export type PermDraft = {
  admins: string[];
  adminOrgs: string[];
  viewers: string[];
  viewOrgs: string[];
  isOpen: number;
};

/** 服务端 Agent → 权限草稿(缺失数组归一为空数组)。 */
export function toPermDraft(agent: Agent): PermDraft {
  return {
    admins: agent.admins ? [...agent.admins] : [],
    adminOrgs: agent.adminOrgs ? [...agent.adminOrgs] : [],
    viewers: agent.viewers ? [...agent.viewers] : [],
    viewOrgs: agent.viewOrgs ? [...agent.viewOrgs] : [],
    isOpen: agent.isOpen ?? 0,
  };
}

/** 保存体:恰 {id,admins,adminOrgs,viewers,viewOrgs,isOpen};空数组显式传(签字点 4)。 */
export function buildPermPayload(id: number, draft: PermDraft): Record<string, unknown> {
  return {
    id,
    admins: draft.admins,
    adminOrgs: draft.adminOrgs,
    viewers: draft.viewers,
    viewOrgs: draft.viewOrgs,
    isOpen: draft.isOpen,
  };
}

/** 权限 dirty(顺序无关的集合语义;isOpen 数值比较)。 */
export function isPermDirty(baseline: PermDraft, current: PermDraft): boolean {
  const sameSet = (a: string[], b: string[]) =>
    a.length === b.length && new Set(a).size === new Set(b).size && a.every((name) => b.includes(name));
  return (
    baseline.isOpen !== current.isOpen ||
    !sameSet(baseline.admins, current.admins) ||
    !sameSet(baseline.adminOrgs, current.adminOrgs) ||
    !sameSet(baseline.viewers, current.viewers) ||
    !sameSet(baseline.viewOrgs, current.viewOrgs)
  );
}
