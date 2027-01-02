// chat-ui 纯函数层：从 chat-sdk 组件内提取的可测决策逻辑（无 DOM/无副作用）。
// 每个函数在 chat-logic.test.ts 有对应用例；组件层只做状态编排与渲染。
import dayjs from 'dayjs';
import {
  BizStatusEnum,
  MessageTypeEnum,
  ParseStateEnum,
  SEARCH_EXCEPTION_TIP,
  PARSE_ERROR_TIP,
} from './constants';
import type {
  AgentType,
  ChatContextType,
  ClarificationOptionType,
  ColumnType,
  ConversationDetailType,
  HistoryMsgItemType,
  MessageItem,
  MsgDataType,
  SearchRecommendItem,
  SubQuestionGroupType,
} from './types';

// ---- 环境判定 ----

const MOBILE_UA_RE = /(iPhone|iPod|Android|ios)/i;

/** legacy utils.isMobile 同源正则；UA 可注入便于测试。 */
export function isMobileUA(userAgent: string): boolean {
  return MOBILE_UA_RE.test(userAgent);
}

/** 移动端 /openapi、桌面 /api（legacy Chat/service.ts:5）。 */
export function prefixFor(userAgent: string = window.navigator.userAgent): '/openapi' | '/api' {
  return isMobileUA(userAgent) ? '/openapi' : '/api';
}

// ---- 基础工具 ----

/** className 拼接（替代 classnames 依赖）。 */
export function cx(
  ...parts: Array<string | false | null | undefined | Record<string, boolean | undefined>>
): string {
  return parts
    .flatMap((part) =>
      part && typeof part === 'object'
        ? Object.entries(part)
            .filter(([, on]) => on)
            .map(([className]) => className)
        : part,
    )
    .filter(Boolean)
    .join(' ');
}

/** 深比较（MessageContainer memo 用；替代 lodash.isEqual）。 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== typeof b || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (typeof a === 'object') {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aKeys = Object.keys(aObj);
    const bKeys = Object.keys(bObj);
    if (aKeys.length !== bKeys.length) {
      return false;
    }
    return aKeys.every((key) => deepEqual(aObj[key], bObj[key]));
  }
  return false;
}

/** legacy utils.uuid 同款（len 缺省 8/radix 62）。 */
export function uuid(len = 8, radix = 62): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'.split('');
  const result: string[] = [];
  for (let i = 0; i < len; i++) {
    result[i] = chars[Math.floor(Math.random() * radix)] ?? '0';
  }
  return result.join('');
}

/** 安全 JSON 解析（agent.toolConfig 等字符串字段）。 */
export function jsonParse<T>(config: unknown, defaultReturn: T): T {
  if (typeof config !== 'string') {
    return config as T;
  }
  if (!config) {
    return defaultReturn;
  }
  try {
    return JSON.parse(config) as T;
  } catch {
    return defaultReturn;
  }
}

// ---- 助理选择与模式 ----

/** queryAgentList 后过滤：status===1 且（未指定 agentIds 或命中）（Chat.initAgentList:134-136）。 */
export function filterEnabledAgents(list: AgentType[], agentIds?: number[]): AgentType[] {
  return list.filter(
    (item) => item.status === 1 && (agentIds === undefined || agentIds.includes(item.id)),
  );
}

/** 初始助理决策：initialAgentId/localStorage AGENT_ID 命中优先，否则首个（initAgentList:139-145）。 */
export function pickInitialAgent(
  list: AgentType[],
  initialAgentId?: number,
  storedAgentId?: string | null,
): AgentType | undefined {
  if (list.length === 0) {
    return undefined;
  }
  const wanted = initialAgentId ?? (storedAgentId != null ? +storedAgentId : undefined);
  if (wanted != null) {
    const hit = list.find((item) => item.id === wanted);
    return hit ?? list[0];
  }
  return list[0];
}

export type AgentMode = { isSimpleMode: boolean; isDebugMode: boolean };

/** 精简/调试模式：visualConfig 优先，fallback toolConfig，缺省 false/true；精简时强制关调试（updateAgentConfigMode:98-116）。 */
export function resolveAgentMode(agent: AgentType | undefined): AgentMode {
  const toolConfig = jsonParse<{ simpleMode?: boolean; debugMode?: boolean }>(
    agent?.toolConfig,
    {},
  );
  const visualConfig = agent?.visualConfig;
  const simpleMode = typeof visualConfig?.enableSimpleMode === 'boolean'
    ? visualConfig.enableSimpleMode
    : toolConfig.simpleMode;
  const debugMode = typeof visualConfig?.showDebugInfo === 'boolean'
    ? visualConfig.showDebugInfo
    : toolConfig.debugMode;
  const isSimpleMode = typeof simpleMode === 'boolean' ? simpleMode : false;
  if (isSimpleMode) {
    return { isSimpleMode: true, isDebugMode: false };
  }
  return { isSimpleMode, isDebugMode: typeof debugMode === 'boolean' ? debugMode : true };
}

