// 插件管理 API(切片 p3-4;契约证据:chat/server/rest/PluginController.java 基路径
// /api/chat/plugin、PluginServiceImpl.java query 筛选语义(pattern 为内存 OR 双搜、
// dataSet 逗号串 like)、ChatPlugin.java 字段、build/ParamOption.java 与
// build/PluginParseConfig.java 消费端、ChatConfigController.getDataSetSchema 直接返回
// DataSetSchema{dimensions})。
// 红线:插件 config/parseModeConfig/url 只进编辑台 DOM 与保存请求体,不进遥测/fixture 断言;
// 后端挂账本切片不改:query 的 authCheck 空壳、DELETE 无鉴权且不级联 agent toolConfig。
import { request } from '../../api/client';

// 数据集树与「默认 -1」语义复用 P3-3 契约(同 /api/chat/conf/* 源)。
export type { DataSetTreeNode } from '../agent/api';
export { getDomainDataSetTree } from '../agent/api';

/** 插件行(契约 ChatPlugin extends RecordInfo;config/parseModeConfig 为 JSON 串,解析在 plugin-logic)。 */
export type PluginRow = {
  id?: number;
  type?: string;
  dataSetList?: number[];
  pattern?: string;
  parseMode?: string;
  parseModeConfig?: string;
  name?: string;
  config?: string;
  comment?: string;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
};

/** 查询筛选体(PluginQueryReq 六键中 UI 消费四;后端 name like/pattern OR/type·parseMode eq/dataSet like)。 */
export type PluginQueryFilter = {
  /** 搜索词:发 pattern 字段——后端 pattern 筛选自带 pattern OR name 双搜语义(PluginServiceImpl:113-119)。 */
  pattern?: string;
  type?: string;
  parseMode?: string;
  /** 数据集筛选(修正旧版从未生效的 model 死参;后端为逗号串 like,粗糙语义挂账)。 */
  dataSet?: string;
};

/**
 * 插件列表(POST /api/chat/plugin/query;body 仅携带非空筛选,全空为 {};
 * 后端按 name 升序返回全行)。
 */
export function getPluginList(filter: PluginQueryFilter = {}): Promise<PluginRow[]> {
  const body: Record<string, string> = {};
  for (const [key, value] of Object.entries(filter)) {
    if (typeof value === 'string' && value !== '') {
      body[key] = value;
    }
  }
  return request<PluginRow[]>('/api/chat/plugin/query', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 消费侧投影(agent 工具页签仅消费 id+name;全行类型的子集)。 */
export type PluginOption = { id?: number; name?: string };

/** 保存体(POST/PUT 恰八键;config/parseModeConfig 为 plugin-logic 序列化的 JSON 串)。 */
export type PluginSaveBody = {
  id?: number;
  name: string;
  type: string;
  parseMode: string;
  pattern: string;
  dataSetList: number[];
  config: string;
  parseModeConfig: string;
};

/** 新建(POST /api/chat/plugin;后端置 createdBy/createdAt/updatedBy/updatedAt)。 */
export function createPlugin(body: PluginSaveBody): Promise<boolean> {
  return request<boolean>('/api/chat/plugin', { method: 'POST', body: JSON.stringify(body) });
}

/** 编辑(PUT /api/chat/plugin;后端整对象覆盖,置 updatedBy/updatedAt)。 */
export function updatePlugin(body: PluginSaveBody): Promise<boolean> {
  return request<boolean>('/api/chat/plugin', { method: 'PUT', body: JSON.stringify(body) });
}

/**
 * 删除(DELETE /api/chat/plugin/{id};后端仅清 embedding 召回样例,不级联 agent
 * toolConfig 悬空引用——确认文案如实告知,后端整改挂账)。
 */
export function deletePlugin(id: number): Promise<boolean> {
  return request<boolean>(`/api/chat/plugin/${id}`, { method: 'DELETE' });
}

/** 维度项(getDataSetSchema 返回 DataSetSchema.dimensions=Set<SchemaElement>,UI 消费 id+name)。 */
export type DataSetDimension = { id?: number; name?: string; bizName?: string };

/** 数据集维度(GET /api/chat/conf/getDataSetSchema/{id};SEMANTIC 参数维度联动源)。 */
export function getDataSetSchema(dataSetId: number): Promise<{ dimensions?: DataSetDimension[] }> {
  return request<{ dimensions?: DataSetDimension[] }>(
    `/api/chat/conf/getDataSetSchema/${encodeURIComponent(dataSetId)}`,
  );
}
