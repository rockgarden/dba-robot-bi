// 壳账户域端点(切片 p5-2;legacy 真源 services/user.ts+SemanticModel/service.ts:673)。
// auth 组=user 列表/注册/更新/删除/改密/令牌组;semantic 组=我的数据。
import { request } from '../../shared/api/client';
import type { components } from '../../api/schema/openapi';

/** 用户项(legacy services/user.ts UserItem;lastLogin 毫秒时间戳可缺)。 */
export type UserItem = {
  id: number;
  name: string;
  password?: string;
  displayName?: string;
  email?: string;
  isAdmin?: number;
  lastLogin?: string;
};

/** 访问令牌项(getUserTokens 行;token 全量返回,渲染侧脱敏)。 */
export type UserTokenItem = {
  id: number;
  name?: string;
  token?: string;
  expireDate?: string;
  createDate?: string;
};

/** 我的数据项(legacy MyDataModal IMyDataItem;GET myDataList 行)。 */
export type MyDataItem = {
  id: number;
  name: string;
  bizName: string;
  description?: string;
  domainId: number;
  domainName?: string;
  authorized: boolean;
  adminPermission: boolean;
  createdBy?: string;
};

/** 用户列表(可选 name 模糊过滤,后端过滤;前端分页 10)。 */
export function getUserList(params?: { name?: string }): Promise<UserItem[]> {
  const query = params?.name ? `?name=${encodeURIComponent(params.name)}` : '';
  return request<UserItem[]>(`/api/auth/user/getUserList${query}`);
}

/** 新增用户(POST register;password 须前端 legacy ECB 密文——shell/crypto.ts)。 */
export function addUser(body: {
  name: string;
  password: string;
  displayName?: string;
  email?: string;
}): Promise<boolean> {
  return request<boolean>('/api/auth/user/register', {
    method: 'POST',
    body,
  });
}

/** 编辑用户(name disabled 传值仍带;isAdmin 仅编辑态)。 */
export function updateUser(body: {
  id: number;
  name: string;
  displayName?: string;
  email?: string;
  isAdmin?: number;
}): Promise<boolean> {
  return request<boolean>('/api/auth/user/updateUser', {
    method: 'POST',
    body,
  });
}

/** 删除用户(DELETE delete/{id};isSelf 禁用由 UI 门控)。 */
export function deleteUser(id: number): Promise<boolean> {
  return request<boolean>(`/api/auth/user/delete/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** 修改密码(POST resetPassword;体键=password=旧密码密文,newPassword=新密码密文——legacy changePassword 包装)。 */
export function resetPassword(body: { newPassword: string; password: string }): Promise<boolean> {
  return request<boolean>('/api/auth/user/resetPassword', {
    method: 'POST',
    body,
  });
}

/** 令牌列表(GET getUserTokens)。 */
export function getUserTokens(): Promise<UserTokenItem[]> {
  return request<UserTokenItem[]>('/api/auth/user/getUserTokens');
}

/** 生成令牌(POST generateToken;expireTime=毫秒差——legacy new Date(expireDate)-now;返回含明文 token 的创建项仅展示一次)。 */
export function generateToken(body: { expireTime: number; name: string }): Promise<UserTokenItem | boolean> {
  return request<UserTokenItem | boolean>('/api/auth/user/generateToken', {
    method: 'POST',
    body,
  });
}

/** 删除令牌(POST deleteUserToken?tokenId=;legacy 即 POST 带 query)。 */
export function deleteUserToken(tokenId: number): Promise<boolean> {
  return request<boolean>(`/api/auth/user/deleteUserToken?tokenId=${encodeURIComponent(tokenId)}`, {
    method: 'POST',
  });
}

/** 我的数据(GET /api/semantic/dataSet/myDataList)。 */
export function getMyDataList(): Promise<MyDataItem[]> {
  return request<MyDataItem[]>('/api/semantic/dataSet/myDataList');
}

/** 会话用户类型复用(agent 域已迁 getCurrentUser;壳只读 superAdmin/name)。 */
export type ShellUser = components['schemas']['User'];
