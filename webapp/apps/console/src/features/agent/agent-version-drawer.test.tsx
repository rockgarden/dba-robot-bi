// 版本管理抽屉测试(切片 p3-2;列表/对比/载入/激活;激活档放最后——有状态副本会翻转 status)。
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentHandlers, resetVersionRows } from '../../mocks/handlers';
import { AgentVersionDrawer } from './agent-version-drawer';

const server = setupServer(...agentHandlers);
beforeAll(() => server.listen());
beforeEach(() => resetVersionRows());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function renderDrawer(overrides?: Partial<Parameters<typeof AgentVersionDrawer>[0]>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const props: Parameters<typeof AgentVersionDrawer>[0] = {
    agentId: 1,
    open: true,
    activeVersion: 1,
    llmOptions: [{ id: 1, name: '模型A' }],
    onClose: vi.fn(),
    onLoadVersion: vi.fn(),
    onActivated: vi.fn(),
    ...overrides,
  };
  const utils = render(
    <ToastProvider>
      <QueryClientProvider client={queryClient}>
        <AgentVersionDrawer {...props} />
      </QueryClientProvider>
    </ToastProvider>,
  );
  return { ...utils, props };
}

describe('版本管理抽屉', () => {
  it('列表:v1 生效中 + v2/v3 候选快照,备注与创建人可见', async () => {
    renderDrawer();
    // 候选快照标记为多元素(2 行),以行渲染完成作为查询就绪信号
    expect(await screen.findAllByText('候选快照')).toHaveLength(2);
    const drawer = screen.getByTestId('agent-version-drawer');
    expect(drawer).toHaveTextContent('当前生效 v1');
    expect(drawer).toHaveTextContent('共 3 个版本');
    expect(drawer).toHaveTextContent('初始版本');
    expect(screen.getAllByText('生效中')).toHaveLength(1);
  });

  it('与生效版对比:预设基准/对比并渲染结构化 diff 区(不断言 prompt 值)', async () => {
    const user = userEvent.setup();
    renderDrawer();
    await screen.findAllByText('候选快照');
    // v2 行的「与生效版对比」
    const buttons = screen.getAllByRole('button', { name: '与生效版对比' });
    await user.click(buttons[0]!);
    const diff = await screen.findByTestId('agent-version-diff');
    expect(diff).toHaveTextContent('S2SQL_PARSER');
    expect(diff).toHaveTextContent('自定义提示词');
    expect(diff).toHaveTextContent('提示词语言套件');
  });

  it('载入编辑:拉取版本详情 → onLoadVersion(snapshot, version) + 关闭', async () => {
    const { props } = renderDrawer();
    const user = userEvent.setup();
    await screen.findAllByText('候选快照');
    const loads = screen.getAllByRole('button', { name: '载入编辑' });
    await user.click(loads[0]!); // v1
    await waitFor(() => expect(props.onLoadVersion).toHaveBeenCalledTimes(1));
    expect(props.onLoadVersion).toHaveBeenCalledWith(expect.objectContaining({ promptProfile: '' }), 1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('设为生效:确认弹层 → 激活成功回调(snapshot, version);变更型用例置末(有状态副本翻转 status)', async () => {
    const { props } = renderDrawer();
    const user = userEvent.setup();
    await screen.findAllByText('候选快照');
    const activates = screen.getAllByRole('button', { name: '设为生效' });
    await user.click(activates[0]!); // v2
    const modal = await screen.findByTestId('agent-activate-modal');
    expect(modal).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '确认生效' }));
    await waitFor(() => expect(props.onActivated).toHaveBeenCalledTimes(1));
    expect(props.onActivated).toHaveBeenCalledWith(expect.objectContaining({ promptProfile: 'zh-cn' }), 2);
  });
});
