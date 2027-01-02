// chat-logic 纯函数单测（P6-1 任务包 DoD：≥20 用例/刀）。
// 占位数据零真实业务名（红线 2）：助理一律「占位助理甲/乙」，会话「占位会话一」。
import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import {
  agentListVisible,
  buildFooterSuggestions,
  buildHelloMsg,
  buildParseInfos,
  buildQuestionMsg,
  canDeleteConversation,
  chatHeaderVisible,
  convertHistoryMsg,
  cx,
  deepEqual,
  effectiveQueryText,
  executeOutcome,
  filterConversations,
  filterEnabledAgents,
  firstCandidateParse,
  formatConversationTime,
  hasDataResponse,
  isDecompositionResult,
  isMobileUA,
  isSpecialBizStatus,
  isStillStreaming,
  jsonParse,
  matchAgentByMention,
  matchLoadedQuestionId,
  mergeHistoryPage,
  mergeRequeryData,
  mergeSummaryPoll,
  parseFailTip,
  pickClarificationValue,
  pickInitialAgent,
  prefixFor,
  resolveAgentMode,
  splitRenderColumns,
  stripAgentMention,
  uuid,
} from './chat-logic';
import { BizStatusEnum, MessageTypeEnum, ParseStateEnum } from './constants';
import type { AgentType, ColumnType, HistoryMsgItemType, MsgDataType, SubQuestionGroupType } from './types';

/** 列桩：hasDataResponse 只读长度，其余字段略去。 */
const col = (name: string) => ({ name }) as unknown as ColumnType;

function agent(partial: Partial<AgentType>): AgentType {
  return {
    id: 1,
    name: '占位助理甲',
    description: '占位描述',
    examples: [],
    status: 1,
    enableSearch: 0,
    enableFeedback: 0,
    toolConfig: '',
    chatAppConfig: {},
    modelConfig: null,
    multiTurnConfig: null,
    dataSetIds: [],
    ...partial,
  };
}

const AGENT_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1';

describe('环境判定', () => {
  it('isMobileUA 桌面 UA 为 false', () => {
    expect(isMobileUA(AGENT_DESKTOP_UA)).toBe(false);
  });
  it('isMobileUA iPhone/Android 命中', () => {
    expect(isMobileUA(MOBILE_UA)).toBe(true);
    expect(isMobileUA('Mozilla/5.0 (Linux; Android 14) Chrome/120')).toBe(true);
  });
  it('prefixFor 桌面 /api、移动 /openapi', () => {
    expect(prefixFor(AGENT_DESKTOP_UA)).toBe('/api');
    expect(prefixFor(MOBILE_UA)).toBe('/openapi');
  });
});

describe('基础工具', () => {
  it('cx 过滤空值拼接', () => {
    expect(cx('a', false, undefined, 'b', null, 'c')).toBe('a b c');
  });
  it('deepEqual 嵌套对象/数组/原始值', () => {
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual(null, undefined)).toBe(false);
    expect(deepEqual('x', 'x')).toBe(true);
  });
  it('uuid 缺省 8 位、字符集受限、len 可定制', () => {
    const value = uuid();
    expect(value).toHaveLength(8);
    expect(value).toMatch(/^[0-9A-Za-z]+$/);
    expect(uuid(12)).toHaveLength(12);
  });
  it('jsonParse 非串原样/空串默认/坏 JSON 默认/好 JSON 解析', () => {
    expect(jsonParse({ a: 1 }, {})).toEqual({ a: 1 });
    expect(jsonParse('', 'dft')).toBe('dft');
    expect(jsonParse('{bad', 'dft')).toBe('dft');
    expect(jsonParse('{"simpleMode":true}', {})).toEqual({ simpleMode: true });
  });
});

