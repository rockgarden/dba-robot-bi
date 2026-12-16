import { request } from '@umijs/max';
import { AgentType, ChatAppConfig, MemoryType, MetricType, ModelType } from './type';

export async function getAgentList(): Promise<AgentType[]> {
  const response = await request<Result<AgentType[]> | AgentType[]>(
    `${process.env.APP_API_BASE_URL}chat/agent/getAgentList`,
  );
  if (Array.isArray(response)) {
    return response;
  }
  if (response.code !== 200 || !Array.isArray(response.data)) {
    throw new Error(response.msg || '获取助理列表失败');
  }
  return response.data;
}

export function saveAgent(agent: AgentType) {
  return request<Result<any>>(`${process.env.APP_API_BASE_URL}chat/agent`, {
    method: agent?.id ? 'PUT' : 'POST',
    data: { ...agent, status: agent.status !== undefined ? agent.status : 1 },
  });
}

export type AgentVersion = {
  id: number;
  agentId?: number;
  version: number;
  status: 'active' | 'snapshot' | 'archived' | 'draft';
  remark?: string;
  contentHash?: string;
  createdBy: string;
  createdAt: string;
  created?: boolean;
};

export type AgentVersionSnapshot = {
  promptProfile?: string;
  toolConfig?: string;
  chatAppConfig?: ChatAppConfig;
};

export type FieldDiff = {
  before: any;
  after: any;
};

export type AgentVersionDiff = {
  agentId: number;
  baseVersion?: number;
  targetVersion?: number;
  baseRemark?: string;
  targetRemark?: string;
  hasChanges: boolean;
  promptProfileDiff?: FieldDiff;
  toolConfigDiff?: FieldDiff;
  chatAppDiffs: Record<string, Record<string, FieldDiff>>;
};

export type AgentVersionCreateReq = {
  agentId: number;
  promptProfile?: string;
  toolConfig?: string;
  chatAppConfig?: Record<string, any>;
  remark?: string;
  activate?: boolean;
};

export function listAgentVersions(agentId: number) {
  return request<Result<AgentVersion[]>>(`${process.env.APP_API_BASE_URL}chat/agent/versions`, {
    params: { agentId },
  });
}

export function getAgentVersionDetail(agentId: number, version: number) {
  return request<
    Result<{
      version: AgentVersion;
      snapshot: AgentVersionSnapshot;
      diff: AgentVersionDiff;
    }>
  >(`${process.env.APP_API_BASE_URL}chat/agent/versionDetail`, {
    params: { agentId, version },
  });
}

export function diffAgentVersions(agentId: number, baseVersion: number, targetVersion: number) {
  return request<Result<AgentVersionDiff>>(
    `${process.env.APP_API_BASE_URL}chat/agent/versions/diff`,
    {
      params: { agentId, baseVersion, targetVersion },
    },
  );
}

export function createAgentVersion(data: AgentVersionCreateReq) {
  return request<Result<AgentVersion>>(`${process.env.APP_API_BASE_URL}chat/agent/versions`, {
    method: 'POST',
    data,
  });
}

export function activateAgentVersion(agentId: number, version: number) {
  return request<Result<AgentVersion>>(
    `${process.env.APP_API_BASE_URL}chat/agent/versions/activate`,
    {
      method: 'POST',
      params: { agentId, version },
    },
  );
}

export function updateAgentNonVersionedFields(agent: Partial<AgentType> & { id: number }) {
  return request<Result<boolean>>(
    `${process.env.APP_API_BASE_URL}chat/agent/updateNonVersionedFields`,
    { method: 'POST', data: agent },
  );
}

export function deleteAgent(id: number) {
  return request<Result<any>>(`${process.env.APP_API_BASE_URL}chat/agent/${id}`, {
    method: 'DELETE',
  });
}

export function getModelList() {
  return request<Result<ModelType[]>>(
    `${process.env.APP_API_BASE_URL}chat/conf/getDomainDataSetTree`,
    {
      method: 'GET',
    },
  );
}

export function getMetricList(modelId: number) {
  return request<Result<{ list: MetricType[] }>>(
    `${process.env.APP_API_BASE_URL}semantic/metric/queryMetric`,
    {
      method: 'POST',
      data: {
        modelIds: [modelId],
        current: 1,
        pageSize: 2000,
      },
    },
  );
}

export function getMemeoryList(data: {
  agentId: number;
  chatMemoryFilter: any;
  current: number;
  pageSize: number;
}) {
  const { agentId, chatMemoryFilter, current, pageSize } = data;
  return request<Result<{ list: MetricType[] }>>(
    `${process.env.APP_API_BASE_URL}chat/memory/pageMemories`,
    {
      method: 'POST',
      data: {
        ...data,
        chatMemoryFilter: { agentId, ...chatMemoryFilter },
        current,
        pageSize: pageSize || 10,
        sort: 'desc',
      },
    },
  );
}

export function saveMemory(data: MemoryType) {
  return request<Result<string>>(`${process.env.APP_API_BASE_URL}chat/memory/updateMemory`, {
    method: 'POST',
    data,
  });
}

export function batchDeleteMemory(ids: number[]) {
  return request<Result<string>>(`${process.env.APP_API_BASE_URL}chat/memory/batchDelete`, {
    method: 'POST',
    data: { ids },
  });
}

export function getToolTypes(): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}agent/getToolTypes`, {
    method: 'GET',
  });
}

export function createMemory(data: any) {
  return request<Result<string>>(`${process.env.APP_API_BASE_URL}chat/memory/createMemory`, {
    method: 'POST',
    data,
  });
}