/** 桌面助理列表可见性：loading 或多于 1 个（Chat render:400）。 */
export function agentListVisible(loading: boolean, count: number): boolean {
  return loading || count > 1;
}

// ---- 提问与助理提及（Chat.onSendMsg:268-305）----

/** “/助理名” 提及匹配：currentMsg[0]==='/' 且 indexOf(name)===1。 */
export function matchAgentByMention(msg: string, list: AgentType[]): AgentType | undefined {
  if (!msg.startsWith('/')) {
    return undefined;
  }
  return list.find((item) => msg.indexOf(item.name) === 1);
}

/** 剥离提及前缀，得到真实提问文本。 */
export function stripAgentMention(msg: string, agent: AgentType): string {
  return msg.replace(`/${agent.name}`, '').trim();
}

export type QuestionMsgInput = {
  msg: string;
  modelId?: number;
  agentId?: number;
  filters?: MessageItem['filters'];
};

/** 组装 QUESTION 消息项（id 由调用方 uuid 生成；modelId===-1 视为未指定）。createTime 供回答卡时间行兜底。 */
export function buildQuestionMsg(input: QuestionMsgInput, mentionAgent?: AgentType): Omit<MessageItem, 'id'> {
  const { msg, modelId, agentId, filters } = input;
  return {
    type: MessageTypeEnum.QUESTION,
    msg,
    msgValue: mentionAgent ? stripAgentMention(msg, mentionAgent) : msg,
    modelId: modelId === -1 ? undefined : modelId,
    agentId: mentionAgent?.id ?? agentId,
    filters,
    createTime: Date.now(),
  };
}

/** 欢迎态消息（sendHelloRsp）。 */
export function buildHelloMsg(agentName: string | undefined): Omit<MessageItem, 'id'> {
  return { type: MessageTypeEnum.AGENT_LIST, msg: agentName ?? '' };
}

// ---- 历史消息（Chat.updateHistoryMsg/convertHistoryMsg）----

export function convertHistoryMsg(list: HistoryMsgItemType[], agentId?: number): MessageItem[] {
  return list.map((item) => {
    const created = dayjs(item.createTime);
    return {
      id: item.questionId,
      questionId: item.questionId,
      type: MessageTypeEnum.QUESTION,
      msg: item.queryText,
      parseInfos: item.parseInfos,
      parseTimeCost: item.parseTimeCost,
      msgData: { ...item.queryResult, similarQueries: item.similarQueries },
      score: item.score,
      agentId,
      createTime: created.isValid() ? created.valueOf() : undefined,
    };
  });
}

/** 历史分页合并：page 1 整体替换，page>1 前插（updateHistoryMsg:228）。 */
export function mergeHistoryPage(list: HistoryMsgItemType[], page: number, existing: MessageItem[], agentId?: number): MessageItem[] {
  return [...convertHistoryMsg(list, agentId), ...(page === 1 ? [] : existing)];
}

// ---- 解析与执行决策（ChatItem）----

/** 解析候选注入 queryId，截前 5（sendMsg:441-444）。 */
export function buildParseInfos(
  parses: ChatContextType[],
  queryId: number,
): ChatContextType[] {
  return parses.slice(0, 5).map((item) => ({ ...item, queryId }));
}

/** 拆解首候补：第一个带 candidateParses 的组的首个解析（sendMsg:354-357）。 */
export function firstCandidateParse(
  groups: SubQuestionGroupType[],
): ChatContextType | undefined {
  return groups.find((group) => group.candidateParses?.length > 0)?.candidateParses?.[0];
}

/** 特殊业务态：非数据/超范围/待澄清（澄清须有 question）（sendMsg:404-411）。 */
export function isSpecialBizStatus(
  bizStatus: string | undefined,
  clarificationQuestion: string | undefined,
): boolean {
  return (
    bizStatus === BizStatusEnum.NON_DATA_QUERY ||
    bizStatus === BizStatusEnum.OUT_OF_SCOPE ||
    (bizStatus === BizStatusEnum.NEED_CLARIFICATION && Boolean(clarificationQuestion))
  );
}

/** 解析失败提示：FAILED 且有 errorMsg 用之，否则通用文案（sendMsg:435）。 */
export function parseFailTip(state: ParseStateEnum | string | undefined, errorMsg?: string): string {
  return state === ParseStateEnum.FAILED && errorMsg ? errorMsg : PARSE_ERROR_TIP;
}

