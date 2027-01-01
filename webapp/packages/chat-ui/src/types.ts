// chat-ui 类型面：自 chat-sdk Chat/type.ts + common/type.ts 平移（P6 摸底任务包 §0.c-3）。
// 仅作类型载体，无行为代码；字段与后端契约（springdoc）一致。死端点相关类型不迁（签字点 5）。
import type { Dayjs } from 'dayjs';

// ---- 通用响应壳（chat-sdk 全局 Result<T> 的显式版）----

export type ApiResult<T> = {
  code: number;
  data: T;
  msg: string;
};

// ---- 消息与会话（Chat/type.ts）----

export enum MessageTypeEnum {
  TEXT = 'text',
  AGENT_LIST = 'agentList',
  QUESTION = 'question',
  RECOMMEND = 'recommend',
}

export type MessageItem = {
  id: string | number;
  questionId?: number;
  type: MessageTypeEnum;
  msg: string;
  msgValue?: string;
  modelId?: number;
  agentId?: number;
  parseInfos?: ChatContextType[];
  parseTimeCost?: ParseTimeCostType;
  msgData?: MsgDataType;
  identityMsg?: string;
  quote?: string;
  score?: number;
  feedback?: string;
  filters?: FilterItemType[];
  /** 提问时间(epoch ms)：回答卡时间行兜底（parseTimeCost.parseStartTime 缺失时用） */
  createTime?: number;
};

export type ConversationDetailType = {
  chatId: number;
  chatName: string;
  createTime: string;
  creator: string;
  lastQuestion: string;
  lastTime: string;
  initialMsgParams?: SendMsgParamsType;
  isAdd?: boolean;
};

export type AgentType = {
  id: number;
  name: string;
  description: string;
  examples: string[];
  status: number;
  enableSearch: number;
  enableFeedback: number;
  toolConfig: string;
  chatAppConfig: Record<string, unknown>;
  visualConfig?: {
    enableSimpleMode?: boolean;
    showDebugInfo?: boolean;
    [key: string]: unknown;
  };
  modelConfig: unknown;
  multiTurnConfig: unknown;
  dataSetIds: number[];
  initialSendMsgParams?: SendMsgParamsType;
};

// ---- 查询域（common/type.ts 平移）----

export type SearchRecommendItem = {
  complete?: boolean;
  dataSetId?: number;
  dataSetName?: string;
  modelId?: number;
  modelName?: string;
  recommend: string;
  subRecommend: string;
  schemaElementType?: string;
};

export type FieldType = {
  bizName: string;
  itemId: number;
  id: number;
  name: string;
  status: number;
  model: number;
  type: string;
  value: string;
};

export type ModelInfoType = {
  bizName: string;
  itemId: number;
  name: string;
  primaryEntityBizName: string;
  value: string;
  words: string[];
};

export type EntityInfoType = {
  dataSetInfo: ModelInfoType;
  dimensions: FieldType[];
  metrics: FieldType[];
  entityId: number;
};

export type DateInfoType = {
  dateList?: unknown[];
  dateMode: string;
  period?: string;
  startDate: string;
  endDate: string;
  text?: string;
  unit: number;
};

export type FilterItemType = {
  elementID: number;
  name: string;
  bizName: string;
  operator?: string;
  type?: string;
  value: unknown;
  entityName?: string;
};

export type ModelType = {
  alias: string;
  bizName: string;
  id: number;
  model: number;
  name: string;
  modelNames: string[];
  type: string;
  useCnt: number;
};

export type EntityDimensionType = {
  bizName: string;
  itemId: number;
  name: string;
  value: string;
};

export type SqlInfoType = {
  parsedS2SQL: string;
  correctedS2SQL: string;
  translatedQuerySQL?: string;
  querySQL: string;
  correctedQuerySQL?: string;
};

// ---- 调试 trace（P6-3 使用；随类型面一次性平移）----

export type TraceStatusType = 'SUCCESS' | 'FAILED' | 'SKIPPED' | 'FALLBACK' | 'INTERCEPTED';