describe('助理选择与模式', () => {
  it('filterEnabledAgents 过滤停用与 agentIds 白名单', () => {
    const list = [
      agent({ id: 1, status: 1 }),
      agent({ id: 2, status: 0, name: '占位助理乙' }),
      agent({ id: 3, status: 1, name: '占位助理丙' }),
    ];
    expect(filterEnabledAgents(list).map((item) => item.id)).toEqual([1, 3]);
    expect(filterEnabledAgents(list, [3]).map((item) => item.id)).toEqual([3]);
    expect(filterEnabledAgents(list, [])).toEqual([]);
  });
  it('pickInitialAgent：显式 id 优先、存储 id 命中、未命中回落首个、空列表 undefined', () => {
    const list = [agent({ id: 7, name: '占位助理甲' }), agent({ id: 8, name: '占位助理乙' })];
    expect(pickInitialAgent(list, 8)?.id).toBe(8);
    expect(pickInitialAgent(list, undefined, '7')?.id).toBe(7);
    expect(pickInitialAgent(list, 99)?.id).toBe(7);
    expect(pickInitialAgent(list, undefined, '99')?.id).toBe(7);
    expect(pickInitialAgent(list, undefined, null)?.id).toBe(7);
    expect(pickInitialAgent([], 1)).toBeUndefined();
  });
  it('resolveAgentMode：visualConfig 优先，缺省 false/true，精简强制关调试', () => {
    expect(resolveAgentMode(agent({}))).toEqual({ isSimpleMode: false, isDebugMode: true });
    expect(
      resolveAgentMode(agent({ visualConfig: { enableSimpleMode: true, showDebugInfo: true } })),
    ).toEqual({ isSimpleMode: true, isDebugMode: false });
    expect(
      resolveAgentMode(
        agent({ toolConfig: JSON.stringify({ simpleMode: false, debugMode: false }) }),
      ),
    ).toEqual({ isSimpleMode: false, isDebugMode: false });
    expect(resolveAgentMode(agent({ toolConfig: 'not-json' }))).toEqual({
      isSimpleMode: false,
      isDebugMode: true,
    });
  });
  it('agentListVisible：loading 或多于 1 个', () => {
    expect(agentListVisible(true, 1)).toBe(true);
    expect(agentListVisible(false, 1)).toBe(false);
    expect(agentListVisible(false, 2)).toBe(true);
  });
});

describe('提问与提及', () => {
  it('matchAgentByMention：仅 “/” 开头且名字命中位置 1', () => {
    const list = [agent({ id: 5, name: '占位助理甲' })];
    expect(matchAgentByMention('/占位助理甲 帮我查', list)?.id).toBe(5);
    expect(matchAgentByMention('占位助理甲', list)).toBeUndefined();
    expect(matchAgentByMention('/占位助理乙', [agent({ id: 5, name: '占位助理乙' })])?.id).toBe(5);
  });
  it('stripAgentMention 剥前缀并去空白', () => {
    expect(stripAgentMention('/占位助理甲 近七天销售额', agent({ name: '占位助理甲' }))).toBe(
      '近七天销售额',
    );
  });
  it('buildQuestionMsg：modelId -1 归 undefined，提及剥离进 msgValue', () => {
    const mention = agent({ id: 5, name: '占位助理甲' });
    const item = buildQuestionMsg({ msg: '/占位助理甲 近七天销售额', modelId: -1, agentId: 3 }, mention);
    expect(item.type).toBe('question');
    expect(item.msgValue).toBe('近七天销售额');
    expect(item.modelId).toBeUndefined();
    expect(item.agentId).toBe(5);
    const plain = buildQuestionMsg({ msg: '近七天销售额', modelId: 2, agentId: 3 });
    expect(plain.msgValue).toBe('近七天销售额');
    expect(plain.modelId).toBe(2);
    expect(plain.agentId).toBe(3);
  });
  it('buildHelloMsg 携带助理名', () => {
    expect(buildHelloMsg('占位助理甲')).toEqual({ type: 'agentList', msg: '占位助理甲' });
  });
});

