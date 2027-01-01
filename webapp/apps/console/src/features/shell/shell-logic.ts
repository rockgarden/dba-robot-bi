// 壳与账户模态纯逻辑(切片 p5-2;legacy 真源 AvatarDropdown/UserManagement/AccessTokensModal/MyDataModal)。
import type { MessageKey } from '../../shared/i18n';
import type { MyDataItem, UserItem } from './api';

/** 导航项(mockup Global Top Toolbar 七项;P5-3 起 system 项放开,非超管由壳层隐藏)。 */
export type ShellNavItem = {
  key: string;
  labelKey: MessageKey;
  href: string;
  enabled: boolean;
  /** 高亮前缀(缺省用 href)。 */
  matchPrefix?: string;
};

export const SHELL_NAV_ITEMS: ShellNavItem[] = [
  { key: 'agent', labelKey: 'shell.nav.agent', href: '/agent', enabled: true },
  { key: 'plugin', labelKey: 'shell.nav.plugin', href: '/plugin', enabled: true },
  { key: 'model', labelKey: 'shell.nav.model', href: '/model', enabled: true },
  { key: 'metric', labelKey: 'shell.nav.metric', href: '/metric', enabled: true },
  // 智能问答入口已移除:系统主要面向数据工程师,/chat 路由保留供助理对话入口直达
  { key: 'database', labelKey: 'shell.nav.database', href: '/database', enabled: true },
  { key: 'llm', labelKey: 'shell.nav.llm', href: '/llm', enabled: true },
  { key: 'system', labelKey: 'shell.nav.system', href: '/system', enabled: true },
];

/** 当前导航项:路径前缀最长匹配(/model/metric 命中语义建模而非指标管理——前缀含段边界)。 */
export function activeNavKey(pathname: string): string | null {
  let best: { key: string; len: number } | null = null;
  for (const item of SHELL_NAV_ITEMS) {
    const prefix = item.matchPrefix ?? item.href;
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      if (!best || prefix.length > best.len) {
        best = { key: item.key, len: prefix.length };
      }
    }
  }
  return best?.key ?? null;
}

/** /chat 全页对话路由:壳层据此隐藏 Copilot 悬浮球(全页已是完整对话入口,悬浮球属重复入口)。 */
export function isChatPagePath(pathname: string): boolean {
  return pathname === '/chat' || pathname.startsWith('/chat/');
}

/** 目标用户是否当前登录者:优先 id 精确匹配,兜底用户名(legacy UserManagement.isSelf)。 */
export function isSelf(record: UserItem, current: { id?: number; name?: string } | null): boolean {
  if (!current) {
    return false;
  }
  if (current.id != null) {
    return record.id === current.id;
  }
  const name = current.name ?? '';
  return Boolean(name) && record.name === name;
}

/** 令牌 expireTime=过期日零点与当前毫秒差(legacy new Date(expireDate)-now);过期日为负也如实下发。 */
export function buildExpireTime(expireDate: string, now: Date = new Date()): number {
  return new Date(`${expireDate}T00:00:00`).getTime() - now.getTime();
}

/** 密码规则(legacy 两处 Form rules:6-10 字符;两次一致由调用方比对)。 */
export function validatePasswordRule(password: string): string | null {
  if (password.length < 6 || password.length > 10) {
    return 'password.length';
  }
  return null;
}

export function isSamePassword(a: string, b: string): boolean {
  return a.length > 0 && a === b;
}

/** 简单邮箱形态(legacy Form rule type:'email' 等价收窄)。 */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** 令牌脱敏(legacy AccessTokensModal render:前 5+********+后 5;短串全掩)。 */
export function maskToken(token: string | undefined): string {
  const raw = token ?? '';
  if (raw.length <= 10) {
    return '*'.repeat(raw.length);
  }
  return `${raw.slice(0, 5)}********${raw.slice(-5)}`;
}

export type MyDataAuthFilter = 'all' | 'authorized' | 'unauthorized';
export type MyDataAdminFilter = 'all' | 'admin' | 'viewer';

/** 我的数据过滤(legacy MyDataModal filteredList:keyword 双字段+授权态+身份)。 */
export function filterMyData(
  list: MyDataItem[],
  keyword: string,
  authFilter: MyDataAuthFilter,
  adminFilter: MyDataAdminFilter,
): MyDataItem[] {
  let result = list;
  const kw = keyword.trim().toLowerCase();
  if (kw) {
    result = result.filter(
      (item) =>
        (item.name ?? '').toLowerCase().includes(kw) ||
        (item.bizName ?? '').toLowerCase().includes(kw),
    );
  }
  if (authFilter === 'authorized') {
    result = result.filter((item) => item.authorized);
  } else if (authFilter === 'unauthorized') {
    result = result.filter((item) => !item.authorized);
  }
  if (adminFilter === 'admin') {
    result = result.filter((item) => item.adminPermission);
  } else if (adminFilter === 'viewer') {
    result = result.filter((item) => !item.adminPermission);
  }
  return result;
}

/** 按主题域分组(legacy groupedList:domainName 空归「未分类」,保序)。 */
export function groupMyData(list: MyDataItem[]): [string, MyDataItem[]][] {
  const groups = new Map<string, MyDataItem[]>();
  for (const item of list) {
    const key = item.domainName || '未分类';
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key)?.push(item);
  }
  return [...groups.entries()];
}

/** 用户管理表单体(新增五键;编辑恰六键 name disabled 仍传——legacy UserModal handleOk)。 */
export function buildUserSaveBody(args: {
  editing: UserItem | null;
  name: string;
  password: string;
  displayName: string;
  email: string;
  isAdmin: 0 | 1;
}): Record<string, unknown> {
  const { editing, name, password, displayName, email, isAdmin } = args;
  if (editing) {
    return {
      id: editing.id,
      name,
      displayName: displayName || undefined,
      email: email || undefined,
      isAdmin,
    };
  }
  return {
    name,
    password,
    displayName: displayName || undefined,
    email: email || undefined,
  };
}