export type TraceArtifactType = {
  title: string;
  type: 'sql' | 'sql_diff' | 'llm_io' | 'kv' | 'json' | 'text' | string;
  data: unknown;
};

export type TraceNodeType = {
  id: string;
  stage: string;
  name: string;
  kind: string;
  status: TraceStatusType;
  startTime: number;
  costMs: number;
  summary?: string;
  attrs?: Record<string, unknown>;
  artifacts?: TraceArtifactType[];
  error?: string;
  children?: TraceNodeType[];
};

export type QueryDebugTraceRespType = {
  queryId: number;
  agentId?: number;
  queryText?: string;
  totalCostMs: number;
  status: string;
  phases: TraceNodeType[];
};

// ---- 解析上下文 ----

export type ChatContextType = {
  id: number;
  queryId: number;
  aggType: string;
  modelId: number;
  modelName: string;
  dataSet: ModelType;
  dateInfo: DateInfoType;
  dimensions: FieldType[];
  metrics: FieldType[];
  entity: { alias: string[]; id: number };
  entityInfo: EntityInfoType;
  elementMatches: unknown[];
  nativeQuery: boolean;
  queryMode: string;
  queryType: string;
  dimensionFilters: FilterItemType[];
  properties: {
    type?: string;
    CONTEXT?: { llmReq?: { queryText?: string }; queryText?: string };
    [key: string]: unknown;
  };
  sqlInfo: SqlInfoType;
  textInfo: string;
};

export enum MsgValidTypeEnum {
  NORMAL = 0,
  SEARCH_EXCEPTION = 1,
  EMPTY = 2,
  INVALID = 3,
}

export type PluginResonseType = {
  description: string;
  webPage: { url: string; paramOptions: unknown; params: unknown; valueParams: unknown };
  pluginId: number;
  pluginType: string;
  name: string;
};

export type MetricInfoType = {
  date: string;
  name: string;
  statistics: unknown;
  value: string;
};

export type AggregateInfoType = {
  metricInfos: MetricInfoType[];
};

export type MsgDataType = {
  id: number;
  question: string;
  aggregateInfo: AggregateInfoType;
  chatContext: ChatContextType;
  entityInfo: EntityInfoType;
  queryAuthorization: { message?: string; [key: string]: unknown };
  queryColumns: ColumnType[];
  queryResults: Record<string, unknown>[];
  queryId: number;
  queryMode: string;
  queryState: string;
  queryText: string;
  response: PluginResonseType | string;
  parseInfos?: ChatContextType[];
  queryTimeCost?: number;
  similarQueries: SimilarQuestionType[];
  recommendedDimensions: DrillDownDimensionType[];
  textResult: string;
  errorMsg: string;
  textSummary: string;
  interpretStatus?: 'PASS' | 'WARNING' | 'MISMATCH' | string;
  interpretRelevance?: 'HIGH' | 'PARTIAL' | 'LOW' | string;
  interpretWarning?: string;
  interpretStreaming?: boolean;
  relatedResults?: MsgDataType[];
  decompositionStatus?: string;
  decompositionWarning?: string;
  overallStatus?: 'SUCCESS' | 'PARTIAL_SUCCESS' | 'NEED_CLARIFICATION' | 'FAILED' | string;
  requirementOutcomes?: RequirementOutcomeType[];
  subQuestionId?: number;
  subQuestionText?: string;
  subQuestionDataSetId?: number;
  bizStatus?: string;
  agentIntro?: string;
  dataScopeIntro?: string;
  clarification?: ClarificationInfoType;
  requirementCoverages?: RequirementCoverageType[];
};

export enum ParseStateEnum {
  COMPLETED = 'COMPLETED',
  PENDING = 'PENDING',
  FAILED = 'FAILED',
}

export enum BizStatusEnum {
  NONE = 'NONE',
  NON_DATA_QUERY = 'NON_DATA_QUERY',
  OUT_OF_SCOPE = 'OUT_OF_SCOPE',
  PARTIAL = 'PARTIAL',
  NEED_CLARIFICATION = 'NEED_CLARIFICATION',
}

export type ClarificationOptionType = {
  label: string;
  value: string;
  description?: string;
};

