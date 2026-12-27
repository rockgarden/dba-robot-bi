// 助理管理 API(切片 p3-1;契约证据:openapi/openapi.json /api/chat/agent/*、
// /api/chat/model/getModelAppList、/api/auth/user/getCurrentUser)。
// 红线:Agent/ChatApp 结构不含密钥字段,无脱敏面;prompt 内容不进本切片 UI/遥测/fixture
// (新建场景模板 prompt 一律置空,P3-2 场景编辑才是 prompt 消费方——任务包 §2 安全注记)。
import type { components } from '../../api/schema/openapi';
import { request } from '../../api/client';

export type Agent = components['schemas']['Agent'];
export type ChatApp = components['schemas']['ChatApp'];
export type VisualConfig = components['schemas']['VisualConfig'];
export type User = components['schemas']['User'];

/**
 * getModelAppList 契约为弱类型(嵌套 additionalProperties:object,任务包 §0.b-1),
 * 按后端 ModelAppConfig 结构收窄;prompt 仅在新建合并时被置空,不读取不渲染。
 */
export type ModelAppConfig = {
  name?: string;
  description?: string;
  enable?: boolean;
  prompt?: string;
};

/** 列表(GET getAgentList;data=Agent[],后端默认 VIEWER 过滤,含派生 promptProfile/debugEnabled)。 */
export function getAgentList(): Promise<Agent[]> {
  return request<Agent[]>('/api/chat/agent/getAgentList');
}

/**
 * 新建(POST /api/chat/agent;body 含 chatAppConfig/toolConfig/visualConfig,
 * 后端自动生成 v1 初始版本 AgentServiceImpl.java:119-124,返回带 id/configVersion)。
 */
export function createAgent(body: Agent): Promise<Agent> {
  return request<Agent>('/api/chat/agent', { method: 'POST', body: JSON.stringify(body) });
}

/**
 * 非版本化字段保存/启停(POST updateNonVersionedFields;patch 语义:null 字段跳过,
 * AgentServiceImpl.java:147-211;不持久化 promptProfile;带 requireAdmin,非 admin 403)。
 */
export function updateAgentNonVersionedFields(body: Partial<Agent>): Promise<boolean> {
  return request<boolean>('/api/chat/agent/updateNonVersionedFields', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * 删除(DELETE /api/chat/agent/{id};后端级联 versions+chatAppConfig,不含记忆——
 * 确认文案如实告知;暂无权限校验,后端整改挂账,任务包 §0.b-4)。
 */
export function deleteAgent(id: number): Promise<boolean> {
  return request<boolean>(`/api/chat/agent/${id}`, { method: 'DELETE' });
}

/** 场景模板(GET getModelAppList;新建时合并,本切片不消费 prompt 字段)。 */
export function getModelAppList(): Promise<Record<string, ModelAppConfig>> {
  return request<Record<string, ModelAppConfig>>('/api/chat/model/getModelAppList');
}

/** 当前用户(GET getCurrentUser;权限启发式输入,superAdmin 语义见 permission.ts)。 */
export function getCurrentUser(): Promise<User> {
  return request<User>('/api/auth/user/getCurrentUser');
}
