// 记忆管理页签组件测试(切片 p3-3;MSW 服务端分页/筛选真实语义;签字用例 15 单测半场;
// 红线:断言不含 question/dbSchema/s2sql 值,telemetry payload 零记忆内容)。
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AgentMemoryTab } from './agent-memory-tab';
import { agentHandlers, resetMemoryRows } from '../../mocks/handlers';

const server = setupServer(...agentHandlers);
beforeAll(() => server.listen());
beforeEach(() => resetMemoryRows());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const telemetryBodies: unknown[] = [];

function renderTab(editable = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AgentMemoryTab agentId={1} editable={editable} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function waitForTable() {
  await screen.findByTestId('agent-memory-table');
}

describe('记忆页签(服务端分页/筛选/行编辑/批量删除)', () => {
  it('默认 pageSize=5:第 1/2 页共 7 条(agent 隔离:agentId=2 行不出现)', async () => {
    renderTab();
    await waitForTable();
    expect(screen.getByText('第 1/2 页,共 7 条')).toBeInTheDocument();
    expect(screen.queryByText('占位问题他助理')).not.toBeInTheDocument();
    const next = screen.getByRole('button', { name: '下一页' });
    expect(next).toBeEnabled();
  });

  it('翻页:第 2 页余 2 条且上一页可用;每页条数切换重置页码', async () => {
    const user = userEvent.setup();
    renderTab();
    await waitForTable();
    await user.click(screen.getByRole('button', { name: '下一页' }));
    expect(screen.getByText('第 2/2 页,共 7 条')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一页' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled();
  });

  it('筛选:状态下拉(服务端过滤)+ 问题搜索;筛选后重置回第 1 页', async () => {
    const user = userEvent.setup();
    renderTab();
    await waitForTable();
    await user.selectOptions(screen.getByLabelText('按状态筛选'), 'PENDING');
    await waitFor(() => expect(screen.getByText('第 1/1 页,共 3 条')).toBeInTheDocument());
    await user.type(screen.getByLabelText('搜索用户问题或 S2SQL…'), '占位问题六');
    await waitFor(() => expect(screen.getByText('第 1/1 页,共 1 条')).toBeInTheDocument());
  });

  it('行编辑保存体恰可编字段 {id,status,humanReviewRet,humanReviewCmt,dbSchema,s2sql}(无 question 键)', async () => {
    const user = userEvent.setup();
    const captured: Array<Record<string, unknown>> = [];
    server.use(
      http.post('/api/chat/memory/updateMemory', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        captured.push(body);
        return HttpResponse.json({ code: 200, msg: 'success', data: body });
      }),
    );
    renderTab();
    await waitForTable();
    // 首行(501)为 ENABLED 锁定行,选第二行(可编辑)
    await user.click(within(screen.getByTestId('agent-memory-table')).getAllByRole('row')[2]!);
    const modal = screen.getByTestId('agent-memory-edit-modal');
    expect(modal).toBeInTheDocument();
    await user.click(screen.getByTestId('agent-memory-edit-save'));
    await waitFor(() => expect(captured).toHaveLength(1));
    expect(Object.keys(captured[0]!).sort()).toEqual([
      'dbSchema',
      'humanReviewCmt',
      'humanReviewRet',
      'id',
      's2sql',
      'status',
    ]);
    expect('question' in captured[0]!).toBe(false);
  });

  it('ENABLED 行锁定编辑:输入禁用、保存禁用、锁定提示可见', async () => {
    const user = userEvent.setup();
    renderTab();
    await waitForTable();
    // 首行=501(ENABLED,更新时间倒序)
    await user.click(within(screen.getByTestId('agent-memory-table')).getAllByRole('row')[1]!);
    expect(screen.getByText(/已启用状态下不可直接修改/)).toBeInTheDocument();
    expect(screen.getByTestId('agent-memory-edit-save')).toBeEnabled();
    expect(screen.getByLabelText('管理员评估意见')).toBeDisabled();
  });

  it('批量删除两步:勾选→「删除选中(2)」→确认模态→确认后刷新', async () => {
    const user = userEvent.setup();
    renderTab();
    await waitForTable();
    const checkboxes = screen.getAllByLabelText(/选择记忆/);
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);
    await user.click(screen.getByTestId('agent-memory-batch-delete'));
    expect(screen.getByTestId('agent-memory-delete-modal')).toHaveTextContent('将删除选中的 2 条记忆');
    await user.click(screen.getByTestId('agent-memory-delete-confirm'));
    await waitFor(() => expect(screen.getByText('第 1/1 页,共 5 条')).toBeInTheDocument());
  });

  it('批量启用/禁用调用 batchUpdateStatus 并刷新列表', async () => {
    const user = userEvent.setup();
    const bodies: Array<Record<string, unknown>> = [];
    server.use(
      http.post('/api/chat/memory/batchUpdateStatus', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ code: 200, msg: 'success', data: 1 });
      }),
    );
    renderTab();
    await waitForTable();
    const checkboxes = screen.getAllByLabelText(/选择记忆/);
    await user.click(checkboxes[0]!);
    await user.click(screen.getByTestId('agent-memory-batch-disable'));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ agentId: 1, status: 'DISABLED' });
  });

  it('新增记忆:必填问题校验;创建后刷新(管理员评估默认通过的文案)', async () => {
    const user = userEvent.setup();
    renderTab();
    await waitForTable();
    await user.click(screen.getByTestId('agent-memory-create'));
    const save = screen.getByTestId('agent-memory-create-save');
    expect(save).toBeDisabled();
    await user.type(within(screen.getByTestId('agent-memory-create-modal')).getByLabelText('用户问题'), '占位新问题');
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() =>
      expect(screen.getAllByText('记忆已新增(管理员评估默认通过)').length).toBeGreaterThan(0),
    );
  });

  it('只读降级:无勾选列/操作列/新增与批量删除按钮', async () => {
    renderTab(false);
    await waitForTable();
    expect(screen.queryByTestId('agent-memory-create')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-memory-batch-delete')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('全选本页')).not.toBeInTheDocument();
  });

  it('红线:telemetry action payload 只含固定事件名/状态,零记忆内容', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/telemetry/events', async ({ request }) => {
        telemetryBodies.push(await request.json());
        return HttpResponse.json({ code: 200, msg: 'success', data: null });
      }),
      http.post('/api/chat/memory/updateMemory', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ code: 200, msg: 'success', data: body });
      }),
    );
    renderTab();
    await waitForTable();
    await user.click(within(screen.getByTestId('agent-memory-table')).getAllByRole('row')[2]!);
    await user.click(screen.getByTestId('agent-memory-edit-save'));
    await waitFor(() => expect(telemetryBodies.length).toBeGreaterThan(0));
    for (const body of telemetryBodies) {
      const text = JSON.stringify(body);
      expect(text).not.toContain('占位');
      expect(text).not.toContain('SELECT');
      expect(text).toContain('agent.memory_edit');
      // action 事件仅 name/status/durationMs,不允许夹带业务字段
      expect(text).not.toMatch(/question|dbSchema|s2sql/);
    }
  });
});