describe('历史消息', () => {
  const history: HistoryMsgItemType[] = [
    {
      questionId: 11,
      queryText: '占位问题一',
      parseInfos: [],
      parseTimeCost: { parseStartTime: 0, parseTime: 1, sqlTime: 1 },
      queryResult: { queryId: 1, queryState: 'SUCCESS', textSummary: '占位结论' } as MsgDataType,
      chatId: 1,
      createTime: '2026-12-28 10:00:00',
      feedback: '',
      score: 0,
      similarQueries: [{ queryId: 1, parseId: 1, queryText: '占位相似问' }],
    },
  ];
  it('convertHistoryMsg 映射字段并合入 similarQueries', () => {
    const items = convertHistoryMsg(history, 9);
    expect(items[0]).toMatchObject({ id: 11, type: 'question', msg: '占位问题一', agentId: 9 });
    expect(items[0]?.msgData?.similarQueries?.[0]?.queryText).toBe('占位相似问');
  });
  it('mergeHistoryPage：第 1 页替换，第 2 页前插', () => {
    const existing = [{ id: 'live', type: MessageTypeEnum.QUESTION, msg: '占位新问' }];
    expect(mergeHistoryPage(history, 1, existing)).toHaveLength(1);
    const merged = mergeHistoryPage(history, 2, existing);
    expect(merged).toHaveLength(2);
    expect(merged[0]?.id).toBe(11);
    expect(merged[1]?.id).toBe('live');
  });
});

