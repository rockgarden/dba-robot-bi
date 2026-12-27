// 主题域目录纯逻辑(切片 p4a-1;不依赖 React/网络,单测覆盖):
// 平铺建树、树搜索过滤、保存体白名单(域恰四键/权限恰十键/术语恰五键)、
// 别名逗号拆拼、数据集客户端筛选。契约证据见 api.ts 头注。
import type { DataSetRow, DomainRow, DomainUpdateBody, TermRow } from './api';

/** 数据集状态(legacy enum.ts StatusEnum:ONLINE=1/OFFLINE=2/DELETED=3)。 */
export const DATA_SET_STATUS_ONLINE = 1;
export const DATA_SET_STATUS_OFFLINE = 2;

/** 树节点(平铺按 parentId 建两级;后端无更深层级假设,children 递归兼容)。 */
export type DomainTreeNode = { row: DomainRow; children: DomainTreeNode[] };

const byIdAsc = (a: DomainRow, b: DomainRow) => (a.id ?? 0) - (b.id ?? 0);

/** 平铺建树:parentId 为空或 0 视为顶层,其余挂到对应 id 下(孤儿节点按顶层兜底)。 */
export function buildDomainTree(rows: DomainRow[]): DomainTreeNode[] {
  const tops = rows.filter((row) => row.parentId == null || row.parentId === 0).sort(byIdAsc);
  const build = (row: DomainRow): DomainTreeNode => ({
    row,
    children: rows
      .filter((child) => child.parentId != null && child.parentId !== 0 && child.parentId === row.id)
      .sort(byIdAsc)
      .map(build),
  });
  // 孤儿子域(parentId 指向不存在域)按顶层兜底,避免节点凭空消失
  const knownIds = new Set(rows.map((row) => row.id));
  const orphans = rows.filter(
    (row) => row.parentId != null && row.parentId !== 0 && !knownIds.has(row.parentId),
  );
  return [...tops, ...orphans.sort(byIdAsc)].map(build);
}

/** 树搜索:命中自身保留整棵子树(antd 搜索语义);否则仅保留命中路径。 */
export function filterDomainTree(nodes: DomainTreeNode[], keyword: string): DomainTreeNode[] {
  const key = keyword.trim().toLowerCase();
  if (!key) {
    return nodes;
  }
  const match = (row: DomainRow) =>
    `${row.name ?? ''}${row.bizName ?? ''}`.toLowerCase().includes(key);
  const walk = (node: DomainTreeNode): DomainTreeNode | null => {
    const children = node.children
      .map(walk)
      .filter((child): child is DomainTreeNode => child !== null);
    const selfMatch = match(node.row);
    if (!selfMatch && children.length === 0) {
      return null;
    }
    return { row: node.row, children: selfMatch ? node.children : children };
  };
  return nodes.map(walk).filter((node): node is DomainTreeNode => node !== null);
}

/** 新建体白名单(恰四键;parentId=0 顶层)。 */
export type DomainCreateDraft = {
  name: string;
  bizName: string;
  description: string;
  parentId: number;
};

export function domainSaveBody(draft: DomainCreateDraft): DomainCreateDraft {
  return {
    name: draft.name.trim(),
    bizName: draft.bizName.trim(),
    description: draft.description.trim(),
    parentId: draft.parentId ?? 0,
  };
}

/** 校验(name/bizName 均必填——legacy DomainInfoForm 双 required;入参仅需两字段)。 */
export function validateDomainDraft(draft: { name: string; bizName: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.name.trim()) {
    errors.name = 'required';
  }
  if (!draft.bizName.trim()) {
    errors.bizName = 'required';
  }
  return errors;
}

/** 权限草稿(DomainReq 内联权限字段的 UI 投影)。 */
export type DomainPermDraft = {
  isOpen: number;
  admins: string[];
  adminOrgs: string[];
  viewers: string[];
  viewOrgs: string[];
};

/** 行→权限草稿(数组恒新实例,isOpen 归一 0|1)。 */
export function permDraftFromRow(row: DomainRow): DomainPermDraft {
  return {
    isOpen: row.isOpen === 1 ? 1 : 0,
    admins: [...(row.admins ?? [])],
    adminOrgs: [...(row.adminOrgs ?? [])],
    viewers: [...(row.viewers ?? [])],
    viewOrgs: [...(row.viewOrgs ?? [])],
  };
}

