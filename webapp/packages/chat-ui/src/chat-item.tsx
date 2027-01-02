// 单条问答编排：chat-sdk components/ChatItem P6-1 子集等价移植。
// 覆盖：parse 主链（selected/candidate 切换 + subQuestionGroups 拆解 + 三特殊态）+ execute
// 主链 + 伪流式轮询 + 历史消息回放（initChatItem）。
// P6-2 补：Tools 行（评分/导出/重查 deleteQuery）、SimilarQuestionItem、queryData 刷新、
// FilterSection（维度/筛选/日期/实体切换）。P6-3 补：PipelineDebugPanel。
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import type { ECharts } from 'echarts/core';
import {
  chatExecute,
  chatParse,
  executeDecomposed,
  exportQueryExcel,
  getExecuteSummary,
  updateQAFeedback,
} from './service';
import {
  buildParseInfos,
  cx,
  executeOutcome,
  firstCandidateParse,
  isDecompositionResult,
  isSpecialBizStatus,
  isStillStreaming,
  mergeSummaryPoll,
  mergeRequeryData,
  parseFailTip,
  pickClarificationValue,
} from './chat-logic';
import {
  BizStatusEnum,
  SEARCH_EXCEPTION_TIP,
  SUMMARY_POLL_INTERVAL_MS,
  SUMMARY_POLL_MAX_ATTEMPTS,
} from './constants';
import type {
  AgentType,
  ApiResult,
  ChatContextType,
  ClarificationInfoType,
  FilterItemType,
  MsgDataType,
  ParseDataType,
  ParseTimeCostType,
  SubQuestionGroupType,
} from './types';
import { ParseTip } from './components/parse-tip';
import { ExecuteItem } from './components/execute-item';
import { DecompositionResults } from './components/decomposition-results';
import { Tools } from './components/tools';
import { ChartItemContext, type ChartRegistry } from './chat-item-context';

// 调试面板独立懒块（chat-debug，manualChunks msg-debug-panel 规则）——
// EXACT_NODE_META 静态映射表较大，不进 chat-ui 主懒 chunk（40KB 限额零余量）。
const DebugPanelLazy = lazy(() => import('./components/debug-panel'));

type Props = {
  msg: string;
  conversationId?: number;
  questionId?: number;
  modelId?: number;
  agentId?: number;
  score?: number;
  filter?: FilterItemType[];
  parseInfos?: ChatContextType[];
  parseTimeCostValue?: ParseTimeCostType;
  /** 提问时间(epoch ms)：时间行兜底（非数据问答等 parseStartTime 缺失场景），保证所有回复卡都有时间 */
  createTime?: number;
  msgData?: MsgDataType;
  chartIndex?: number;
  triggerResize?: boolean;
  isDeveloper?: boolean;
  isSimpleMode?: boolean;
  isDebugMode?: boolean;
  currentAgent?: AgentType;
  onMsgDataLoaded?: (data: MsgDataType, valid: boolean, isRefresh?: boolean) => void;
  onSendMsg?: (msg: string) => void;
};