describe('解析与执行决策', () => {
  it('buildParseInfos 注入 queryId 且截前 5', () => {
    const parses = Array.from({ length: 7 }, (_, i) => ({ id: i + 1 }) as ChatContextTypeStub);
    const infos = buildParseInfos(parses as never, 42);
    expect(infos).toHaveLength(5);
    expect(infos.every((info) => info.queryId === 42)).toBe(true);
  });
  it('firstCandidateParse 取首个非空组的第一个候补', () => {
    const groups: SubQuestionGroupType[] = [
      { subQuestionId: 1, rewrittenQuestion: 'q1', status: 'PENDING', candidateParses: [] },
      {
        subQuestionId: 2,
        rewrittenQuestion: 'q2',
        status: 'PENDING',
        candidateParses: [{ id: 9 } as ChatContextTypeStub as never],
      },
    ];
    expect(firstCandidateParse(groups)?.id).toBe(9);
    expect(firstCandidateParse([])).toBeUndefined();
  });
  it('isSpecialBizStatus 三特殊态与澄清守卫', () => {
    expect(isSpecialBizStatus(BizStatusEnum.NON_DATA_QUERY, undefined)).toBe(true);
    expect(isSpecialBizStatus(BizStatusEnum.OUT_OF_SCOPE, undefined)).toBe(true);
    expect(isSpecialBizStatus(BizStatusEnum.NEED_CLARIFICATION, '请明确口径')).toBe(true);
    expect(isSpecialBizStatus(BizStatusEnum.NEED_CLARIFICATION, undefined)).toBe(false);
    expect(isSpecialBizStatus(BizStatusEnum.NONE, undefined)).toBe(false);
  });
  it('parseFailTip：FAILED 且有 errorMsg 用原文，否则通用文案', () => {
    expect(parseFailTip(ParseStateEnum.FAILED, '占位解析错误')).toBe('占位解析错误');
    expect(parseFailTip(ParseStateEnum.FAILED, undefined)).toBe(
      '问题解析失败，请更换问法或稍后再试',
    );
    expect(parseFailTip(ParseStateEnum.COMPLETED, '占位解析错误')).toBe(
      '问题解析失败，请更换问法或稍后再试',
    );
  });
  it('hasDataResponse：列+结果 或 三文本态', () => {
    expect(hasDataResponse({ queryColumns: [col('c')], queryResults: [{}] })).toBe(true);
    expect(hasDataResponse({ queryColumns: [], queryResults: [] })).toBe(false);
    expect(hasDataResponse({ queryMode: 'WEB_PAGE' })).toBe(true);
    expect(hasDataResponse({ queryMode: 'PLAIN_TEXT' })).toBe(true);
    expect(hasDataResponse(null)).toBe(false);
  });
  it('executeOutcome：400/401/412 透传 msg，非 200 通用失败', () => {
    expect(executeOutcome({ code: 401, msg: '登录态失效' })).toEqual({
      tip: '登录态失效',
      valid: false,
    });
    expect(executeOutcome({ code: 500 })).toEqual({
      tip: '查询失败，请稍后重试',
      valid: false,
    });
  });
  it('executeOutcome：非 SUCCESS 取 response 字符串，requirementOutcomes 保留 data', () => {
    const outcome = executeOutcome({
      code: 200,
      data: { queryState: 'EMPTY', response: '占位空结果说明' },
    });
    expect(outcome).toEqual({ tip: '占位空结果说明', valid: false });
    const keep = executeOutcome({
      code: 200,
      data: { queryState: 'EMPTY', requirementOutcomes: [{ state: 'UNQUERIED' }] },
    });
    expect(keep.data).toBeDefined();
  });
  it('executeOutcome：SUCCESS 且有数据 valid=true；SUCCESS 无数据通用失败', () => {
    expect(
      executeOutcome({ code: 200, data: { queryState: 'SUCCESS', queryColumns: [col('c')], queryResults: [{}] } }),
    ).toEqual({ tip: '', valid: true, data: expect.objectContaining({ queryState: 'SUCCESS' }) });
    expect(executeOutcome({ code: 200, data: { queryState: 'SUCCESS' } }).tip).toBe(
      '查询失败，请稍后重试',
    );
  });
  it('isStillStreaming：true/undefined+无 queryMode 流式中，false/有 queryMode 停止', () => {
    expect(isStillStreaming({ interpretStreaming: true })).toBe(true);
    expect(isStillStreaming({})).toBe(true);
    expect(isStillStreaming({ interpretStreaming: false })).toBe(false);
    expect(isStillStreaming({ queryMode: 'TABLE' })).toBe(false);
    expect(isStillStreaming(null)).toBe(false);
  });
  it('mergeSummaryPoll：无 queryMode 字段融合保留基线，有 queryMode 整包替换', () => {
    const base = { textSummary: 'a', interpretStatus: 'PASS', queryMode: 'TABLE' } as Partial<MsgDataType>;
    const merged = mergeSummaryPoll(base, { textSummary: 'ab' });
    expect(merged.textSummary).toBe('ab');
    expect(merged.interpretStatus).toBe('PASS');
    expect(merged.queryMode).toBe('TABLE');
    const replaced = mergeSummaryPoll(base, { textSummary: 'x', queryMode: 'METRIC_CARD' });
    expect(replaced).toEqual({ textSummary: 'x', queryMode: 'METRIC_CARD' });
  });
  it('mergeRequeryData：白名单回写，queryId/推荐维度/解读/告警等保留原值', () => {
    const prev = {
      queryId: 2,
      recommendedDimensions: [{ id: 3, name: '占位维度甲' }],
      textSummary: '解读',
      interpretWarning: '告警',
      queryAuthorization: { message: '授权' },
      queryColumns: [{ name: '旧列' }],
      queryResults: [{ a: 1 }],
    } as unknown as Partial<MsgDataType>;
    const next = {
      chatContext: { id: 1, dimensions: [{ name: '占位维度甲' }] },
      queryColumns: [{ name: '新列' }],
      queryResults: [{ a: 2 }],
      queryState: 'SUCCESS',
      queryMode: 'METRIC_CARD',
      queryId: null,
      recommendedDimensions: null,
      textSummary: null,
      interpretWarning: null,
    } as unknown as Partial<MsgDataType>;
    const merged = mergeRequeryData(prev, next);
    expect(merged.queryId).toBe(2);
    expect(merged.recommendedDimensions).toEqual([{ id: 3, name: '占位维度甲' }]);
    expect(merged.textSummary).toBe('解读');
    expect(merged.interpretWarning).toBe('告警');
    expect(merged.queryAuthorization).toEqual({ message: '授权' });
    expect(merged.queryColumns).toEqual([{ name: '新列' }]);
    expect(merged.queryResults).toEqual([{ a: 2 }]);
    expect(merged.queryState).toBe('SUCCESS');
    expect(prev.queryColumns).toEqual([{ name: '旧列' }]);
  });
  it('mergeRequeryData：白名单字段为 null/缺省时回退原值，prev 为空直通 next', () => {
    const prev = {
      queryState: 'SUCCESS',
      queryMode: 'TABLE',
      chatContext: { id: 9 },
    } as unknown as Partial<MsgDataType>;
    const merged = mergeRequeryData(prev, {
      queryState: null,
      queryColumns: [{ name: '新列' }],
    } as unknown as Partial<MsgDataType>);
    expect(merged.queryState).toBe('SUCCESS');
    expect(merged.queryMode).toBe('TABLE');
    expect(merged.queryColumns).toEqual([{ name: '新列' }]);
    const next = { queryId: 7, queryResults: [] } as Partial<MsgDataType>;
    expect(mergeRequeryData(undefined, next)).toBe(next);
  });
  it('effectiveQueryText：llmReq > CONTEXT > 回退原文', () => {
    expect(
      effectiveQueryText(
        { properties: { CONTEXT: { llmReq: { queryText: '改写问' } } } } as never,
        '原问',
      ),
    ).toBe('改写问');
    expect(effectiveQueryText({ properties: {} } as never, '原问')).toBe('原问');
    expect(effectiveQueryText(undefined, '原问')).toBe('原问');
  });
  it('isDecompositionResult 三入口', () => {
    expect(isDecompositionResult([{} as SubQuestionGroupType], undefined)).toBe(true);
    expect(isDecompositionResult([], { decompositionStatus: 'COMPLETED' })).toBe(true);
    expect(isDecompositionResult([], { relatedResults: [] })).toBe(false);
    expect(isDecompositionResult([], undefined)).toBe(false);
  });
  it('pickClarificationValue：value 优先回退 label，去空白', () => {
    expect(pickClarificationValue({ value: ' 选项A ', label: '选项B' })).toBe('选项A');
    expect(pickClarificationValue({ value: '', label: ' 选项B ' })).toBe('选项B');
  });
});

