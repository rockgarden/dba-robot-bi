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

// ---- 数据集编辑台(P4a-2;契约:DataSetReq 整对象覆盖,保存体=GET 行基线 spread+可编辑键)----

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const asNumberArray = (value: unknown): number[] =>
  Array.isArray(value) ? value.filter((item): item is number => typeof item === 'number') : [];

/** 关联模型字段配置(契约 DataSetModelConfig:id=模型 id;编辑器从不写 includesAll,GET 存量透传)。 */
export type DataSetModelConfig = {
  id: number;
  includesAll: boolean;
  metrics: number[];
  dimensions: number[];
};

/** 查询设置草稿(真实载体=queryConfig.aggregateTypeDefaultConfig;摸底 §0-8)。 */
export type AggregateDraft = { timeMode: string; unit: number; period: string; limit: number };

/** 编辑台草稿(admins=责任人;lock=ext.manualDescription 描述锁定)。 */
export type DataSetEditorDraft = {
  name: string;
  bizName: string;
  description: string;
  admins: string[];
  aggregate: AggregateDraft;
  lock: boolean;
  configs: DataSetModelConfig[];
};

/** 行→configs 归一(剔除无 id 项;数组新实例)。 */
export function configsFromRow(row: DataSetRow): DataSetModelConfig[] {
  const detail = asRecord(row.dataSetDetail);
  const raw = Array.isArray(detail.dataSetModelConfigs) ? detail.dataSetModelConfigs : [];
  return raw
    .map((item) => {
      const record = asRecord(item);
      const id = record.id;
      return {
        id: typeof id === 'number' ? id : -1,
        includesAll: record.includesAll === true,
        metrics: asNumberArray(record.metrics),
        dimensions: asNumberArray(record.dimensions),
      };
    })
    .filter((item) => item.id >= 0);
}

const AGG_DEFAULTS: AggregateDraft = { timeMode: 'RECENT', unit: 7, period: 'DAY', limit: 2000 };

/** 行→查询设置草稿(aggregateTypeDefaultConfig.timeDefaultConfig;缺省用后端默认 RECENT/7/DAY)。 */
export function aggregateFromRow(row: DataSetRow): AggregateDraft {
  const queryConfig = asRecord(row.queryConfig);
  const agg = asRecord(queryConfig.aggregateTypeDefaultConfig);
  const time = asRecord(agg.timeDefaultConfig);
  const unit = typeof time.unit === 'number' ? time.unit : AGG_DEFAULTS.unit;
  const limit = typeof agg.limit === 'number' ? agg.limit : AGG_DEFAULTS.limit;
  return {
    timeMode: typeof time.timeMode === 'string' && time.timeMode ? time.timeMode : AGG_DEFAULTS.timeMode,
    unit,
    period: typeof time.period === 'string' && time.period ? time.period : AGG_DEFAULTS.period,
    limit,
  };
}

/** 描述锁定初值(dataSetDetail.ext.manualDescription;legacy ManualCorrectionLock 同键)。 */
export function lockFromRow(row: DataSetRow): boolean {
  const detail = asRecord(row.dataSetDetail);
  return asRecord(detail.ext).manualDescription === true;
}

/** 行→编辑台草稿基线。 */
export function editorDraftFromRow(row: DataSetRow): DataSetEditorDraft {
  return {
    name: row.name ?? '',
    bizName: row.bizName ?? '',
    description: row.description ?? '',
    admins: [...(Array.isArray(row.admins) ? row.admins.filter((a): a is string => typeof a === 'string') : [])],
    aggregate: aggregateFromRow(row),
    lock: lockFromRow(row),
    configs: configsFromRow(row),
  };
}

/** 空草稿(create 模式;查询设置给后端默认,configs 空)。 */
export function emptyEditorDraft(): DataSetEditorDraft {
  return {
    name: '',
    bizName: '',
    description: '',
    admins: [],
    aggregate: { ...AGG_DEFAULTS },
    lock: false,
    configs: [],
  };
}

/** 校验编辑台草稿(name/bizName 双必填,legacy DatasetCreateForm 同)。 */
export function validateDataSetEditorDraft(draft: { name: string; bizName: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.name.trim()) {
    errors.name = 'required';
  }
  if (!draft.bizName.trim()) {
    errors.bizName = 'required';
  }
  return errors;
}