export type ClarificationInfoType = {
  ambiguityType?: string;
  question: string;
  options: ClarificationOptionType[];
  reason?: string;
  originalQuestion?: string;
};

export type RequirementCoverageType = {
  requirementId: number;
  source?: string;
  description?: string;
  state: 'SUPPORTED' | 'UNSUPPORTED' | 'UNCERTAIN';
  supportedDataSetIds?: number[];
  evidence?: string;
  fallback?: boolean;
};

export type RequirementOutcomeType = {
  requirementId?: number;
  source?: string;
  description?: string;
  state: 'ANSWERED' | 'UNQUERIED' | 'FAILED';
  failureCode?: string;
  message?: string;
  subQuestionId?: number;
  dataSetId?: number;
};

export type ParseDataType = {
  chatId: number;
  queryId: number;
  queryText: string;
  state: ParseStateEnum;
  selectedParses: ChatContextType[];
  candidateParses: ChatContextType[];
  similarSolvedQuery: SimilarQuestionType[];
  parseTimeCost?: ParseTimeCostType;
  errorMsg?: string;
  subQuestionGroups?: SubQuestionGroupType[];
  decompositionStatus?: string;
  decompositionWarning?: string;
  overallStatus?: 'SUCCESS' | 'PARTIAL_SUCCESS' | 'NEED_CLARIFICATION' | 'FAILED' | string;
  requirementOutcomes?: RequirementOutcomeType[];
  bizStatus?: string;
  agentIntro?: string;
  dataScopeIntro?: string;
  clarification?: ClarificationInfoType;
  requirementCoverages?: RequirementCoverageType[];
};

export type SubQuestionGroupType = {
  subQuestionId: number;
  requirementId?: number;
  requirementSource?: string;
  requirementDescription?: string;
  requirementCoverageState?: string;
  requirementEvidence?: string;
  rewrittenQuestion: string;
  dataSetId?: number | null;
  dependsOn?: number;
  dependencySlot?: string;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  errorMsg?: string;
  candidateParses: ChatContextType[];
};

export type QueryDataType = {
  chatContext: ChatContextType;
  aggregateInfo: AggregateInfoType;
  queryColumns: ColumnType[];
  queryResults: Record<string, unknown>[];
};

export type ColumnType = {
  authorized: boolean;
  name: string;
  nameEn: string;
  bizName: string;
  showType: string;
  type: string;
  dataFormatType: string;
  dataFormat: {
    decimalPlaces: number;
    needMultiply100: boolean;
  };
  unit: string;
};

export enum SemanticTypeEnum {
  MODEL = 'MODEL',
  DIMENSION = 'DIMENSION',
  METRIC = 'METRIC',
  VALUE = 'VALUE',
  TERM = 'TERM',
}

export const SEMANTIC_TYPE_MAP: Record<SemanticTypeEnum, string> = {
  [SemanticTypeEnum.MODEL]: '数据模型',
  [SemanticTypeEnum.DIMENSION]: '维度',
  [SemanticTypeEnum.METRIC]: '指标',
  [SemanticTypeEnum.VALUE]: '维度值',
  [SemanticTypeEnum.TERM]: '术语',
};

export type HistoryMsgItemType = {
  questionId: number;
  queryText: string;
  parseInfos: ChatContextType[];
  parseTimeCost: ParseTimeCostType;
  queryResult: MsgDataType;
  chatId: number;
  createTime: string;
  feedback: string;
  score: number;
  similarQueries: SimilarQuestionType[];
};

export type HistoryType = {
  hasNextPage: boolean;
  list: HistoryMsgItemType[];
};

export type DrillDownDimensionType = {
  id: number;
  model: number;
  name: string;
  bizName: string;
};

export type SendMsgParamsType = {
  msg: string;
  agentId: number;
  modelId: number;
  filters?: FilterItemType[];
};

export type SimilarQuestionType = {
  queryId: number;
  parseId: number;
  queryText: string;
};

export type ParseTimeCostType = {
  parseStartTime: number;
  parseTime: number;
  sqlTime: number;
};

export type RangeValue = [Dayjs, Dayjs];
