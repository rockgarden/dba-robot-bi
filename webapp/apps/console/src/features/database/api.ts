// 数源连接管理 API(切片 p2-1/p2-2;契约证据:openapi/openapi.json /api/semantic/database/*)。
import type { components } from '../../api/schema/openapi';
import { request } from '../../api/client';

export type DatabaseResp = components['schemas']['DatabaseResp'];
export type DatabaseReq = components['schemas']['DatabaseReq'];
export type DatabaseParameter = components['schemas']['DatabaseParameter'];
export type SqlExecuteReq = components['schemas']['SqlExecuteReq'];
export type SemanticQueryResp = components['schemas']['SemanticQueryResp'];

/** 全量列表(契约无分页/筛选参数;数据量小,筛选在页面层本地做)。 */
export function getDatabaseList(): Promise<DatabaseResp[]> {
  return request<DatabaseResp[]>('/api/semantic/database/getDatabaseList');
}

/** 删除连接(信封 data=boolean 表示成功与否;契约 DELETE /{id})。 */
export function deleteDatabase(id: number): Promise<boolean> {
  return request<boolean>(`/api/semantic/database/${id}`, { method: 'DELETE' });
}

/** 连接详情(GET /{id};data 含 password 密文——红线:不渲染、不解密,仅留空保原时回传)。 */
export function getDatabaseDetail(id: number): Promise<DatabaseResp> {
  return request<DatabaseResp>(`/api/semantic/database/${id}`);
}

/** 按类型分组的动态表单参数(后端 Map<type, DatabaseParameter[]>)。 */
export function getDatabaseParameters(): Promise<Record<string, DatabaseParameter[]>> {
  return request<Record<string, DatabaseParameter[]>>(
    '/api/semantic/database/getDatabaseParameters',
  );
}

/** 连接测试(data=boolean;失败时信封 code!=200 抛 ApiError)。 */
export function testConnect(body: DatabaseReq): Promise<boolean> {
  return request<boolean>('/api/semantic/database/testConnect', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 新建/更新同端点(后端语义见任务包 §0.b:更新无留空回退,config 整体覆盖)。 */
export function saveDatabase(body: DatabaseReq): Promise<DatabaseResp> {
  return request<DatabaseResp>('/api/semantic/database/createOrUpdateDatabase', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** SQL 查询(executeSql;SqlExecuteReq id+sql 必填)。 */
export function executeSql(body: SqlExecuteReq): Promise<SemanticQueryResp> {
  return request<SemanticQueryResp>('/api/semantic/database/executeSql', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export type DatabaseUserOption = {
  id?: number;
  name?: string;
  displayName?: string;
};

/** 候选用户列表（供管理员/使用者胶囊点选器使用；接口未挂载或鉴权受限时优雅降级为空列表）。 */
export async function getDatabaseCandidateUsers(): Promise<DatabaseUserOption[]> {
  try {
    const data = await request<DatabaseUserOption[]>('/api/auth/user/getUserList');
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
