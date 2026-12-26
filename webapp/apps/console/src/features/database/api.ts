// 数源连接管理 API（切片 p2-1；契约证据：openapi/openapi.json /api/semantic/database/*）。
import type { components } from '../../api/schema/openapi';
import { request } from '../../api/client';

export type DatabaseResp = components['schemas']['DatabaseResp'];

/** 全量列表（契约无分页/筛选参数；数据量小，筛选在页面层本地做）。 */
export function getDatabaseList(): Promise<DatabaseResp[]> {
  return request<DatabaseResp[]>('/api/semantic/database/getDatabaseList');
}

/** 删除连接（信封 data=boolean 表示成功与否；契约 DELETE /{id}）。 */
export function deleteDatabase(id: number): Promise<boolean> {
  return request<boolean>(`/api/semantic/database/${id}`, { method: 'DELETE' });
}