describe('会话列表', () => {
  const conversations = [
    { chatId: 1, chatName: '占位会话一', lastTime: '2026-12-28 10:00:00' },
    { chatId: 2, chatName: '销售专题', lastTime: '2026-12-27 09:00:00' },
  ] as never[];
  it('filterConversations 大小写不敏感包含匹配', () => {
    expect(filterConversations(conversations, '销售')).toHaveLength(1);
    expect(filterConversations(conversations, '')).toHaveLength(2);
  });
  it('canDeleteConversation 仅剩一个会话时隐藏删除入口(删除最后一个会自动补建同款空会话)', () => {
    expect(canDeleteConversation(0)).toBe(false);
    expect(canDeleteConversation(1)).toBe(false);
    expect(canDeleteConversation(2)).toBe(true);
  });
  it('formatConversationTime：刚刚/当天/昨天/更早/空值', () => {
    const now = dayjs('2026-12-28 15:30:00');
    expect(formatConversationTime('2026-12-28 15:29:40', now)).toBe('刚刚');
    expect(formatConversationTime('2026-12-28 09:00:00', now)).toBe('09:00');
    expect(formatConversationTime('2026-12-27 09:00:00', now)).toBe('昨天');
    expect(formatConversationTime('2026-12-01 09:00:00', now)).toBe('12/01');
    expect(formatConversationTime('', now)).toBe('');
    expect(formatConversationTime('bad-date', now)).toBe('');
  });
});

