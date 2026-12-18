import axios from './axiosInstance';
import {
  ChatContextType,
  HistoryMsgItemType,
  HistoryType,
  MsgDataType,
  ParseDataType,
  QueryDebugTraceRespType,
  SearchRecommendItem,
} from '../common/type';
import { ChatAppConfigMap } from '../common/chatAppPipeline';
import { isMobile } from '../utils/utils';

const DEFAULT_CHAT_ID = 0;

const prefix = isMobile ? '/openapi' : '/api';

export function searchRecommend(
  queryText: string,
  chatId?: number,
  modelId?: number,
  agentId?: number
) {
  return axios.post<SearchRecommendItem[]>(`${prefix}/chat/query/search`, {
    queryText,
    chatId: chatId || DEFAULT_CHAT_ID,
    modelId,
    agentId,
  });
}

export function chatQuery(queryText: string, chatId?: number, modelId?: number, filters?: any[]) {
  return axios.post<MsgDataType>(`${prefix}/chat/query/query`, {
    queryText,
    chatId: chatId || DEFAULT_CHAT_ID,
    modelId,
    queryFilters: filters
      ? {
          filters,
        }
      : undefined,
  });
}

export function chatParse({
  queryText,
  chatId,
  modelId,
  agentId,
  parseId,
  queryId,
  filters,
  parseInfo,
}: {
  queryText: string;
  chatId?: number;
  modelId?: number;
  agentId?: number;
  queryId?: number;
  parseId?: number;
  filters?: any[];
  parseInfo?: ChatContextType;
}) {
  return axios.post<ParseDataType>(`${prefix}/chat/query/parse`, {
    queryText,
    chatId: chatId || DEFAULT_CHAT_ID,
    dataSetId: modelId,
    agentId,
    parseId,
    queryId,
    selectedParse: parseInfo,
    queryFilters: filters
      ? {
          filters,
        }
      : undefined,
  });
}

export function executeDecomposed({
  queryText,
  chatId,
  agentId,
  queryId,
  filters,
}: {
  queryText: string;
  chatId?: number;
  agentId?: number;
  queryId: number;
  filters?: any[];
}) {
  return axios.post<MsgDataType, Result<MsgDataType>>(
    `${prefix}/chat/query/executeDecomposed`,
    {
      queryText,
      chatId: chatId || DEFAULT_CHAT_ID,
      agentId,
      queryId,
      queryFilters: filters
        ? {
            filters,
          }
        : undefined,
    }
  );
}

export function chatExecute(
  queryText: string,
  chatId: number,
  parseInfo: ChatContextType,
  agentId?: number,
  streamingResult?:boolean
) {
  return axios.post<MsgDataType>(`${prefix}/chat/query/execute`, {
    queryText,
    agentId,
    chatId: chatId || DEFAULT_CHAT_ID,
    queryId: parseInfo.queryId,
    parseId: parseInfo.id,
    streamingResult:streamingResult
  });
}

export function getExecuteSummary(
    queryId: number
) {
  return axios.post<MsgDataType>(`${prefix}/chat/query/getExecuteSummary`, {
    queryId: queryId,
  });
}

/**
 * 导出查询结果 Excel 的服务端重跑超时上限（10 分钟）。
 * 导出会触发服务端重新执行查询，可能超过普通接口的 120s 默认超时；
 * 放宽到 10 分钟避免假超时，同时挡住连接无限挂起。
 */
export const EXPORT_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * 导出查询结果为 Excel（xlsx），复用后端 ExcelExportUtil 导出链路。
 * 后端会以当前登录用户重跑查询（parseId 指定展示中的解析，缺省为首个解析）并返回二进制文件流（responseType: blob）。
 * 注意：后端出错时以 HTTP 200 + text/plain 返回错误信息，需由调用方按 MIME 识别。
 */
export function exportQueryExcel(queryId: number, parseId?: number): Promise<Blob> {
  return axios.get<Blob, Blob>(
    `${prefix}/chat/query/export/${queryId}${parseId != null ? `?parseId=${parseId}` : ''}`,
    {
      responseType: 'blob',
      timeout: EXPORT_TIMEOUT_MS,
    }
  );
}

export function switchEntity(entityId: string, modelId?: number, chatId?: number) {
  return axios.post<any>(`${prefix}/chat/query/switchQuery`, {
    queryText: entityId,
    modelId,
    chatId: chatId || DEFAULT_CHAT_ID,
  });
}

export function queryData(chatContext: Partial<ChatContextType>) {
  return axios.post<MsgDataType>(`${prefix}/chat/query/queryData`, chatContext);
}

export function getHistoryMsg(
  current: number,
  chatId: number = DEFAULT_CHAT_ID,
  pageSize: number = 10
) {
  return axios.post<HistoryType>(`${prefix}/chat/manage/pageQueryInfo?chatId=${chatId}`, {
    current,
    pageSize,
  });
}

export function querySimilarQuestions(queryId: number) {
  return axios.get<HistoryMsgItemType>(`${prefix}/chat/manage/getChatQuery/${queryId}`);
}

export function deleteQuery(queryId: number) {
  return axios.delete<any>(`${prefix}/chat/manage/${queryId}`);
}

export function getDebugTrace(queryId: number) {
  return axios.get<QueryDebugTraceRespType, Result<QueryDebugTraceRespType>>(
    `${prefix}/chat/query/${queryId}/debugTrace`
  );
}

export function queryEntities(entityId: string | number, modelId: number) {
  return axios.post<any>(`${prefix}/chat/query/choice`, {
    entityId,
    modelId,
  });
}

export function updateQAFeedback(questionId: number, score: number) {
  return axios.post<any>(
    `${prefix}/chat/manage/updateQAFeedback?id=${questionId}&score=${score}&feedback=`
  );
}

export function queryDimensionValues(
  modelId: number,
  bizName: string,
  agentId: number,
  elementID: number,
  value: string
) {
  return axios.post<any>(`${prefix}/chat/query/queryDimensionValue`, {
    modelId,
    bizName,
    agentId,
    elementID,
    value,
  });
}

export function getChatAppList() {
  return axios.get<ChatAppConfigMap, Result<ChatAppConfigMap>>(
    `${prefix}/chat/model/getModelAppList`
  );
}