export type ExecuteSource = {
  code: number;
  msg?: string;
  data?: Partial<MsgDataType> | null;
};

export type ExecuteOutcome = {
  tip: string;
  data?: Partial<MsgDataType>;
  valid: boolean;
};

/** 有可渲染数据：列+结果、三种文本态或 textResult 正文（updateData:200-205；P6-2 勘误补 textResult——
 *  legacy 文本态消息 queryColumns 为空时仅靠 textResult 承载正文，漏判会误入 SEARCH_EXCEPTION_TIP 且不渲染）。 */
export function hasDataResponse(data: Partial<MsgDataType> | null | undefined): boolean {
  if (!data) {
    return false;
  }
  return Boolean(
    (data.queryColumns && data.queryColumns.length > 0 && data.queryResults) ||
      data.queryMode === 'WEB_PAGE' ||
      data.queryMode === 'WEB_SERVICE' ||
      data.queryMode === 'PLAIN_TEXT' ||
      data.textResult,
  );
}

/** execute 结果 → 提示/数据/有效性（ChatItem.updateData:172-219 纯化）。 */
export function executeOutcome(res: ExecuteSource): ExecuteOutcome {
  const d = res.data;
  if (res.code === 400 || res.code === 401 || res.code === 403 || res.code === 412) {
    return { tip: res.msg || '', valid: false };
  }
  if (res.code !== 200) {
    return { tip: SEARCH_EXCEPTION_TIP, valid: false };
  }
  if (d && d.queryState !== 'SUCCESS') {
    const tip = d.response && typeof d.response === 'string' ? d.response : SEARCH_EXCEPTION_TIP;
    // requirementOutcomes 存在时保留 data 供结果卡渲染（updateData:196-199）
    if (d.requirementOutcomes?.length) {
      return { tip, data: d, valid: false };
    }
    return { tip, valid: false };
  }
  if (hasDataResponse(d)) {
    return { tip: '', data: d ?? undefined, valid: true };
  }
  return { tip: SEARCH_EXCEPTION_TIP, valid: false };
}

/** 伪流式是否仍在输出（ChatItem poller:274-276）。 */
export function isStillStreaming(summary: Partial<MsgDataType> | null | undefined): boolean {
  if (!summary) {
    return false;
  }
  if (summary.interpretStreaming === true) {
    return true;
  }
  return summary.interpretStreaming === undefined && summary.queryMode == null;
}

/** 轮询合并：摘要无 queryMode 时按字段融合，否则整包替换（poller:261-272）。 */
export function mergeSummaryPoll(
  base: Partial<MsgDataType>,
  summary: Partial<MsgDataType>,
): Partial<MsgDataType> {
  if (summary.queryMode != null) {
    return summary;
  }
  return {
    ...base,
    textSummary: summary.textSummary,
    interpretStatus: summary.interpretStatus ?? base.interpretStatus,
    interpretRelevance: summary.interpretRelevance ?? base.interpretRelevance,
    interpretWarning: summary.interpretWarning ?? base.interpretWarning,
    interpretStreaming: summary.interpretStreaming,
  };
}

/** 重查合并：仅回写重查产出的字段，其余保留原值。 */
export function mergeRequeryData(
  prev: Partial<MsgDataType> | undefined,
  next: Partial<MsgDataType>,
): Partial<MsgDataType> {
  if (!prev) {
    return next;
  }
  return {
    ...prev,
    chatContext: next.chatContext ?? prev.chatContext,
    queryColumns: next.queryColumns ?? prev.queryColumns,
    queryResults: next.queryResults ?? prev.queryResults,
    queryState: next.queryState ?? prev.queryState,
    queryMode: next.queryMode ?? prev.queryMode,
  };
}

/** 实际问句：解析上下文 llmReq 优先（ChatItem:744-747）。 */
export function effectiveQueryText(parseInfo: ChatContextType | undefined, fallback: string): string {
  return (
    parseInfo?.properties?.CONTEXT?.llmReq?.queryText ||
    parseInfo?.properties?.CONTEXT?.queryText ||
    fallback
  );
}

/** 是否拆解结果视图（ChatItem:737-740）。 */
export function isDecompositionResult(
  groups: SubQuestionGroupType[],
  data: Partial<MsgDataType> | undefined,
): boolean {
  return (
    groups.length > 0 || Boolean(data?.decompositionStatus) || Boolean(data?.relatedResults?.length)
  );
}

/** 澄清选项 → 追问文本（ChatItem:726）。 */
export function pickClarificationValue(option: ClarificationOptionType): string {
  return (option.value || option.label || '').trim();
}

// ---- 会话列表（Conversation）----