/**
 * 权限保存体白名单(恰十键:id+SchemaItem 三键+parentId+权限五字段)。
 * updateDomain 为整对象覆盖,权限保存必须带全基础字段以免清空名称/描述。
 */
export function permissionBody(row: DomainRow, draft: DomainPermDraft): DomainUpdateBody {
  return {
    id: row.id,
    name: row.name ?? '',
    bizName: row.bizName ?? '',
    description: row.description ?? '',
    parentId: row.parentId ?? 0,
    isOpen: draft.isOpen === 1 ? 1 : 0,
    admins: draft.admins,
    adminOrgs: draft.adminOrgs,
    viewers: draft.viewers,
    viewOrgs: draft.viewOrgs,
  };
}

/** 权限 dirty 判定(草稿与行基线逐键比较,数组按序)。 */
export function permissionDiffers(row: DomainRow, draft: DomainPermDraft): boolean {
  const base = permDraftFromRow(row);
  return (
    base.isOpen !== draft.isOpen ||
    base.admins.join('\u0001') !== draft.admins.join('\u0001') ||
    base.adminOrgs.join('\u0001') !== draft.adminOrgs.join('\u0001') ||
    base.viewers.join('\u0001') !== draft.viewers.join('\u0001') ||
    base.viewOrgs.join('\u0001') !== draft.viewOrgs.join('\u0001')
  );
}

/** 别名输入→数组:全/半角逗号拆分、去空白、去重、保序。 */
export function parseAliasInput(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[,，]/)) {
    const value = part.trim();
    if (value && !out.includes(value)) {
      out.push(value);
    }
  }
  return out;
}

/** 别名数组→输入回填(逗号拼接)。 */
export function aliasToText(alias: string[] | undefined): string {
  return (alias ?? []).join(',');
}

/** 术语保存体白名单(恰五键;relatedMetrics/relateDimensions 旧版 UI 未暴露,不写)。 */
export function termSaveBody(
  row: { id?: number; domainId?: number },
  draft: { name: string; aliasText: string; description: string },
): { id?: number; domainId: number; name: string; description: string; alias: string[] } {
  const body = {
    domainId: row.domainId ?? 0,
    name: draft.name.trim(),
    description: draft.description.trim(),
    alias: parseAliasInput(draft.aliasText),
  };
  return row.id == null ? body : { ...body, id: row.id };
}

/** 校验术语草稿(name 必填)。 */
export function validateTermDraft(draft: { name: string }): Record<string, string> {
  return draft.name.trim() ? {} : { name: 'required' };
}

/** 数据集筛选(keyword 命中 name/bizName/alias/description;status ''|'1'|'2')。 */
export function filterDataSets(
  rows: DataSetRow[],
  keyword: string,
  status: string,
): DataSetRow[] {
  const key = keyword.trim().toLowerCase();
  return rows.filter((row) => {
    if (status && String(row.status ?? '') !== status) {
      return false;
    }
    if (!key) {
      return true;
    }
    return `${row.name ?? ''}${row.bizName ?? ''}${row.alias ?? ''}${row.description ?? ''}`
      .toLowerCase()
      .includes(key);
  });
}

/** 启停体(整对象回传+status 翻转;legacy DataSetTable 同语义)。 */
export function dataSetWithStatus(row: DataSetRow, status: number): DataSetRow {
  return { ...row, status };
}

/** 数据集行是否可切换启停(DELETED=3 终态不再操作)。 */
export function isToggleable(row: DataSetRow): boolean {
  return row.status === DATA_SET_STATUS_ONLINE || row.status === DATA_SET_STATUS_OFFLINE;
}

/** 术语列表客户端去重勾选全集(勾选基于 id,新保存行即时纳入)。 */
export function collectTermIds(rows: TermRow[]): number[] {
  return rows.map((row) => row.id).filter((id): id is number => id != null);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 与旧版 dayjs YYYY-MM-DD HH:mm 对齐(P2/P3-4 同款实现,feature 内自治不跨引)。 */
export function formatUpdatedAt(value: string | number | null | undefined): string {
  if (value === undefined || value === null || value === '') {
    return '-';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 数据集状态→i18n 键尾(online/offline;DELETED=3 等未知态返回空串)。 */
export function dataSetStatusKey(status: number | undefined): '' | 'online' | 'offline' {
  if (status === DATA_SET_STATUS_ONLINE) {
    return 'online';
  }
  if (status === DATA_SET_STATUS_OFFLINE) {
    return 'offline';
  }
  return '';
}