/** configs 归一输出(恰四键,includesAll 布尔化;顺序保持)。 */
function normalizeConfigs(configs: DataSetModelConfig[]): DataSetModelConfig[] {
  return configs.map((config) => ({
    id: config.id,
    includesAll: config.includesAll === true,
    metrics: [...config.metrics],
    dimensions: [...config.dimensions],
  }));
}

/**
 * 保存体(GET 行基线 spread+可编辑键——整对象覆盖防清空:
 * dataSetDetail.ext/alias/sensitiveLevel/queryConfig.detailTypeDefaultConfig/includesAll 原样透传;
 * ext.manualDescription 写当前锁定态)。
 */
export function buildDataSetSaveBody(base: DataSetRow, draft: DataSetEditorDraft): DataSetRow {
  const queryConfig = asRecord(base.queryConfig);
  const detail = asRecord(base.dataSetDetail);
  return {
    ...base,
    name: draft.name.trim(),
    bizName: draft.bizName.trim(),
    description: draft.description.trim(),
    admins: draft.admins,
    dataSetDetail: {
      ...detail,
      ext: { ...asRecord(detail.ext), manualDescription: draft.lock === true },
      dataSetModelConfigs: normalizeConfigs(draft.configs),
    },
    queryConfig: {
      ...queryConfig,
      aggregateTypeDefaultConfig: {
        ...asRecord(queryConfig.aggregateTypeDefaultConfig),
        timeDefaultConfig: {
          ...asRecord(asRecord(queryConfig.aggregateTypeDefaultConfig).timeDefaultConfig),
          timeMode: draft.aggregate.timeMode,
          unit: draft.aggregate.unit,
          period: draft.aggregate.period,
        },
        limit: draft.aggregate.limit,
      },
    },
  };
}

/** 智能填充请求体(契约 DataSetDescMockReq:name/bizName/description/dataSetDetail——不带行基线)。 */
export function buildMockDescBody(
  draft: Pick<DataSetEditorDraft, 'name' | 'bizName' | 'description' | 'configs'>,
): Record<string, unknown> {
  return {
    name: draft.name.trim(),
    bizName: draft.bizName.trim(),
    description: draft.description.trim(),
    dataSetDetail: { dataSetModelConfigs: normalizeConfigs(draft.configs) },
  };
}

/** configs 签名(dirty 比较用;顺序敏感——与后端数组语义一致)。 */
export function configsSignature(configs: DataSetModelConfig[]): string {
  return configs
    .map(
      (config) =>
        `${config.id}:${config.includesAll ? 1 : 0}:${config.metrics.join(',')}|${config.dimensions.join(',')}`,
    )
    .join(';');
}

/** 编辑台 dirty(草稿 vs 行基线逐键)。 */
export function editorDiffers(base: DataSetRow, draft: DataSetEditorDraft): boolean {
  const baseline = editorDraftFromRow(base);
  return (
    baseline.name !== draft.name ||
    baseline.bizName !== draft.bizName ||
    baseline.description !== draft.description ||
    baseline.admins.join('\u0001') !== draft.admins.join('\u0001') ||
    baseline.lock !== draft.lock ||
    baseline.aggregate.timeMode !== draft.aggregate.timeMode ||
    baseline.aggregate.unit !== draft.aggregate.unit ||
    baseline.aggregate.period !== draft.aggregate.period ||
    baseline.aggregate.limit !== draft.aggregate.limit ||
    configsSignature(baseline.configs) !== configsSignature(draft.configs)
  );
}

/** 勾选/取消字段:维护按模型键 configs(无则插序尾;取消后空组剔除)。 */
export function toggleField(
  configs: DataSetModelConfig[],
  modelId: number,
  fieldId: number,
  kind: 'metrics' | 'dimensions',
  checked: boolean,
): DataSetModelConfig[] {
  const next = configs.map((config) => ({ ...config }));
  let entry = next.find((config) => config.id === modelId);
  if (!entry) {
    if (!checked) {
      return next;
    }
    entry = { id: modelId, includesAll: false, metrics: [], dimensions: [] };
    next.push(entry);
  }
  const list = [...entry[kind]];
  const index = list.indexOf(fieldId);
  if (checked && index < 0) {
    list.push(fieldId);
  }
  if (!checked && index >= 0) {
    list.splice(index, 1);
  }
  entry[kind] = list;
  return next.filter(
    (config) => config.metrics.length > 0 || config.dimensions.length > 0 || config.includesAll,
  );
}