/** 会话搜索过滤（Conversation:150-155，chatName 包含，大小写不敏感）。 */
export function filterConversations(
  list: ConversationDetailType[],
  keyword: string,
): ConversationDetailType[] {
  const key = keyword.toLowerCase();
  if (key === '') {
    return list;
  }
  return list.filter((item) => item.chatName.toLowerCase().includes(key));
}

/** 会话时间呈现（Conversation.convertTime:102-115，now 注入便于测试）。 */
export function formatConversationTime(date: string | undefined, now: dayjs.Dayjs): string {
  if (!date) {
    return '';
  }
  const input = dayjs(date);
  if (!input.isValid()) {
    return '';
  }
  if (now.diff(input, 'minutes') < 1) {
    return '刚刚';
  }
  if (input.isSame(now, 'day')) {
    return input.format('HH:mm');
  }
  if (input.isSame(now.subtract(1, 'day'), 'day')) {
    return '昨天';
  }
  return input.format('MM/DD');
}

/** 会话删除入口可见性：仅剩一个会话时隐藏——删最后一个后 initData 会立即自动补建同款空会话，
 *  删除按钮属无效供给（点了原地换一个，易被误读为"删不掉"）。total 按未过滤全集计，
 *  搜索筛出的"唯一可见项"仍可删。 */
export function canDeleteConversation(total: number): boolean {
  return total > 1;
}

/** 问题下拉"定位"可用性：在已加载消息中匹配问题文本（仅 QUESTION 消息），
 *  同题重复提问取最后一条（最新回答更可能是用户要回看的）。未命中返回 undefined。 */
export function matchLoadedQuestionId(
  messages: MessageItem[],
  question: string,
): string | number | undefined {
  return messages
    .filter((item) => item.type === MessageTypeEnum.QUESTION && item.msg === question)
    .at(-1)?.id;
}

// ---- 输入联想（ChatFooter）----

/** 联想选项归一：'/' 前缀 → 助理项；否则搜索推荐项（ChatFooter option 组装）。 */
export type FooterSuggestion =
  | { kind: 'agent'; value: string; agent: AgentType }
  | { kind: 'recommend'; value: string; subValue: string; item: SearchRecommendItem };

export function buildFooterSuggestions(
  inputValue: string,
  agentList: AgentType[],
  recommends: SearchRecommendItem[],
): FooterSuggestion[] {
  if (inputValue.startsWith('/')) {
    // '/' 单独输入即列出全部助理(placeholder 承诺"输入 / 切换助理");带关键字时本地包含过滤
    const keyword = inputValue.slice(1).toLowerCase();
    const pool =
      keyword === ''
        ? agentList
        : agentList.filter((agent) => agent.name.toLowerCase().includes(keyword));
    return pool.map((agent) => ({ kind: 'agent' as const, value: `/${agent.name}`, agent }));
  }
  return recommends.slice(0, 10).map((item) => ({
    kind: 'recommend' as const,
    value: item.recommend,
    subValue: item.subRecommend ?? '',
    item,
  }));
}

/** 联想节流期竞态守卫：仅采纳最后一次发起（fetchRef 模式纯化）。 */
export function pickLatestFetch<T>(seqA: number, seqB: number, valueA: T, valueB: T): T {
  return seqB >= seqA ? valueB : valueA;
}

/** 列拆分:showType==='more' 为参考资料列,其余进渲染列(ChatMsg 决策链输入,挂载与重查共用)。 */
export function splitRenderColumns(list: ColumnType[] | undefined): {
  columns: ColumnType[];
  referenceColumn?: ColumnType;
} {
  const safe = list ?? [];
  return {
    columns: safe.filter((item) => item.showType !== 'more'),
    referenceColumn: safe.find((item) => item.showType === 'more'),
  };
}

// ---- Copilot/移动端（P6-1 预留判定；浮窗 P6-4）----

/** Chat 头部精简模式开关可见性：桌面且有当前助理且允许输入（Chat render:413）。 */
export function chatHeaderVisible(
  isMobile: boolean,
  noInput: boolean | undefined,
  hasAgent: boolean,
): boolean {
  return !isMobile && !noInput && hasAgent;
}

// ---- 滚动 ----

/** 消息容器滚动到底/定位（legacy utils.updateMessageContainerScroll 同款时序：100ms 后执行）。 */
export function updateScrollToBottom(nodeId?: string): void {
  setTimeout(() => {
    const element = document.getElementById('messageContainer');
    if (element && element.scrollHeight > element.clientHeight) {
      if (nodeId) {
        const node = document.getElementById(nodeId);
        if (node) {
          element.scrollTop = element.scrollHeight - node.clientHeight - 130;
        }
      } else {
        element.scrollTop = element.scrollHeight;
      }
    }
  }, 100);
}
