import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as service from '../../service';
import PipelineDebugPanel from './PipelineDebugPanel';

describe('PipelineDebugPanel', () => {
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
    // Skipped nodes hidden by default
    expect(screen.queryByText('NL2PluginParser')).not.toBeInTheDocument();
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
