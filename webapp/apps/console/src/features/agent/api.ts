// 助理管理 API(切片 p3-1/p3-2;契约证据:openapi/openapi.json /api/chat/agent/*、
// /api/chat/agent/versions*、/api/chat/model/getModelAppList、/api/chat/model/json、
// /api/auth/user/getCurrentUser)。
// 红线:Agent/ChatApp 结构不含密钥字段,无脱敏面;prompt 内容只进编辑器 DOM 与保存请求体,
// 不进遥测/fixture(任务包 p3-2 §2 安全注记);LLM 下拉走 /json 脱敏源(p2-3 定案)。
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

// ---------------------------------------------------------------------------
// 版本闭环(切片 p3-2;契约 AgentVersionDO/AgentVersionCreateReq/AgentVersionDiffResp/
// FieldDiff;五接口全部 requireAdmin,非 admin 403——任务包 p3-2 §0.b-9 只读降级)。
// ---------------------------------------------------------------------------

/** 版本行(GET /versions;status: active=生效中,其余为候选/历史快照)。 */
export type AgentVersion = {
  id?: number;
  agentId?: number;
  version?: number;
  status?: string;
  snapshot?: string;
  remark?: string;
  contentHash?: string;
  createdBy?: string;
  createdAt?: string;
  /** 后端 contentHash 去重命中标志(true=与已有版本完全一致,未新建)。 */
  created?: boolean;
};

/** 版本快照(versionDetail 返回的 Map→前端类型化;整包三字段)。 */
export type AgentVersionSnapshot = {
  promptProfile?: string;
  toolConfig?: string;
  chatAppConfig?: Record<string, unknown>;
};

export type AgentVersionDetail = {
  version: AgentVersion;
  snapshot: AgentVersionSnapshot;
  diff: Record<string, unknown>;
};

/** 版本 diff 字段对(before/after 为任意 JSON;渲染经 formatDiffValue 归一)。 */
export type FieldDiff = { before?: unknown; after?: unknown };

export type AgentVersionDiff = {
  agentId?: number;
  baseVersion?: number;
  targetVersion?: number;
  baseRemark?: string;
  targetRemark?: string;
  hasChanges?: boolean;
  promptProfileDiff?: FieldDiff;
  toolConfigDiff?: FieldDiff;
  chatAppDiffs?: Record<string, Record<string, FieldDiff>>;
};

/** 版本列表(GET /versions?agentId)。 */
export function listAgentVersions(agentId: number): Promise<AgentVersion[]> {
  return request<AgentVersion[]>(`/api/chat/agent/versions?agentId=${encodeURIComponent(agentId)}`);
}

/** 版本详情(GET /versionDetail?agentId&version;快照 Map 由 AgentVersionSnapshot 类型化)。 */
export function getAgentVersionDetail(
  agentId: number,
  version: number,
): Promise<AgentVersionDetail> {
  return request<AgentVersionDetail>(
    `/api/chat/agent/versionDetail?agentId=${encodeURIComponent(agentId)}&version=${encodeURIComponent(version)}`,
  );
}

/** 版本 diff(GET /versions/diff?agentId&baseVersion&targetVersion)。 */
export function diffAgentVersions(
  agentId: number,
  baseVersion: number,
  targetVersion: number,
): Promise<AgentVersionDiff> {
  return request<AgentVersionDiff>(
    `/api/chat/agent/versions/diff?agentId=${encodeURIComponent(agentId)}&baseVersion=${encodeURIComponent(baseVersion)}&targetVersion=${encodeURIComponent(targetVersion)}`,
  );
}

/** 整包版本保存体(POST /versions;AgentVersionCreateReq)。 */
export type AgentVersionCreateBody = {
  agentId: number;
  promptProfile?: string;
  toolConfig?: string;
  chatAppConfig?: Record<string, unknown>;
  remark?: string;
  activate?: boolean;
};

/**
 * 存候选/保存并生效(POST /versions;body=AgentVersionCreateReq 整包快照,
 * activate 决定是否立即生效;contentHash 去重命中时 data.created=true 且不复增版本号——
 * AgentVersionServiceImpl.java:156-163;并发创建 409,前端真实报错)。
 */
export function createAgentVersion(body: AgentVersionCreateBody): Promise<AgentVersion> {
  return request<AgentVersion>('/api/chat/agent/versions', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 设为生效(POST /versions/activate?agentId&version;参数走 query,沿旧版 request params 语义)。 */
export function activateAgentVersion(agentId: number, version: number): Promise<AgentVersion> {
  return request<AgentVersion>(
    `/api/chat/agent/versions/activate?agentId=${encodeURIComponent(agentId)}&version=${encodeURIComponent(version)}`,
    { method: 'POST' },
  );
}

/**
 * LLM 下拉选项(GET /api/chat/model/json 脱敏源,p2-3 定案:getModelList 明文不用)。
 * 仅取 id+name 供 chatModelId 选择,不消费其余字段。
 */
export type AgentLlmOption = { id?: number; name?: string };

export function getLlmOptions(): Promise<AgentLlmOption[]> {
  return request<AgentLlmOption[]>('/api/chat/model/json');
}
