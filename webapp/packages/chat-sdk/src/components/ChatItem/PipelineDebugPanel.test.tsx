import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as service from '../../service';
import PipelineDebugPanel, { resetChatAppListCache } from './PipelineDebugPanel';
import { resolveTraceNodeMeta } from './traceNodeMeta';

describe('PipelineDebugPanel', () => {
  beforeEach(() => {
    resetChatAppListCache();
    jest.spyOn(service, 'getChatAppList').mockResolvedValue({
      code: 200,
      msg: 'success',
      data: {},
    } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lazy loads debug trace in right drawer and filters LLM/skipped nodes', async () => {
    const spy = jest.spyOn(service, 'getDebugTrace').mockResolvedValue({
      code: 200,
      msg: 'success',
      data: {
        queryId: 42,
        agentId: 3,
        queryText: '上月销售额',
        totalCostMs: 320,
        status: 'SUCCESS',
        phases: [
          {
            id: 'phase-parse',
            stage: 'PARSE',
            name: '问答解析',
            kind: 'PHASE',
            status: 'SUCCESS',
            startTime: 1000,
            costMs: 320,
            children: [
              {
                id: 'n1',
                stage: 'PARSING',
                name: 'NL2PluginParser',
                kind: 'SPI',
                status: 'SKIPPED',
                startTime: 1000,
                costMs: 0,
              },
              {
                id: 'n2',
                stage: 'PARSING',
                name: 'OnePassSCSqlGenStrategy',
                kind: 'LLM',
                status: 'SUCCESS',
                startTime: 1010,
                costMs: 280,
                summary: 'id=S2SQL_PARSER',
                artifacts: [
                  {
                    title: 'Prompt & 响应',
                    type: 'llm_io',
                    data: {
                      promptMeta: 'id=S2SQL_PARSER, profile=zh-cn',
                      request: 'SELECT prompt',
                      response: 'SELECT sum(sales) FROM orders',
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    } as any);

    render(<PipelineDebugPanel queryId={42} agentId={3} question="上月销售额" parseTimeMs={320} />);

    // Lazy: should not fetch until drawer is opened
    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('全链路调试'));

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(42);
    });
    expect(await screen.findByText('OnePassSCSqlGenStrategy')).toBeInTheDocument();
    expect(screen.getByText('语义SQL生成')).toBeInTheDocument();
    expect(screen.getByText('问答配置 · 语义SQL解析')).toBeInTheDocument();
    // Skipped nodes hidden by default
    expect(screen.queryByText('NL2PluginParser')).not.toBeInTheDocument();
  });

  it('annotates ChatApp-linked nodes with Chinese labels, config tags, and supports CONFIG filter', async () => {
    jest.spyOn(service, 'getDebugTrace').mockResolvedValue({
      code: 200,
      msg: 'success',
      data: {
        queryId: 55,
        agentId: 3,
        queryText: '它上月销售额是多少',
        totalCostMs: 500,
        status: 'SUCCESS',
        phases: [
          {
            id: 'phase-parse',
            stage: 'PARSE',
            name: '问答解析',
            kind: 'PHASE',
            status: 'SUCCESS',
            startTime: 1000,
            costMs: 500,
            children: [
              {
                id: 'n-rewrite',
                stage: 'PARSING',
                name: 'MultiTurnRewrite',
                kind: 'RULE',
                status: 'SUCCESS',
                startTime: 1000,
                costMs: 80,
                attrs: { rewrittenQuestion: '商品A上月销售额是多少' },
              },
              {
                id: 'n-map',
                stage: 'MAPPING',
                name: 'SchemaMapping',
                kind: 'RULE',
                status: 'SUCCESS',
                startTime: 1080,
                costMs: 40,
              },
              {
                id: 'n-sql',
                stage: 'PARSING',
                name: 'OnePassSCSqlGenStrategy',
                kind: 'LLM',
                status: 'SUCCESS',
                startTime: 1120,
                costMs: 380,
                attrs: { promptMeta: 'id=S2SQL_PARSER, profile=zh-cn' },
              },
            ],
          },
        ],
      },
    } as any);

    render(<PipelineDebugPanel queryId={55} agentId={3} question="它上月销售额是多少" />);
    fireEvent.click(screen.getByText('全链路调试'));

    expect(await screen.findByText('多轮对话改写')).toBeInTheDocument();
    expect(screen.getByText('问答配置 · 01 问题理解')).toBeInTheDocument();
    expect(screen.getByText('Schema 映射')).toBeInTheDocument();
    expect(screen.getByText('问答配置 · 语义SQL解析')).toBeInTheDocument();

    // Filter to only Q&A config nodes: hides internal SchemaMapping
    fireEvent.click(screen.getByText('仅问答配置'));
    expect(screen.queryByText('Schema 映射')).not.toBeInTheDocument();
    expect(screen.getByText('多轮对话改写')).toBeInTheDocument();
    expect(screen.getByText('语义SQL生成')).toBeInTheDocument();

    // Expand node to verify full config path is displayed in details
    fireEvent.click(screen.getByText('语义SQL生成'));
    expect(
      screen.getByText('助理配置 → 问答配置 → 03 SQL 生成与修正 → 语义SQL解析 (S2SQL_PARSER)')
    ).toBeInTheDocument();
  });

  it('resolves dynamic span names and promptMeta fallback in resolveTraceNodeMeta', () => {
    const roundMeta = resolveTraceNodeMeta({
      id: 'r2',
      stage: 'PARSING',
      name: 'Text2SQLRound#2',
      kind: 'RULE',
      status: 'SUCCESS',
      startTime: 0,
      costMs: 10,
    });
    expect(roundMeta.displayName).toBe('语义SQL生成 第2轮');
    expect(roundMeta.config?.appKey).toBe('S2SQL_PARSER');

    const promptFallback = resolveTraceNodeMeta({
      id: 'custom-llm',
      stage: 'PARSING',
      name: 'CustomLlmTag',
      kind: 'LLM',
      status: 'SUCCESS',
      startTime: 0,
      costMs: 10,
      attrs: { promptMeta: 'id=PHYSICAL_SQL_CORRECTOR, profile=zh-cn' },
    });
    expect(promptFallback.displayName).toBe('物理SQL修正 LLM');
    expect(promptFallback.config?.appKey).toBe('PHYSICAL_SQL_CORRECTOR');

    // Disambiguates SPI vs LLM nodes sharing the same class tag
    const spiCorrector = resolveTraceNodeMeta({
      id: 'c-spi',
      stage: 'CORRECTING',
      name: 'LLMSqlCorrector',
      kind: 'SPI',
      status: 'SUCCESS',
      startTime: 0,
      costMs: 120,
    });
    const llmCorrector = resolveTraceNodeMeta({
      id: 'c-llm',
      stage: 'CORRECTING',
      name: 'LLMSqlCorrector',
      kind: 'LLM',
      status: 'SUCCESS',
      startTime: 0,
      costMs: 118,
    });
    expect(spiCorrector.displayName).toBe('语义SQL修正');
    expect(llmCorrector.displayName).toBe('语义SQL修正 LLM');

    // Links ExecutionFeedbackCorrector to DATA_INTERPRETER's sub-option
    const feedbackMeta = resolveTraceNodeMeta({
      id: 'fb-1',
      stage: 'POST_PROCESS',
      name: 'ExecutionFeedbackCorrector',
      kind: 'PROCESSOR',
      status: 'SUCCESS',
      startTime: 0,
      costMs: 300,
    });
    expect(feedbackMeta.config?.appKey).toBe('DATA_INTERPRETER');
    expect(feedbackMeta.configPathText).toBe(
      '04 结果与回答 → 结果数据解读 (DATA_INTERPRETER) → 执行结果异常自动修正'
    );
  });

  it('dynamically binds ChatApp labels from agent chatAppConfig and backend getChatAppList', async () => {
    jest.spyOn(service, 'getChatAppList').mockResolvedValue({
      code: 200,
      msg: 'success',
      data: {
        REWRITE_MULTI_TURN: { name: '上下文多轮改写(后端最新)' },
        CUSTOM_FUTURE_APP: { name: '未来新增场景' },
      },
    } as any);
    jest.spyOn(service, 'getDebugTrace').mockResolvedValue({
      code: 200,
      msg: 'success',
      data: {
        queryId: 77,
        agentId: 3,
        queryText: '测试动态绑定',
        totalCostMs: 200,
        status: 'SUCCESS',
        phases: [
          {
            id: 'phase-parse',
            stage: 'PARSE',
            name: '问答解析',
            kind: 'PHASE',
            status: 'SUCCESS',
            startTime: 1000,
            costMs: 200,
            children: [
              {
                id: 'n-rewrite',
                stage: 'PARSING',
                name: 'MultiTurnRewrite',
                kind: 'RULE',
                status: 'SUCCESS',
                startTime: 1000,
                costMs: 50,
              },
              {
                id: 'n-sql',
                stage: 'PARSING',
                name: 'OnePassSCSqlGenStrategy',
                kind: 'LLM',
                status: 'SUCCESS',
                startTime: 1050,
                costMs: 100,
              },
              {
                id: 'n-future',
                stage: 'PARSING',
                name: 'FutureStageLlm',
                kind: 'LLM',
                status: 'SUCCESS',
                startTime: 1150,
                costMs: 50,
                attrs: { promptMeta: 'id=CUSTOM_FUTURE_APP, profile=zh-cn' },
              },
            ],
          },
        ],
      },
    } as any);

    render(
      <PipelineDebugPanel
        queryId={77}
        agentId={3}
        question="测试动态绑定"
        chatAppConfig={{
          REWRITE_MULTI_TURN: { name: '落库旧多轮改写名' },
          S2SQL_PARSER: { name: '自定义语义SQL解析名' },
        }}
      />
    );
    fireEvent.click(screen.getByText('全链路调试'));

    // Uses agent chatAppConfig fallback when serverChatApps does not contain S2SQL_PARSER
    expect(await screen.findByText('问答配置 · 自定义语义SQL解析名')).toBeInTheDocument();
    // Fresh backend getChatAppList name overrides stale persisted agent chatAppConfig name
    expect(await screen.findByText('上下文多轮改写(后端最新)')).toBeInTheDocument();
    expect(screen.queryByText('落库旧多轮改写名')).not.toBeInTheDocument();
    // Automatically recognizes a brand-new backend ChatApp under 其他场景
    expect(await screen.findByText('未来新增场景 LLM')).toBeInTheDocument();
    expect(screen.getByText('问答配置 · 未来新增场景')).toBeInTheDocument();
  });

  it('renders repeated phases with duplicate ids without React duplicate key warnings', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(service, 'getDebugTrace').mockResolvedValue({
      code: 200,
      msg: 'success',
      data: {
        queryId: 99,
        agentId: 3,
        queryText: '切换候选查询',
        totalCostMs: 300,
        status: 'SUCCESS',
        phases: [
          {
            id: 'phase-execute',
            stage: 'EXECUTE',
            name: '查询执行',
            kind: 'PHASE',
            status: 'SUCCESS',
            startTime: 1000,
            costMs: 120,
            summary: '候选1执行',
          },
          {
            id: 'phase-execute',
            stage: 'EXECUTE',
            name: '查询执行',
            kind: 'PHASE',
            status: 'SUCCESS',
            startTime: 2000,
            costMs: 180,
            summary: '候选2执行',
          },
        ],
      },
    } as any);

    render(<PipelineDebugPanel queryId={99} agentId={3} question="切换候选查询" />);
    fireEvent.click(screen.getByText('全链路调试'));

    expect(await screen.findByText('候选1执行')).toBeInTheDocument();
    expect(await screen.findByText('候选2执行')).toBeInTheDocument();
    expect(screen.getByText('查询执行 #1')).toBeInTheDocument();
    expect(screen.getByText('查询执行 #2')).toBeInTheDocument();
    const dupKeyWarnings = errorSpy.mock.calls.filter(args =>
      String(args[0] || '').includes('same key')
    );
    expect(dupKeyWarnings).toHaveLength(0);
  });

  it('shows streaming hint and auto-refreshes trace when streaming interpretation finishes', async () => {
    const spy = jest.spyOn(service, 'getDebugTrace').mockResolvedValue({
      code: 200,
      msg: 'success',
      data: {
        queryId: 108,
        agentId: 3,
        queryText: '销售额趋势',
        totalCostMs: 120,
        status: 'SUCCESS',
        phases: [],
      },
    } as any);

    const { rerender } = render(
      <PipelineDebugPanel
        queryId={108}
        agentId={3}
        question="销售额趋势"
        interpretStreaming={true}
      />
    );

    fireEvent.click(screen.getByText('全链路调试'));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(
      screen.getByText('流式结果解读进行中，完成后将自动刷新 DATA_INTERPRET 阶段')
    ).toBeInTheDocument();

    rerender(
      <PipelineDebugPanel
        queryId={108}
        agentId={3}
        question="销售额趋势"
        interpretStreaming={false}
      />
    );

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2), { timeout: 1500 });
  });
});
