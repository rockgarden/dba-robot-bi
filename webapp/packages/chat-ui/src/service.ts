// chat-ui 服务层：P6-1 范围端点（任务包 §2 契约表）。死端点不迁（签字点 5）：
// switchQuery/choice/recommend×3/conf.modelList.dataSet/chatQuery —— 后端零 mapping，挂账后端。
// P6-2 追加：queryData/exportQueryExcel/deleteQuery/getChatQuery/debugTrace 在对应刀位补。
import { axiosInstance } from './http/client';
import { prefixFor } from './chat-logic';
import type { ChatAppRuntimeMeta } from './utils/chat-app-pipeline';
import type {
  AgentType,
  ApiResult,
  ChatContextType,
  ConversationDetailType,
  HistoryType,
  MsgDataType,
  ParseDataType,
  QueryDebugTraceRespType,
  SearchRecommendItem,
} from './types';

const DEFAULT_CHAT_ID = 0;

// 移动端走 /openapi 前缀（legacy Chat/service.ts:5 同源；UA 判定收敛在 chat-logic.isMobileUA）
const prefix = prefixFor();

// ---- 会话管理（/chat/manage）----

export function saveConversation(chatName: string, agentId: number) {
  return axiosInstance.post<never, ApiResult<ConversationDetailType>>(
    `${prefix}/chat/manage/save?chatName=${encodeURIComponent(chatName)}&agentId=${agentId}`,
  );
}

export function updateConversationName(chatName: string, chatId: number = 0) {
  return axiosInstance.post<never, ApiResult<boolean>>(
    `${prefix}/chat/manage/updateChatName?chatName=${encodeURIComponent(chatName)}&chatId=${chatId}`,
  );
}

export function deleteConversation(chatId: number) {
  return axiosInstance.post<never, ApiResult<boolean>>(
    `${prefix}/chat/manage/delete?chatId=${chatId}`,
  );
}

export function getAllConversations(agentId?: number) {
  return axiosInstance.get<ConversationDetailType[], ApiResult<ConversationDetailType[]>>(
    `${prefix}/chat/manage/getAll`,
    { params: { agentId } },
  );
}

export function getHistoryMsg(current: number, chatId: number = DEFAULT_CHAT_ID, pageSize = 3) {
  return axiosInstance.post<never, ApiResult<HistoryType>>(
    `${prefix}/chat/manage/pageQueryInfo?chatId=${chatId}`,
    { current, pageSize },
  );
}

// ---- 助理 ----

export function queryAgentList() {
  return axiosInstance.get<AgentType[], ApiResult<AgentType[]>>(
    `${prefix}/chat/agent/getAgentList`,
  );
}

// ---- 问答主链（/chat/query）----

export function searchRecommend(
  queryText: string,
  chatId?: number,
  modelId?: number,
  agentId?: number,
) {
  return axiosInstance.post<SearchRecommendItem[], ApiResult<SearchRecommendItem[]>>(
    `${prefix}/chat/query/search`,
    {
      queryText,
      chatId: chatId || DEFAULT_CHAT_ID,
      modelId,
      agentId,
    },
  );
}

export function chatParse(params: {
  queryText: string;
  chatId?: number;
  modelId?: number;
  agentId?: number;
  queryId?: number;
  parseId?: number;
  filters?: unknown[];
  parseInfo?: ChatContextType;
}) {
  return axiosInstance.post<ParseDataType, ApiResult<ParseDataType>>(`${prefix}/chat/query/parse`, {
    queryText: params.queryText,
    chatId: params.chatId || DEFAULT_CHAT_ID,
    dataSetId: params.modelId,
    agentId: params.agentId,
    parseId: params.parseId,
    queryId: params.queryId,
    selectedParse: params.parseInfo,
    queryFilters: params.filters ? { filters: params.filters } : undefined,
  });
}

