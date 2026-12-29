// 跨业务域共享的身份与组织查询端点（从 features/agent/api 下沉，消除跨 feature 深引）。
import type { components } from '../../api/schema/openapi';
import { request } from './client';

export type User = components['schemas']['User'];

export type UserItem = {
  id?: number;
  name?: string;
  displayName?: string;
  email?: string;
};

export type Organization = {
  id?: number | string;
  name?: string;
  fullName?: string;
  subOrganizations?: Organization[];
};

/** 当前登录用户（GET /api/auth/user/getCurrentUser）。 */
export function getCurrentUser(): Promise<User> {
  return request<User>('/api/auth/user/getCurrentUser');
}

/** 人员列表（GET /api/auth/user/getUserList）。 */
export function getUserList(): Promise<UserItem[]> {
  return request<UserItem[]>('/api/auth/user/getUserList');
}

/** 组织树（GET /api/auth/user/getOrganizationTree）。 */
export function getOrganizationTree(): Promise<Organization[]> {
  return request<Organization[]>('/api/auth/user/getOrganizationTree');
}
