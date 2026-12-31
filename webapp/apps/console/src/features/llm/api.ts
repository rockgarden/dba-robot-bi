// 大模型连接管理 API(切片 p2-3;契约证据:openapi/openapi.json /api/chat/model/*)。
import type { components } from '../../api/schema/openapi';
import { request } from '../../api/client';

export type ChatModel = components['schemas']['ChatModel'];
export type ChatModelConfig = components['schemas']['ChatModelConfig'];
export type ChatModelJsonSaveReq = components['schemas']['ChatModelJsonSaveReq'];
export type ChatModelDebugReq = components['schemas']['ChatModelDebugReq'];
export type ChatModelDebugResp = components['schemas']['ChatModelDebugResp'];
export type ChatModelUsageResp = components['schemas']['ChatModelUsageResp'];
export type AgentUsage = components['schemas']['AgentUsage'];
export type Parameter = components['schemas']['Parameter'];

/** 后端 API_KEY_MASK 与协议展示名(叶子模块 constants;此处转出保持既有导入路径不变)。 */
export { API_KEY_MASK, llmProviderLabel } from './constants';

/**
 * 列表唯一契约源:GET /json(后端 maskApiKey;任务包 §0.b-1——getModelList 存在但
 * apiKey 明文回传,红线不允许进新控制台,故不采用)。
 */
export function getChatModelJsonConfig(): Promise<ChatModel[]> {
  return request<ChatModel[]>('/api/chat/model/json');
}

/** 批量保存(JSON 模式):全量事务(models + deleteIds,后端逐条 validateConnection)。 */
export function saveChatModelJsonConfig(body: ChatModelJsonSaveReq): Promise<ChatModel[]> {
  return request<ChatModel[]>('/api/chat/model/json', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

/** 表单新建(POST /model;带 "******" 占位会被后端拒,新增必须真填)。 */
export function createChatModel(body: ChatModel): Promise<ChatModel> {
  return request<ChatModel>('/api/chat/model', { method: 'POST', body: JSON.stringify(body) });
}

/** 表单编辑(PUT /model;apiKey null/缺字段/"******" 均沿用原值,后端语义)。 */
export function updateChatModel(body: ChatModel): Promise<ChatModel> {
  return request<ChatModel>('/api/chat/model', { method: 'PUT', body: JSON.stringify(body) });
}

/** 删除(信封 data=boolean;调用方须先做 usages 预检)。 */
export function deleteChatModel(id: number): Promise<boolean> {
  return request<boolean>(`/api/chat/model/${id}`, { method: 'DELETE' });
}

/** 动态参数(后端扁平 List<Parameter>,module 字段供前端分组;即表单规范本体)。 */
export function getModelParameters(): Promise<Parameter[]> {
  return request<Parameter[]>('/api/chat/model/getModelParameters');
}

/** 连接测试(data=boolean;失败时信封 code!=200 抛 ApiError;编辑态透传 modelId 安全沿用已存密钥)。 */
export function testConnection(config: ChatModelConfig, modelId?: number): Promise<boolean> {
  const query = modelId != null ? `?modelId=${encodeURIComponent(String(modelId))}` : '';
  return request<boolean>(`/api/chat/model/testConnection${query}`, {
    method: 'POST',
    body: JSON.stringify(config),
  });
}

/**
 * 调试(结构化诊断)。后端语义(§0.b-2/6):有 modelId 时 apiKey="******"/null 沿用
 * 已存密钥(需同 BaseUrl);新增连接(modelId 缺省)带 "******" 直接拒。
 */
export function debugConnection(body: ChatModelDebugReq): Promise<ChatModelDebugResp> {
  return request<ChatModelDebugResp>('/api/chat/model/debugConnection', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 引用预检(后端 Map<modelId, usage>;JSON 序列化键为字符串)。 */
export function getModelUsages(): Promise<Record<string, ChatModelUsageResp>> {
  return request<Record<string, ChatModelUsageResp>>('/api/chat/model/usages');
}