describe('输入联想与头部', () => {
  const agents = [agent({ id: 1, name: '占位助理甲' }), agent({ id: 2, name: '占位助理乙' })];
  it('buildFooterSuggestions：/ 前缀出助理项并按关键字过滤,单独 / 列出全部', () => {
    const options = buildFooterSuggestions('/占位', agents, []);
    expect(options).toHaveLength(2);
    expect(options[0]).toMatchObject({ kind: 'agent', value: '/占位助理甲' });
    expect(buildFooterSuggestions('/乙', agents, [])).toHaveLength(1);
    expect(buildFooterSuggestions('/', agents, []).map((o) => o.value)).toEqual([
      '/占位助理甲',
      '/占位助理乙',
    ]);
  });
  it('buildFooterSuggestions：普通输入出推荐项（截 10）', () => {
    const recommends = Array.from({ length: 12 }, (_, i) => ({
      recommend: `占位推荐${i}`,
      subRecommend: '',
    }));
    const options = buildFooterSuggestions('销', agents, recommends);
    expect(options).toHaveLength(10);
    expect(options[0]).toMatchObject({ kind: 'recommend', value: '占位推荐0' });
  });
  it('chatHeaderVisible：仅桌面、允许输入且有助理时显示', () => {
    expect(chatHeaderVisible(false, false, true)).toBe(true);
    expect(chatHeaderVisible(true, false, true)).toBe(false);
    expect(chatHeaderVisible(false, true, true)).toBe(false);
    expect(chatHeaderVisible(false, false, false)).toBe(false);
  });
});

type ChatContextTypeStub = { id: number; queryId?: number };

describe('splitRenderColumns', () => {
  const renderCol = (name: string) => ({ name, showType: 'CATEGORY' }) as unknown as ColumnType;
  const moreCol = (name: string) => ({ name, showType: 'more' }) as unknown as ColumnType;

  it("showType==='more' 归参考列,其余进渲染列,保序", () => {
    const list = [renderCol('占位列甲'), moreCol('占位参考列'), renderCol('占位列乙')];
    const split = splitRenderColumns(list);
    expect(split.columns.map((c) => c.name)).toEqual(['占位列甲', '占位列乙']);
    expect(split.referenceColumn?.name).toBe('占位参考列');
  });

  it('无 more 列时 referenceColumn 为 undefined;undefined 入参归空数组', () => {
    expect(splitRenderColumns([renderCol('占位列甲')])).toEqual({
      columns: [renderCol('占位列甲')],
      referenceColumn: undefined,
    });
    expect(splitRenderColumns(undefined)).toEqual({ columns: [], referenceColumn: undefined });
  });
});

describe('matchLoadedQuestionId', () => {
  const q = (id: string | number, msg: string) => ({
    id,
    type: MessageTypeEnum.QUESTION,
    msg,
  });

  it('命中唯一匹配返回其消息 id', () => {
    const list = [q('a', '占位问题一'), q('b', '占位问题二')];
    expect(matchLoadedQuestionId(list as never, '占位问题二')).toBe('b');
  });

  it('同题重复提问取最后一条（最新回答优先回看）', () => {
    const list = [q('old', '占位问题一'), q('new', '占位问题一')];
    expect(matchLoadedQuestionId(list as never, '占位问题一')).toBe('new');
  });

  it('未加载/不存在的问题返回 undefined', () => {
    expect(matchLoadedQuestionId([q('a', '占位问题一')] as never, '占位问题三')).toBeUndefined();
    expect(matchLoadedQuestionId([] as never, '占位问题一')).toBeUndefined();
  });

  it('跳过非 QUESTION 消息（欢迎态/回答态）', () => {
    const list = [
      { id: 'hello', type: MessageTypeEnum.AGENT_LIST, msg: '占位问题一' },
      q('a', '占位问题二'),
    ];
    expect(matchLoadedQuestionId(list as never, '占位问题一')).toBeUndefined();
    expect(matchLoadedQuestionId(list as never, '占位问题二')).toBe('a');
  });
});
