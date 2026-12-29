// 助理管理 API(切片 p3-1/p3-2/p3-3;契约证据:openapi/openapi.json /api/chat/agent/*、
// /api/chat/agent/versions*、/api/chat/model/getModelAppList、/api/chat/model/json、
// /api/auth/user/getCurrentUser;p3-3 增记忆四接口/工具三数据源/权限两选择器源——
// MemoryController/ChatMemoryController、ItemResp、UserAdaptor/UserService 链)。
// 红线:Agent/ChatApp 结构不含密钥字段,无脱敏面;prompt 内容只进编辑器 DOM 与保存请求体,
// 不进遥测/fixture(任务包 p3-2 §2 安全注记);LLM 下拉走 /json 脱敏源(p2-3 定案);
// 记忆 question/dbSchema/s2sql 内容只进表格 DOM 与保存请求体,不进遥测/fixture 断言(p3-3 §2)。
import type { components } from '../../api/schema/openapi';
import { request } from '../../api/client';
export type { Organization, User, UserItem } from '../../shared/api/auth-api';
export { getCurrentUser, getOrganizationTree, getUserList } from '../../shared/api/auth-api';

export type Agent = components['schemas']['Agent'];
export type ChatApp = components['schemas']['ChatApp'];
export type VisualConfig = components['schemas']['VisualConfig'];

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

// ---------------------------------------------------------------------------
// 工具配置数据源(切片 p3-3;getToolTypes 两键 Map、getDomainDataSetTree ItemResp 树、
// plugin/query 插件列表——类型不硬编码,契约为准,任务包 §2)。
// ---------------------------------------------------------------------------

/** 工具类型选项(GET getToolTypes;后端 Map{DATASET:"Text2SQL数据集",PLUGIN:"第三方插件"})。 */
export function getToolTypes(): Promise<Record<string, string>> {
  return request<Record<string, string>>('/api/chat/agent/getToolTypes');
}

/** 数据集树节点(契约 ItemResp;type=DOMAIN|DATASET,children 递归)。 */
export type DataSetTreeNode = {
  id: number;
  parentId?: number | null;
  name: string;
  type?: string;
  children?: DataSetTreeNode[];
};

/** 数据集树(GET /api/chat/conf/getDomainDataSetTree;「默认 -1」伪节点由 UI 置顶补齐)。 */
export function getDomainDataSetTree(): Promise<DataSetTreeNode[]> {
  return request<DataSetTreeNode[]>('/api/chat/conf/getDomainDataSetTree');
}

/**
 * 插件接口自 P3-4 起归 features/plugin 域(p3-4 任务包 §5 定案),此处 re-export
 * 维持工具页签既有 import 路径;getPluginList 现返回全行(PluginRow),工具页签仅消费
 * id+name 子集不受影响。
 */
export { getPluginList } from '../plugin/api';
export type { PluginOption } from '../plugin/api';

// ---------------------------------------------------------------------------
// 记忆管理(切片 p3-3;MemoryController/ChatMemory* 契约;四接口仅登录态,无 agent 级
// 鉴权——后端现状挂账,任务包 §0.b-4/§8;内容字段只进 DOM 与请求体)。
// ---------------------------------------------------------------------------

/** 记忆行(契约 ChatMemory;评估结果枚举 POSITIVE|NEGATIVE,状态见 constants.ts)。 */
export type ChatMemory = {
  id?: number;
  agentId?: number;
  question?: string;
  dbSchema?: string;
  s2sql?: string;
  llmReviewCmt?: string;
  llmReviewRet?: string;
  humanReviewCmt?: string;
  humanReviewRet?: string;
  status?: string;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
};

/** 分页请求体(PageMemoryReq;pageSize 上限 100=PageBaseReq.MAX_PAGESIZE)。 */
export type MemoryPageReq = {
  current: number;
  pageSize: number;
  sort?: string;
  orderCondition?: string;
  chatMemoryFilter: {
    agentId?: number;
    question?: string;
    status?: string;
    llmReviewRet?: string;
    humanReviewRet?: string;
  };
};

/** 分页响应(PageInfo 收窄;list/total 必有)。 */
export type MemoryPage = {
  list: ChatMemory[];
  total: number;
  pageNum?: number;
  pageSize?: number;
};

/** 记忆分页(POST pageMemories;筛选/截断语义在后端,MSW fixture 如实模拟)。 */
export function pageMemories(body: MemoryPageReq): Promise<MemoryPage> {
  return request<MemoryPage>('/api/chat/memory/pageMemories', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * 记忆行更新(POST updateMemory;**部分更新:null 字段不动**——仅传可编字段
 * {id,status,humanReviewRet,humanReviewCmt,dbSchema,s2sql};ENABLED 写入向量库由后端语义)。
 */
export function updateMemory(body: Partial<ChatMemory>): Promise<ChatMemory> {
  return request<ChatMemory>('/api/chat/memory/updateMemory', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 批量删除(POST batchDelete;body 恰 {ids})。 */
export function batchDeleteMemory(ids: number[]): Promise<boolean> {
  return request<boolean>('/api/chat/memory/batchDelete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

/** 记忆新增(POST createMemory;humanReviewRet 后端硬置 POSITIVE,前端不传)。 */
export function createMemory(body: {
  agentId: number;
  question: string;
  dbSchema: string;
  s2sql: string;
  status: string;
}): Promise<ChatMemory> {
  return request<ChatMemory>('/api/chat/memory/createMemory', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export type MemoryStatusCounts = {
  total?: number;
  pending?: number;
  enabled?: number;
  disabled?: number;
};

/** 记忆状态分布计数（va-b04/va-f16；接口未挂载或异常时静默返回 null，绝不阻塞列表渲染）。 */
export async function getMemoryStatusCounts(agentId: number): Promise<MemoryStatusCounts | null> {
  try {
    return await request<MemoryStatusCounts>(
      `/api/chat/memory/statusCounts?agentId=${encodeURIComponent(agentId)}`,
    );
  } catch {
    return null;
  }
}

/** 批量更新记忆状态（va-b04/va-f16；后端自动同步向量库）。 */
export function batchUpdateMemoryStatus(body: {
  agentId: number;
  ids: number[];
  status: 'PENDING' | 'ENABLED' | 'DISABLED';
}): Promise<number> {
  return request<number>('/api/chat/memory/batchUpdateStatus', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export type PromptCatalogEntry = {
  id?: string;
  promptId?: string;
  appKey?: string;
  template?: string;
  requiredVariables?: string[];
  optionalVariables?: string[];
};

type PromptCatalogResponse = PromptCatalogEntry[] | { prompts?: PromptCatalogEntry[] };

/** 系统内置提示词目录（va-f14；后端返回 { prompts: [...] } 信封，同时兼容直出数组；异常时静默降级）。 */
export async function getPromptCatalog(profile?: string): Promise<PromptCatalogEntry[]> {
  try {
    const query = profile
      ? `?includeTemplate=true&profile=${encodeURIComponent(profile)}`
      : '?includeTemplate=true';
    const data = await request<PromptCatalogResponse>(`/api/chat/prompt/catalog${query}`);
    if (Array.isArray(data)) {
      return data;
    }
    return Array.isArray(data?.prompts) ? data.prompts : [];
  } catch {
    return [];
  }
}
