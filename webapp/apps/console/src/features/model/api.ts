// 语义建模·模型目录与向导 API(切片 p4b-1;契约证据:headless/server/rest/ModelController.java
// 基路径 /api/semantic/model、ViewInfoController /api/semantic/viewInfo、
// ModelRelaController?——modelRela 挂 /api/semantic/modelRela、database 组 /api/semantic/database。
// ModelReq{name,bizName,databaseId,domainId,filterSql,modelDetail{queryType,tableQuery,sqlQuery,
// sqlVariables,fields},tagObjectId}(extends SchemaItem);StatusEnum 1|2|3 与 P4a-1 勘误一致。
// 红线:模型/字段真实业务名不进遥测/fixture 断言;smartFillFields/mockModelDescription 是真 LLM
// 能力(ModelController.java:78/47),真机验收只验按钮在场不真点。
import { request } from '../../api/client';
import type { DatabaseResp, SqlExecuteReq, SemanticQueryResp } from '../database/api';

/** 模型行(契约 ModelResp;编辑回填以整行为基线)。 */
export type ModelRow = {
  id?: number;
  name?: string;
  bizName?: string;
  description?: string;
  status?: number;
  domainId?: number;
  databaseId?: number;
  databaseName?: string;
  primaryKey?: string;
  filterSql?: string;
  tagObjectId?: number;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
  modelDetail?: ModelDetail;
} & Record<string, unknown>;

/** modelDetail(编辑向导按 queryType 分流:table_query 快速/sql_query 脚本)。 */
export type ModelDetail = {
  queryType?: 'table_query' | 'sql_query';
  tableQuery?: string;
  sqlQuery?: string;
  sqlVariables?: SqlParamItem[];
  fields?: ModelDetailField[];
  identifiers?: ModelIdentifier[];
} & Record<string, unknown>;

/** SQL 变量(SqlParams;legacy ISqlParamsItem 消费键)。 */
export type SqlParamItem = {
  name?: string;
  type?: string;
  value?: string;
} & Record<string, unknown>;

/** modelDetail.fields 行(编辑态字段清单,含智能填充产物)。 */
export type ModelDetailField = {
  fieldName: string;
  dataType: string;
  name?: string;
  bizName?: string;
  comment?: string;
  type?: string;
  agg?: string;
  dateFormat?: string;
  timeGranularity?: string;
  alias?: string;
  isCreateDimension?: number;
  isCreateMetric?: number;
  nameSource?: string;
} & Record<string, unknown>;

/** 模型主键标识(modelRela join 字段选项源)。 */
export type ModelIdentifier = {
  bizName?: string;
  name?: string;
  type?: string;
} & Record<string, unknown>;

/** 模型列表(GET /api/semantic/model/getModelList/{domainId};legacy 客户端 name 过滤)。 */
export function getModelList(domainId: number): Promise<ModelRow[]> {
  return request<ModelRow[]>(`/api/semantic/model/getModelList/${encodeURIComponent(domainId)}`);
}

/** 模型详情(GET /api/semantic/model/getModel/{id};编辑向导与详情骨架基线)。 */
export function getModel(id: number): Promise<ModelRow> {
  return request<ModelRow>(`/api/semantic/model/getModel/${encodeURIComponent(id)}`);
}

/** 模型保存体(结构由 model-logic.buildModelSaveBody 恰键构建,单测断言键集)。 */
export type ModelSaveBody = Record<string, unknown>;