export function ChatItem({
  msg,
  conversationId,
  modelId,
  agentId,
  filter,
  parseInfos,
  parseTimeCostValue,
  createTime,
  msgData,
  chartIndex = 0,
  questionId,
  score,
  isDeveloper,
  isDebugMode,
  triggerResize,
  isSimpleMode,
  currentAgent,
  onMsgDataLoaded,
  onSendMsg,
}: Props) {
  const [parseLoading, setParseLoading] = useState(false);
  const [parseTimeCost, setParseTimeCost] = useState<ParseTimeCostType>();
  const [parseInfo, setParseInfo] = useState<ChatContextType>();
  const [parseInfoOptions, setParseInfoOptions] = useState<ChatContextType[]>([]);
  const [parseTip, setParseTip] = useState('');
  const [executeMode, setExecuteMode] = useState(false);
  const [preParseMode, setPreParseMode] = useState(false);
  const [executeLoading, setExecuteLoading] = useState(false);
  const [executeTip, setExecuteTip] = useState('');
  const [executeErrorMsg, setExecuteErrorMsg] = useState('');
  const [data, setData] = useState<Partial<MsgDataType>>();
  const [dataCache, setDataCache] = useState<Record<number, { tip: string; data?: Partial<MsgDataType> }>>({});
  const [decompositionGroups, setDecompositionGroups] = useState<SubQuestionGroupType[]>([]);
  const [decompositionError, setDecompositionError] = useState('');
  const [decompositionWarning, setDecompositionWarning] = useState('');
  const [bizStatus, setBizStatus] = useState<string>(BizStatusEnum.NONE);
  const [agentIntro, setAgentIntro] = useState('');
  const [dataScopeIntro, setDataScopeIntro] = useState('');
  const [clarification, setClarification] = useState<ClarificationInfoType | undefined>(undefined);
  const [selectedClarificationOption, setSelectedClarificationOption] = useState('');
  const summaryPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSummaryPollTimer = () => {
    if (summaryPollTimerRef.current) {
      clearTimeout(summaryPollTimerRef.current);
      summaryPollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearSummaryPollTimer();
    };
  }, []);

  const absorbExecuteResult = (res: ApiResult<MsgDataType>): boolean => {
    const outcome = executeOutcome(res);
    setExecuteTip(outcome.tip);
    setExecuteErrorMsg(res.data?.errorMsg ?? '');
    if (res.data?.chatContext) {
      setDataCache((prev) => ({
        ...prev,
        [res.data!.chatContext!.id!]: { tip: outcome.tip, data: outcome.data },
      }));
    }
    if (outcome.data) {
      setData(outcome.data);
      return outcome.valid;
    }
    return false;
  };

  const onExecute = async (
    parseInfoValue: ChatContextType,
    parseInfosValue?: ChatContextType[],
    isRefresh = false,
  ) => {
    setExecuteMode(true);
    setExecuteLoading(true);
    try {
      const res = await chatExecute(msg, conversationId ?? 0, parseInfoValue, agentId, true);
      const valid = absorbExecuteResult(res);
      onMsgDataLoaded?.(
        { ...res.data, parseInfos: parseInfosValue, queryId: parseInfoValue.queryId },
        valid,
        isRefresh,
      );
      // 伪流式：interpretStreaming 时轮询 getExecuteSummary 合并解读文本
      const queryId = parseInfoValue.queryId;
      clearSummaryPollTimer();
      if (queryId != null && res.data?.queryState !== 'INVALID' && res.data?.interpretStreaming) {
        const poll = async (baseData: Partial<MsgDataType>, targetQueryId: number, attempt: number) => {
          if (attempt >= SUMMARY_POLL_MAX_ATTEMPTS) {
            clearSummaryPollTimer();
            return;
          }
          try {
            const res2 = await getExecuteSummary(targetQueryId);
            const summary = res2?.data;
            if (!summary) {
              clearSummaryPollTimer();
              return;
            }
            const merged = mergeSummaryPoll(baseData, summary);
            setData(merged);
            if (isStillStreaming(summary)) {
              summaryPollTimerRef.current = setTimeout(
                () => poll(baseData, targetQueryId, attempt + 1),
                SUMMARY_POLL_INTERVAL_MS,
              );
            } else {
              clearSummaryPollTimer();
            }
          } catch {
            clearSummaryPollTimer();
          }
        };
        summaryPollTimerRef.current = setTimeout(
          () => poll(res.data as Partial<MsgDataType>, queryId, 0),
          SUMMARY_POLL_INTERVAL_MS,
        );
      }
    } catch {
      setExecuteTip(SEARCH_EXCEPTION_TIP);
    } finally {
      setExecuteLoading(false);
    }
  };

  const sendMsg = async () => {
    setParseLoading(true);
    let parseData: ApiResult<ParseDataType> | undefined;
    try {
      parseData = await chatParse({
        queryText: msg,
        chatId: conversationId,
        modelId,
        agentId,
        filters: filter,
      });
    } catch {
      setParseLoading(false);
      setParseTip(SEARCH_EXCEPTION_TIP);
      return;
    }
    setParseLoading(false);
    const { code, data: parseResult } = parseData ?? {};
    const {
      state,
      selectedParses,
      candidateParses,
      queryId,
      parseTimeCost: parseTimeCostValue,
      errorMsg,
      subQuestionGroups,
      decompositionWarning: parseWarning,
      bizStatus: parseBizStatus,
      agentIntro: parseAgentIntro,
      dataScopeIntro: parseDataScopeIntro,
      clarification: parseClarification,
    } = parseResult ?? {};
    setDecompositionWarning(parseWarning ?? '');
    setBizStatus(parseBizStatus ?? BizStatusEnum.NONE);
    setAgentIntro(parseAgentIntro ?? '');
    setDataScopeIntro(parseDataScopeIntro ?? '');
    setClarification(parseClarification);
    setSelectedClarificationOption('');

    // 拆解链：subQuestionGroups → executeDecomposed 一次执行（sendMsg:348-398）
    if (code === 200 && subQuestionGroups?.length) {
      setDecompositionGroups(subQuestionGroups);
      setDecompositionError('');
      setParseTimeCost(parseTimeCostValue);
      setParseInfoOptions([]);
      setExecuteMode(true);
      setExecuteTip('');
      if (queryId == null) {
        setExecuteLoading(false);
        setDecompositionError('缺少拆解查询标识，无法执行子问题。');
        return;
      }
      const firstCandidate = firstCandidateParse(subQuestionGroups);
      setParseInfo(firstCandidate ? { ...firstCandidate, queryId } : undefined);
      setExecuteLoading(true);
      try {
        const executeResp = await executeDecomposed({
          queryText: msg,
          chatId: conversationId,
          agentId,
          queryId,
          filters: filter,
        });
        if (executeResp.code === 200 && executeResp.data) {
          setData(executeResp.data);
          setDecompositionWarning(executeResp.data.decompositionWarning ?? (parseWarning ?? ''));
          setExecuteErrorMsg(executeResp.data.errorMsg ?? '');
          onMsgDataLoaded?.(
            {
              ...executeResp.data,
              parseInfos: subQuestionGroups
                .flatMap((group) => group.candidateParses ?? [])
                .map((item) => ({ ...item, queryId })),
              queryId,
            },
            executeResp.data.queryState === 'SUCCESS',
          );
        } else {
          setDecompositionError(executeResp.msg || SEARCH_EXCEPTION_TIP);
        }
      } catch {
        setDecompositionError(SEARCH_EXCEPTION_TIP);
      } finally {
        setExecuteLoading(false);
      }
      return;
    }

    setDecompositionGroups([]);
    setDecompositionError('');
    const parses = selectedParses?.concat(candidateParses ?? []) ?? [];
    const isActiveClarification =
      parseBizStatus === BizStatusEnum.NEED_CLARIFICATION && Boolean(parseClarification?.question);
    if (
      code === 200 &&
      isSpecialBizStatus(parseBizStatus, parseClarification?.question) &&
      (parseBizStatus !== BizStatusEnum.NEED_CLARIFICATION || isActiveClarification)
    ) {
      setExecuteMode(false);
      setParseInfo({ queryId } as ChatContextType);
      onMsgDataLoaded?.(
        {
          queryId,
          queryText: msg,
          queryState: 'INVALID',
          bizStatus: parseBizStatus,
          agentIntro: parseAgentIntro,
          dataScopeIntro: parseDataScopeIntro,
          clarification: parseClarification,
          decompositionWarning: parseWarning,
        } as MsgDataType,
        false,
      );
      return;
    }
    if (
      code !== 200 ||
      state === 'FAILED' ||
      !parses.length ||
      (!parses[0]?.properties?.type && !parses[0]?.queryMode)
    ) {
      setParseTip(parseFailTip(state, errorMsg));
      setParseInfo({ queryId } as ChatContextType);
      return;
    }
    const parseInfosValue = buildParseInfos(parses, queryId ?? 0);
    const needsFeedbackConfirm = currentAgent?.enableFeedback === 1 && parseInfosValue.length > 1;
    if (needsFeedbackConfirm) {
      setPreParseMode(true);
    }
    setParseInfoOptions(parseInfosValue);
    const parseInfoValue = parseInfosValue[0] as ChatContextType;
    if (!needsFeedbackConfirm) {
      setParseInfo(parseInfoValue);
    }
    setParseTimeCost(parseTimeCostValue);
    if (!needsFeedbackConfirm) {
      void onExecute(parseInfoValue, parseInfosValue);
    }
  };

  // 历史消息回放 / 新问题触发（initChatItem:465-510）
  const initChatItem = (msgValue: string, itemData: MsgDataType | undefined) => {
    if (itemData) {
      setDecompositionWarning(itemData.decompositionWarning ?? '');
      setBizStatus(itemData.bizStatus ?? BizStatusEnum.NONE);
      setAgentIntro(itemData.agentIntro ?? '');
      setDataScopeIntro(itemData.dataScopeIntro ?? '');
      setClarification(itemData.clarification);
      setSelectedClarificationOption('');
      const isDecomposed = Boolean(itemData.decompositionStatus || itemData.relatedResults?.length);
      const isActiveClarification =
        itemData.bizStatus === BizStatusEnum.NEED_CLARIFICATION &&
        Boolean(itemData.clarification?.question);
      const isRejected =
        itemData.bizStatus === BizStatusEnum.NON_DATA_QUERY ||
        itemData.bizStatus === BizStatusEnum.OUT_OF_SCOPE ||
        isActiveClarification;
      const options = isDecomposed
        ? []
        : parseInfos && parseInfos.length > 0
          ? parseInfos.map((item) => ({ ...item, queryId: itemData.queryId }))
          : isRejected
            ? []
            : itemData.chatContext
              ? [{ ...itemData.chatContext, queryId: itemData.queryId }]
              : [];
      const first = options[0];
      setParseInfoOptions(options);
      setParseInfo(first);
      setParseTimeCost(parseTimeCostValue);
      setExecuteMode(!isRejected);
      if (isRejected) {
        return;
      }
      if (isDecomposed) {
        setData(itemData);
        setExecuteTip('');
        setExecuteErrorMsg(itemData.errorMsg ?? '');
      } else {
        absorbExecuteResult({ code: 200, data: itemData, msg: 'success' });
      }
    } else if (msgValue) {
      void sendMsg();
    }
  };

  const initedRef = useRef(false);
  useEffect(() => {
    if (initedRef.current) {
      return;
    }
    if (data !== undefined || executeTip !== '' || parseLoading) {
      return;
    }
    initedRef.current = true;
    initChatItem(msg, msgData);
  });

  const onSelectParseInfo = (parseInfoValue: ChatContextType) => {
    if (preParseMode) {
      // 反馈确认模式：选中即按该解析重新 parse 并执行（onExpandSelectParseInfo 精简版）
      setPreParseMode(false);
      void (async () => {
        setParseLoading(true);
        try {
          const res = await chatParse({
            queryText: msg,
            chatId: conversationId,
            modelId,
            agentId,
            parseId: parseInfoValue.id,
            queryId: parseInfoValue.queryId,
            parseInfo: parseInfoValue,
          });
          if (res.code === 200 && res.data) {
            setParseTimeCost(res.data.parseTimeCost);
            const selected0 = res.data.selectedParses[0];
            if (selected0) {
              const selected = { ...selected0, queryId: res.data.queryId };
              setParseInfoOptions([selected]);
              setParseInfo(selected);
              void onExecute(selected, [selected], true);
            }
          }
        } finally {
          setParseLoading(false);
        }
      })();
      return;
    }
    setParseInfo(parseInfoValue);
    const cached = parseInfoValue.id != null ? dataCache[parseInfoValue.id] : undefined;
    if (cached) {
      setExecuteTip(cached.tip);
      setData(cached.data);
      onMsgDataLoaded?.(
        { ...(cached.data ?? {}), parseInfos: parseInfoOptions, queryId: parseInfoValue.queryId } as MsgDataType,
        true,
        true,
      );
    } else {
      void onExecute(parseInfoValue, parseInfoOptions, true);
    }
  };

  const onSelectClarificationOption = (value: string) => {
    if (!value || selectedClarificationOption) {
      return;
    }
    setSelectedClarificationOption(value);
    onSendMsg?.(value);
  };

  const showDecompView = isDecompositionResult(decompositionGroups, data);
  const intentTip =
    bizStatus === BizStatusEnum.NON_DATA_QUERY
      ? '我的能力范围'
      : bizStatus === BizStatusEnum.OUT_OF_SCOPE
        ? '超出数据范围'
        : '';
  const timeValue = parseTimeCost?.parseStartTime ?? createTime;
  const timeLabel = timeValue ? dayjs(timeValue).format('M月D日 HH:mm') : '';

  // 图表实例注册（ChartItemContext）：Tools「导出图片」经 call('downloadChartAsImage') 取实例 getDataURL
  const chartMapRef = useRef(new Map<number, ECharts>());
  const [itemContentType, setItemContentType] = useState<string>();
  const chartContextValue = useMemo<ChartRegistry>(
    () => ({
      register: (idx, chart) => {
        if (chart) {
          chartMapRef.current.set(idx, chart);
        } else {
          chartMapRef.current.delete(idx);
        }
      },
      call: (type, param) => {
        if (type === 'downloadChartAsImage') {
          const chart = chartMapRef.current.get(param?.chartIndex ?? chartIndex);
          if (chart) {
            const link = document.createElement('a');
            link.href = chart.getDataURL({ type: 'png', pixelRatio: 2 });
            link.download = `chart-${msg.slice(0, 20)}.png`;
            link.click();
          }
        }
      },
    }),
    [chartIndex, msg],
  );

  // 导出 Excel（legacy Tools onExportData）：blob 下载；HTTP 200+text/plain 错误按 MIME 识别
  const handleExportData = async () => {
    const queryIdValue = data?.queryId;
    if (!queryIdValue) {
      return;
    }
    try {
      const blob = await exportQueryExcel(queryIdValue, parseInfo?.id);
      if (blob.type.includes('text/plain')) {
        const errorText = (await blob.text()).slice(0, 120);
        setExecuteErrorMsg(`导出失败：${errorText}`);
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = '查询结果.xlsx';
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setExecuteErrorMsg('导出失败，请稍后重试');
    }
  };

  // legacy Tools 渲染条件：parseTip 非空或 execute 完成，且非纯文本问答
  const showTools =
    (executeTip !== '' || (executeMode && !executeLoading)) && parseInfo?.queryMode !== 'PLAIN_TEXT';

  // 调试面板触发 id（legacy ChatItem effectiveQueryId 同源：解析 id 优先，执行 id 与消息 id 兜底）
  const effectiveQueryId = parseInfo?.queryId || data?.queryId || questionId;

  return (
    <ChartItemContext.Provider value={chartContextValue}>
    <div className="cu-item" data-testid="chat-item">
      <div className="cu-item-body">
        <div className="cu-item-time">{timeLabel}</div>
        <div className="cu-item-content">
          <ParseTip
            parseLoading={parseLoading}
            parseTip={parseTip}
            parseInfoOptions={parseInfoOptions}
            currentParseInfo={parseInfo}
            parseTimeMs={parseTimeCost?.parseTime}
            onSelectParseInfo={onSelectParseInfo}
          />
          {intentTip && (
            <div className="cu-intent-tip" role="note" data-testid="chat-intent-tip">
              <div className="cu-intent-tip-title">{intentTip}</div>
              {agentIntro && <div>{agentIntro}</div>}
              {bizStatus === BizStatusEnum.OUT_OF_SCOPE && dataScopeIntro && (
                <div>{dataScopeIntro}</div>
              )}
            </div>
          )}
          {bizStatus === BizStatusEnum.NEED_CLARIFICATION && clarification?.question && (
            <div className="cu-clarification" data-testid="chat-clarification">
              <div className="cu-clarification-title">请进一步明确查询口径</div>
              <div className="cu-clarification-question">{clarification.question}</div>
              {Boolean(clarification.options?.length) && (
                <div className="cu-clarification-options">
                  {clarification.options.map((option, index) => {
                    const optionValue = pickClarificationValue(option);
                    const isSelected = Boolean(selectedClarificationOption) && selectedClarificationOption === optionValue;
                    return (
                      <button
                        type="button"
                        key={`${option.label}-${index}`}
                        className={cx('cu-clarification-option', {
                          'cu-clarification-option-selected': isSelected,
                          'cu-clarification-option-disabled': Boolean(selectedClarificationOption) && !isSelected,
                        })}
                        disabled={Boolean(selectedClarificationOption)}
                        onClick={() => onSelectClarificationOption(optionValue)}
                      >
                        <span>{option.label}</span>
                        {option.description && <span className="cu-clarification-desc">{option.description}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="cu-clarification-hint">
                点击上方选项继续查询，或在输入框中直接补充说明。
              </div>
            </div>
          )}
          {decompositionWarning && (
            <div className="cu-execute-warning" role="status">
              {decompositionWarning}
            </div>
          )}
          {executeMode && (
            <div className="cu-execute-wrap">
              {showDecompView ? (
                <DecompositionResults
                  groups={decompositionGroups}
                  data={data}
                  loading={executeLoading}
                  executionError={decompositionError}
                />
              ) : (
                <ExecuteItem
                  executeLoading={executeLoading}
                  executeTip={executeTip}
                  executeErrorMsg={executeErrorMsg}
                  data={data}
                  interpretStreaming={Boolean(data?.interpretStreaming)}
                  question={msg}
                  chartIndex={chartIndex}
                  triggerResize={triggerResize}
                  isSimpleMode={isSimpleMode}
                  onMsgContentTypeChange={setItemContentType}
                  onDataUpdate={(next) => setData((prev) => mergeRequeryData(prev, next))}
                />
              )}
            </div>
          )}
        </div>
        {(isDeveloper && isDebugMode && !isSimpleMode && Boolean(effectiveQueryId)) || showTools ? (
          // 答案脚注行:工具行靠左、全链路调试靠右(用户指定;无内容时不渲染)
          <div className="cu-answer-foot">
            {showTools && (
              <Tools
                questionId={questionId ?? 0}
                scoreValue={score}
                isParserError={Boolean(data?.errorMsg)}
                chartIndex={chartIndex}
                hasChart={
                  itemContentType === 'METRIC_TREND' ||
                  itemContentType === 'METRIC_BAR' ||
                  itemContentType === 'METRIC_PIE'
                }
                onScoreChange={(qid, nextScore) => {
                  void updateQAFeedback(qid, nextScore);
                }}
                onExportData={() => {
                  void handleExportData();
                }}
                onReExecute={() => onSendMsg?.(msg)}
              />
            )}
            {isDeveloper && isDebugMode && !isSimpleMode && Boolean(effectiveQueryId) && (
              <Suspense fallback={null}>
                <DebugPanelLazy
                  queryId={effectiveQueryId}
                  agentId={agentId}
                  question={msg}
                  parseTimeMs={parseTimeCost?.parseTime}
                  queryTimeMs={data?.queryTimeCost}
                  interpretStreaming={Boolean(data?.interpretStreaming)}
                  chatAppConfig={currentAgent?.chatAppConfig}
                />
              </Suspense>
            )}
          </div>
        ) : null}
      </div>
    </div>
    </ChartItemContext.Provider>
  );
}
