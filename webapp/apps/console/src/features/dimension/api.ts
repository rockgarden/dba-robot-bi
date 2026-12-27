// 语义建模·维度 API(切片 p4b-3;契约证据:headless/server/rest/DimensionController.java
// 基路径 /api/semantic/dimension、字典配置 /api/semantic/knowledge/conf*、值列表
// /api/semantic/knowledge/dict/data。红线:维度真实业务名不进遥测/fixture 断言;
// mockDimensionAlias/mockDimensionDescription 是真 LLM 能力,真机验收只验按钮在场不真点;
// createDimension 不接——创建入口=无(legacy 列表按钮注释死代码+画布只读+mockup 无锚点,任务包签字点 2)。
import { request } from '../../api/client';

/** 维度行(契约 DimensionResp;编辑回填以整行为基线 spread 防覆盖 ext/dimValueMaps)。 */
export type DimensionRow = {
  id?: number;
  name?: string;
  bizName?: string;
  description?: string;
  sensitiveLevel?: number;
  status?: number;
  alias?: string;
  /** 维度类型(legacy type;合法值 categorical/time/partition_time,历史 primary_key 等回退 categorical)。 */
  type?: string;
  expr?: string;
  modelId?: number;
  domainId?: number;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
  ext?: Record<string, unknown>;
  dimValueMaps?: DimensionValueItem[];
} & Record<string, unknown>;

/** 维度值行(legacy IDimensionValueSettingItem;值列表与保存体共用)。 */
export type DimensionValueItem = {
  value?: string;
  bizName?: string;
  alias?: string[];
} & Record<string, unknown>;

/** 服务端分页响应(legacy {list,pageSize,pageNum,total})。 */
export type DimensionPageResp = {
  list?: DimensionRow[];
  pageSize?: number;
  pageNum?: number;
  total?: number;
} & Record<string, unknown>;

/** 维度列表(POST /dimension/queryDimension;服务端分页+key/敏感度筛选,modelId+modelIds 双键同 legacy)。 */
export function queryDimensionPage(body: {
  current: number;
  pageSize: number;
  key?: string;
  sensitiveLevel?: number;
  modelId?: number;
  modelIds?: number[];
}): Promise<DimensionPageResp> {
  return request<DimensionPageResp>('/api/semantic/dimension/queryDimension', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 维度详情回填(POST /dimension/queryDimension {ids:[id]} 取 list[0];legacy getDimensionList({ids}) 同端点)。 */
export async function getDimensionDetail(id: number): Promise<DimensionRow | null> {
  const resp = await request<DimensionPageResp>('/api/semantic/dimension/queryDimension', {
    method: 'POST',
    body: JSON.stringify({ current: 1, pageSize: 1, ids: [id] }),
  });
  return resp.list?.[0] ?? null;
}

/** 维度启停(单/批同端点 POST /dimension/batchUpdateStatus {ids,status})。 */
export function batchUpdateDimensionStatus(ids: number[], status: number): Promise<boolean> {
  return request<boolean>('/api/semantic/dimension/batchUpdateStatus', {
    method: 'POST',
    body: JSON.stringify({ ids, status }),
  });
}

/** 删除维度(DELETE /dimension/deleteDimension/{id};行内两步)。 */
export function deleteDimension(id: number): Promise<boolean> {
  return request<boolean>(`/api/semantic/dimension/deleteDimension/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** 批量敏感度(POST /dimension/batchUpdateSensitiveLevel {ids,sensitiveLevel})。 */
export function batchUpdateDimensionSensitiveLevel(
  ids: number[],
  sensitiveLevel: number,
): Promise<boolean> {
  return request<boolean>('/api/semantic/dimension/batchUpdateSensitiveLevel', {
    method: 'POST',
    body: JSON.stringify({ ids, sensitiveLevel }),
  });
}

/** 维度保存体(结构由 dimension-logic.buildDimensionSaveBody 构建,单测断言键集)。 */
export type DimensionSaveBody = Record<string, unknown>;

/** 更新维度(POST /dimension/updateDimension;legacy 即 POST 非 PUT)。 */
export function updateDimension(body: DimensionSaveBody): Promise<DimensionRow> {
  return request<DimensionRow>('/api/semantic/dimension/updateDimension', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** AI 别名生成(POST /dimension/mockDimensionAlias;编辑态,真 LLM)。 */
export function mockDimensionAlias(body: Record<string, unknown>): Promise<string> {
  return request<string>('/api/semantic/dimension/mockDimensionAlias', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** AI 描述生成(POST /dimension/mockDimensionDescription;真 LLM)。 */
export function mockDimensionDescription(body: Record<string, unknown>): Promise<string> {
  return request<string>('/api/semantic/dimension/mockDimensionDescription', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// ---- 维度值设置(签字点 1=A 最小可用:值列表+行内别名+黑白名单+导入开关;
// 裁掉导入任务管理组(knowledge/task/*)与过滤规则模态(ruleList),任务包 §3)----

/** 字典值列表响应(legacy getDictData data;list 行 value/bizName/alias)。 */
export type DictDataResp = {
  list?: DimensionValueItem[];
  total?: number;
} & Record<string, unknown>;

/** 字典值列表(POST /knowledge/dict/data {modelId,itemId,keyValue?,current,pageSize})。 */
export function getDictData(body: {
  modelId: number;
  itemId: number;
  keyValue?: string;
  current: number;
  pageSize: number;
}): Promise<DictDataResp> {
  return request<DictDataResp>('/api/semantic/knowledge/dict/data', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 行内别名保存(POST /dimension/updateDimension/alias/value {id,dimValueMaps:[行]}——逐行)。 */
export function updateDimensionAliasValue(body: {
  id: number;
  dimValueMaps: DimensionValueItem[];
}): Promise<boolean> {
  return request<boolean>('/api/semantic/dimension/updateDimension/alias/value', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 字典配置行(legacy searchKnowledgeConfigQuery data[0];config 消费 blackList/whiteList;
 * status 字符串枚举 'ONLINE'|'OFFLINE'|…)。 */
export type DictConfigRow = {
  id?: number;
  status?: string;
  config?: {
    blackList?: string[];
    whiteList?: string[];
  } & Record<string, unknown>;
} & Record<string, unknown>;

/** 字典配置查询(POST /knowledge/conf/query {type:'DIMENSION',itemId};无配置时空数组)。 */
export async function searchDictConfig(itemId: number): Promise<DictConfigRow | null> {
  const list = await request<DictConfigRow[]>('/api/semantic/knowledge/conf/query', {
    method: 'POST',
    body: JSON.stringify({ type: 'DIMENSION', itemId }),
  });
  return list?.[0] ?? null;
}

/** 首次开启导入(POST /knowledge/conf {type:'DIMENSION',itemId,status:'ONLINE'};legacy createDictConfig)。 */
export function createDictConfig(itemId: number): Promise<boolean> {
  return request<boolean>('/api/semantic/knowledge/conf', {
    method: 'POST',
    body: JSON.stringify({ type: 'DIMENSION', itemId, status: 'ONLINE' }),
  });
}

/**
 * 字典配置保存(PUT /knowledge/conf;黑白名单批量/导入开关共用——
 * 基线整行 spread+config patch+status,body 由 dimension-value-modal 构建以携带基线 config)。
 */
export function editDictConfig(body: Record<string, unknown>): Promise<boolean> {
  return request<boolean>('/api/semantic/knowledge/conf', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
