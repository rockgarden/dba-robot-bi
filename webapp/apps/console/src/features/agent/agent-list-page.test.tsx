// 助理列表页状态机测试(切片 p3-1 §6 用例 1/2/6/8/9 的单测部分;e2e 复验见 e2e/agent.spec.ts)。
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { agentHandlers, resetAgentRows, resetVersionRows } from '../../mocks/handlers';
import { agentFixtures, modelAppListFixture } from '../../mocks/agent-fixtures';
import AgentDetailPage from './agent-detail-page';
import AgentListPage from './agent-list-page';

const server = setupServer(...agentHandlers);
beforeAll(() => server.listen());
beforeEach(() => {
  resetVersionRows();
  // 启停 PUT 会改写 agentRows(状态副本跨用例残留),统计徽标断言依赖初始启停数
  resetAgentRows();
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function renderPage(entry = '/agent?view=table') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <ToastProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/agent" element={<AgentListPage />} />
            <Route path="/agent/:agentId" element={<AgentDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ToastProvider>,
  );
}

describe('助理列表', () => {
  it('用例 1:渲染 4 行、徽标计数、启停状态;无 admin 行与越权注入桩并存', async () => {
    renderPage();
    expect(await screen.findByText('数据分析师')).toBeInTheDocument();
    expect(screen.getByText('客服助手')).toBeInTheDocument();
    expect(screen.getByText('运维巡检助理')).toBeInTheDocument();
    expect(screen.getByText('指标解读助手')).toBeInTheDocument();
    expect(screen.getByText('共 4 个 · 3 个已启用')).toBeInTheDocument();
    // 启停开关 4 个;前 3 行可操作(id 3 非 admin 行禁用)
    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(4);
    expect(switches[0]).toBeChecked();
    expect(switches[1]).not.toBeChecked();
    expect(switches[2]).toBeDisabled();
    // 红线:本域无密钥,防回归断言
    expect(document.body.innerHTML).not.toContain('******');
  });

  it('搜索:关键字过滤本地行', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('数据分析师');
    await user.type(screen.getByLabelText('搜索助理名称或描述…'), '客服');
    expect(screen.queryByText('数据分析师')).not.toBeInTheDocument();
    expect(screen.getByText('客服助手')).toBeInTheDocument();
  });

  it('状态分段筛选:全部 / 已启用 / 已禁用过滤行', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('数据分析师');
    await user.click(screen.getByTestId('agent-status-disabled'));
    expect(screen.getByText('客服助手')).toBeInTheDocument();
    expect(screen.queryByText('数据分析师')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('agent-status-enabled'));
    expect(screen.getByText('数据分析师')).toBeInTheDocument();
    expect(screen.queryByText('客服助手')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('agent-status-all'));
    expect(screen.getByText('客服助手')).toBeInTheDocument();
    expect(screen.getByText('数据分析师')).toBeInTheDocument();
  });

  it('VA-F28 默认卡片视图:分类/记忆/版本齐备,禁用助理对话不可用,点击进详情', async () => {
    const user = userEvent.setup();
    renderPage('/agent');
    await screen.findByText('数据分析师');
    expect(screen.getByText('经营分析')).toBeInTheDocument();
    expect(screen.getByText('12 条记忆')).toBeInTheDocument();
    expect(screen.getByText('v3 生效中')).toBeInTheDocument();
    const disabledCard = screen.getByTestId('agent-card-2');
    expect(disabledCard.querySelectorAll('button')[0]).toBeDisabled();
    const cards = await screen.findByTestId('agent-cards');
    expect(cards.querySelectorAll('.s2-agent-card')).toHaveLength(4);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('agent-card-1'));
    expect(await screen.findByTestId('agent-basic-form')).toBeInTheDocument();
    expect((screen.getByLabelText('助理名称') as HTMLInputElement).value).toBe('数据分析师');
  });

  it('用例 2:启停请求体仅含 {id,status},成功后列表刷新', async () => {
    const user = userEvent.setup();
    // 走默认处理器(有状态副本同步改 status,refetch 可见),经 events 捕获请求体
    const bodies: Record<string, unknown>[] = [];
    server.events.on('request:start', ({ request }) => {
      if (
        request.method === 'POST' &&
        new URL(request.url).pathname === '/api/chat/agent/updateNonVersionedFields'
      ) {
        void request.clone().json().then((body) => bodies.push(body as Record<string, unknown>));
      }
    });
    renderPage();
    const row = (await screen.findByText('客服助手')).closest('tr')!;
    await user.click(row.querySelector('.s2-toggle')!);
    await waitFor(() => expect(bodies).toHaveLength(1));
    // 断言无 chatAppConfig/toolConfig/promptProfile 等泄漏(后端 PUT 整包副作用的反例)
    expect(Object.keys(bodies[0]!).sort()).toEqual(['id', 'status'].sort());
    expect(bodies[0]).toEqual({ id: 2, status: 1 });
    await waitFor(() => expect((row.querySelector('.s2-toggle') as HTMLInputElement).checked).toBe(true));
    server.events.removeAllListeners();
  });

  it('用例 2(403 档):FORBIDDEN_ID 启停 → 开关回滚+真实报错', async () => {
    const user = userEvent.setup();
    renderPage();
    const row = (await screen.findByText('指标解读助手')).closest('tr')!;
    const toggle = row.querySelector('.s2-toggle') as HTMLInputElement;
    await user.click(toggle);
    // fixture 403 msg 真实呈现;开关受控回滚(服务端值未变)
    expect(await screen.findByText('无操作权限(fixture 模拟)')).toBeInTheDocument();
    await waitFor(() => expect(toggle.checked).toBe(true));
  });

  it('用例 8:非 admin 行无删除入口(单删除动作直出,无菜单);admins/创建人行可操作', async () => {
    renderPage();
    await screen.findByText('数据分析师');
    const rows = document.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(4);
    // 删除动作单项直出(s2-link-danger);无编辑权限行连删除入口都不渲染
    expect(rows[0]!.querySelector('.s2-link-danger')).toBeEnabled();
    expect(rows[1]!.querySelector('.s2-link-danger')).toBeEnabled();
    expect(rows[2]!.querySelector('.s2-link-danger')).toBeNull();
    expect(rows[3]!.querySelector('.s2-link-danger')).toBeEnabled();
  });

  it('用例 6(失败档):FORBIDDEN_ID 删除 → message+列表不变+telemetry 不伪造成功', async () => {
    const user = userEvent.setup();
    renderPage();
    const row = (await screen.findByText('指标解读助手')).closest('tr')!;
    await user.click(row.querySelector('.s2-link-danger')!);
    await user.click(await screen.findByRole('button', { name: '确认删除' }));
    expect(await screen.findByText('无操作权限(fixture 模拟)')).toBeInTheDocument();
    expect(screen.getByText('指标解读助手')).toBeInTheDocument();
    expect(screen.getByText('共 4 个 · 3 个已启用')).toBeInTheDocument();
  });

  it('用例 6:删除确认文案含级联范围(版本记录),确认后 DELETE 且列表刷新', async () => {
    const user = userEvent.setup();
    const deletes: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'DELETE') {
        deletes.push(new URL(request.url).pathname);
      }
    });
    renderPage();
    const row = (await screen.findByText('客服助手')).closest('tr')!;
    await user.click(row.querySelector('.s2-link-danger')!);
    const modal = await screen.findByTestId('agent-delete-modal');
    expect(modal.textContent).toContain('版本记录');
    expect(modal.textContent).toContain('记忆数据保留');
    await user.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(deletes).toEqual(['/api/chat/agent/2']));
    await waitFor(() => expect(screen.getByText('共 3 个 · 3 个已启用')).toBeInTheDocument());
    expect(screen.queryByText('客服助手')).not.toBeInTheDocument();
    server.events.removeAllListeners();
  });

  it('用例 9(红线):全部场景模板 prompt 为空串(fixture 静态约束)', () => {
    expect(Object.values(modelAppListFixture).every((tpl) => tpl.prompt === '')).toBe(true);
    expect(JSON.stringify(agentFixtures)).not.toContain('SHOULD_NOT_LEAK');
  });
});