/** 新建模型(POST /api/semantic/model/createModel;返回 boolean——id 由列表刷新带出)。 */
export function createModel(body: ModelSaveBody): Promise<boolean> {
  return request<boolean>('/api/semantic/model/createModel', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 更新模型(POST /api/semantic/model/updateModel;注意 legacy 即 POST 非 PUT)。 */
export function updateModel(body: ModelSaveBody): Promise<boolean> {
  return request<boolean>('/api/semantic/model/updateModel', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 模型启停(单/批同端点 POST /model/batchUpdateStatus {ids, status})。 */
export function batchUpdateModelStatus(ids: number[], status: number): Promise<boolean> {
  return request<boolean>('/api/semantic/model/batchUpdateStatus', {
    method: 'POST',
    body: JSON.stringify({ ids, status }),
  });
}

/** 删除模型(DELETE /api/semantic/model/deleteModel/{modelId})。 */
export function deleteModel(modelId: number): Promise<boolean> {
  return request<boolean>(`/api/semantic/model/deleteModel/${encodeURIComponent(modelId)}`, {
    method: 'DELETE',
  });
}

/** AI 字段名填充(POST /model/smartFillFields;真 LLM,fillNames 等开关在 body)。 */
export function smartFillModelFields(body: Record<string, unknown>): Promise<SmartFillResp> {
  return request<SmartFillResp>('/api/semantic/model/smartFillFields', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export type SmartFillResp = {
  fields?: (ModelDetailField & { rawComment?: string })[];
} & Record<string, unknown>;

/** AI 模型描述生成(POST /model/mockModelDescription;名带 mock 系历史遗留,真 LLM)。 */
export function mockModelDescription(body: Record<string, unknown>): Promise<string> {
  return request<string>('/api/semantic/model/mockModelDescription', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 删字段影响预检(POST /model/getUnAvailableItem;返回受影响指标/维度)。 */
export function getUnAvailableItem(body: {
  modelId?: number;
  fields: string[];
}): Promise<UnAvailableItem> {
  return request<UnAvailableItem>('/api/semantic/model/getUnAvailableItem', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export type UnAvailableItem = {
  metricResps?: { id?: number; name?: string; bizName?: string }[];
  dimensionResps?: { id?: number; name?: string; bizName?: string }[];
} & Record<string, unknown>;

// ---- 字段来源(快速模式选表 / SQL 模式执行;端点组与 P2 database 同 /api/semantic/database)----

/** 库表级联:Catalogs(GET /database/getCatalogs?id=)。 */
export function getCatalogs(dbId: number): Promise<string[]> {
  return request<string[]>(`/api/semantic/database/getCatalogs?id=${encodeURIComponent(dbId)}`);
}

/** 库表级联:DbNames(GET /database/getDbNames?id=&catalog=)。 */
export function getDbNames(dbId: number, catalog: string): Promise<string[]> {
  return request<string[]>(
    `/api/semantic/database/getDbNames?id=${encodeURIComponent(dbId)}&catalog=${encodeURIComponent(catalog)}`,
  );
}

/** 库表级联:Tables(GET /database/getTables?databaseId=&catalog=&db=)。 */
export function getTables(databaseId: number, catalog: string, dbName: string): Promise<string[]> {
  return request<string[]>(
    `/api/semantic/database/getTables?databaseId=${encodeURIComponent(databaseId)}&catalog=${encodeURIComponent(catalog)}&db=${encodeURIComponent(dbName)}`,
  );
}

/** 表列(GET /database/getColumnsByName;向导快速模式字段源)。 */
export function getTableColumns(
  databaseId: number,
  catalog: string,
  dbName: string,
  tableName: string,
): Promise<TableColumn[]> {
  return request<TableColumn[]>(
    `/api/semantic/database/getColumnsByName?databaseId=${encodeURIComponent(databaseId)}&catalog=${encodeURIComponent(catalog)}&db=${encodeURIComponent(dbName)}&table=${encodeURIComponent(tableName)}`,
  );
}

/** 表列行(legacy IExecuteSqlColumn 消费键 nameEn/type)。 */
export type TableColumn = { nameEn?: string; type?: string } & Record<string, unknown>;

/** 执行 SQL 取结果列(POST /database/executeSql;SQL 模式字段源,P2 契约 SqlExecuteReq)。 */
export function executeSqlForColumns(body: SqlExecuteReq): Promise<SemanticQueryResp> {
  return request<SemanticQueryResp>('/api/semantic/database/executeSql', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 数据库连接列表(向导快速模式 databaseId 下拉;复用 P2 域 api)。 */
export function listDatabases(): Promise<DatabaseResp[]> {
  return request<DatabaseResp[]>('/api/semantic/database/getDatabaseList');
}

// ---- 语义画布(viewInfo 读 + modelRela CRUD;写端点 viewInfo 不接——只读画布无布局变更,
// legacy 快照为视觉几何记录,新形态边=modelRela 结构化数据直渲染,见任务包 §9 注记)----

/** 画布树数据项(GET /viewInfo/getDomainSchemaRela/{domainId} 行)。 */
export type DomainSchemaRelaItem = {
  model?: ModelRow;
  dimensions?: { id?: number; name?: string; bizName?: string }[];
  metrics?: { id?: number; name?: string; bizName?: string }[];
} & Record<string, unknown>;

/** 域画布树数据(GET /api/semantic/viewInfo/getDomainSchemaRela/{domainId})。 */
export function getDomainSchemaRela(domainId: number): Promise<DomainSchemaRelaItem[]> {
  return request<DomainSchemaRelaItem[]>(
    `/api/semantic/viewInfo/getDomainSchemaRela/${encodeURIComponent(domainId)}`,
  );
}

/** 画布边快照行(GET /viewInfo/getViewInfoList/{domainId};legacy 存量兼容渲染)。 */
export type ViewInfoRow = {
  id?: number;
  domainId?: number;
  type?: string;
  config?: string;
} & Record<string, unknown>;

/** 域画布边快照列表(GET /api/semantic/viewInfo/getViewInfoList/{domainId})。 */
export function getViewInfoList(domainId: number): Promise<ViewInfoRow[]> {
  return request<ViewInfoRow[]>(
    `/api/semantic/viewInfo/getViewInfoList/${encodeURIComponent(domainId)}`,
  );
}

/** 模型关系行(契约 ModelRela;joinConditions 消费 leftField/rightField/operator)。 */
export type ModelRelaRow = {
  id?: number;
  domainId?: number;
  fromModelId?: number;
  toModelId?: number;
  joinType?: string;
  joinConditions?: { leftField?: string; rightField?: string; operator?: string }[];
} & Record<string, unknown>;

/** 模型关系列表(GET /api/semantic/modelRela/list?domainId;画布 join 边真源)。 */
export function getModelRelaList(domainId: number): Promise<ModelRelaRow[]> {
  return request<ModelRelaRow[]>(
    `/api/semantic/modelRela/list?domainId=${encodeURIComponent(domainId)}`,
  );
}

/** 新建/更新模型关系(POST|PUT /api/semantic/modelRela;id 有无定方法)。 */
export function saveModelRela(body: ModelRelaRow): Promise<boolean> {
  return request<boolean>('/api/semantic/modelRela', {
    method: body.id != null ? 'PUT' : 'POST',
    body: JSON.stringify(body),
  });
}

/** 删除模型关系(DELETE /api/semantic/modelRela/{id})。 */
export function deleteModelRela(id: number): Promise<boolean> {
  return request<boolean>(`/api/semantic/modelRela/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---- 模型权限组(切片 p4b-3;AUTH_API_BASE_URL=/api/auth/(legacy config.ts:22),
// 四接口 legacy service.ts:236-262 getGroupAuthInfo/createGroupAuth/updateGroupAuth/removeGroupAuth)----

/** 权限组行(legacy queryGroup data;authRules[0] 消费 dimensions/metrics bizName 数组)。 */
export type AuthGroupRow = {
  groupId?: number;
  modelId?: number;
  name?: string;
  authorizedUsers?: string[];
  authorizedDepartmentIds?: string[];
  /** 行权限 SQL 表达式(legacy 数组包裹单条)。 */
  dimensionFilters?: string[];
  dimensionFilterDescription?: string;
  authRules?: (
    {
      dimensions?: string[];
      metrics?: string[];
    } & Record<string, unknown>
  )[];
} & Record<string, unknown>;

/** 权限组列表(GET /api/auth/queryGroup?modelId=;legacy method GET params)。 */
export function queryGroupList(modelId: number): Promise<AuthGroupRow[]> {
  return request<AuthGroupRow[]>(
    `/api/auth/queryGroup?modelId=${encodeURIComponent(modelId)}`,
  );
}

/** 权限组保存体(结构由 permission-tab 构建;create|update 按 groupId)。 */
export type AuthGroupSaveBody = Record<string, unknown>;

/** 新建权限组(POST /api/auth/createGroup)。 */
export function createGroupAuth(body: AuthGroupSaveBody): Promise<boolean> {
  return request<boolean>('/api/auth/createGroup', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 更新权限组(POST /api/auth/updateGroup)。 */
export function updateGroupAuth(body: AuthGroupSaveBody): Promise<boolean> {
  return request<boolean>('/api/auth/updateGroup', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 删除权限组(POST /api/auth/removeGroup {modelId,groupId})。 */
export function removeGroupAuth(body: { modelId: number; groupId: number }): Promise<boolean> {
  return request<boolean>('/api/auth/removeGroup', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