export function chatExecute(
  queryText: string,
  chatId: number,
  parseInfo: ChatContextType,
  agentId?: number,
  streamingResult?: boolean,
) {
  return axiosInstance.post<MsgDataType, ApiResult<MsgDataType>>(
    `${prefix}/chat/query/execute`,
    {
      queryText,
      agentId,
      chatId: chatId || DEFAULT_CHAT_ID,
      queryId: parseInfo.queryId,
      parseId: parseInfo.id,
      streamingResult,
    },
  );
}

export function executeDecomposed(params: {
  queryText: string;
  chatId?: number;
  agentId?: number;
  queryId: number;
  filters?: unknown[];
}) {
  return axiosInstance.post<MsgDataType, ApiResult<MsgDataType>>(
    `${prefix}/chat/query/executeDecomposed`,
    {
      queryText: params.queryText,
      chatId: params.chatId || DEFAULT_CHAT_ID,
      agentId: params.agentId,
      queryId: params.queryId,
      queryFilters: params.filters ? { filters: params.filters } : undefined,
    },
  );
}

export function getExecuteSummary(queryId: number) {
  return axiosInstance.post<MsgDataType, ApiResult<MsgDataType>>(
    `${prefix}/chat/query/getExecuteSummary`,
    { queryId },
  );
}

// ---- P6-2：渲染重查/筛选/评分/导出 ----

/** 图表数据重查（下钻/换指标/日期聚合）——body 即 chatContext 展开合并值（legacy 另拼 parseId=chatContext.id） */
export function queryData(chatContext: Partial<ChatContextType> & { parseId?: number }) {
  return axiosInstance.post<MsgDataType, ApiResult<MsgDataType>>(
    `${prefix}/chat/query/queryData`,
    chatContext,
  );
}

/** 维度值远程搜索（parse 筛选区的值联想） */
export function queryDimensionValues(
  modelId: number,
  bizName: string,
  agentId: number,
  elementID: number,
  value: string,
) {
  return axiosInstance.post<unknown[], ApiResult<unknown[]>>(
    `${prefix}/chat/query/queryDimensionValue`,
    { modelId, bizName, agentId, elementID, value },
  );
}

/** 点赞/点踩评分（score: 5=赞 1=踩，feedback 固定空串） */
export function updateQAFeedback(questionId: number, score: number) {
  return axiosInstance.post<never, ApiResult<boolean>>(
    `${prefix}/chat/manage/updateQAFeedback?id=${questionId}&score=${score}&feedback=`,
  );
}

/**
 * 导出查询结果 Excel（xlsx），responseType blob。
 * 导出触发服务端重跑查询，超时放宽到 10 分钟（legacy EXPORT_TIMEOUT_MS 同源）；
 * 后端出错时以 HTTP 200 + text/plain 返回错误，须按 MIME 识别。
 */
export const EXPORT_TIMEOUT_MS = 10 * 60 * 1000;

export function exportQueryExcel(queryId: number, parseId?: number): Promise<Blob> {
  return axiosInstance.get<Blob, Blob>(
    `${prefix}/chat/query/export/${queryId}${parseId != null ? `?parseId=${parseId}` : ''}`,
    { responseType: 'blob', timeout: EXPORT_TIMEOUT_MS },
  );
}

// ---- P6-3：调试瀑布 ----

/** 全链路流水线调试 trace（GET，只读） */
export function getDebugTrace(queryId: number) {
  return axiosInstance.get<QueryDebugTraceRespType, ApiResult<QueryDebugTraceRespType>>(
    `${prefix}/chat/query/${queryId}/debugTrace`,
  );
}

/** 后端 ChatApp 注册名（问答配置场景名，getChatAppList 缓存合并用；GET，只读） */
export function getChatAppList() {
  return axiosInstance.get<Record<string, ChatAppRuntimeMeta>, ApiResult<Record<string, ChatAppRuntimeMeta>>>(
    `${prefix}/chat/model/getModelAppList`,
  );
}
