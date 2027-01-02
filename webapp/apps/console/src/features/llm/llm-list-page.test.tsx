// 大模型列表页状态机测试(切片 p2-3 §6 用例 1/6 的单测部分;JSON 模态红线单测见本文件末)。
// 删除语义:usages 预检有引用 → 禁删;无引用 → 行内两步确认(P2-1 模式)。
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { llmHandlers } from '../../mocks/handlers';
import { SECRET_KEY_PLACEHOLDER } from '../../mocks/llm-fixtures';
import LlmListPage from './llm-list-page';

const server = setupServer(...llmHandlers);
beforeAll(() => server.listen());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <MemoryRouter>
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <LlmListPage />
        </QueryClientProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('大模型连接列表', () => {
  it('用例 1:渲染 3 行、徽标计数、模型名称与 provider 胶囊;DOM 无 secretKey 明文', async () => {
    renderPage();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('demo-openai')).toBeInTheDocument();
    expect(within(table).getByText('demo-ollama')).toBeInTheDocument();
    expect(screen.getByText('demo-dify')).toBeInTheDocument();
    expect(screen.getByText('共 3 个连接')).toBeInTheDocument();
    // P3 对齐 mockup:协议枚举渲染友好名(OpenAI),原始枚举仅作搜索匹配值
    const providerBadge = screen.getByText('OpenAI');
    expect(providerBadge).toHaveClass('s2-badge-muted');
    expect(screen.getByText('模型名称')).toBeInTheDocument();
    // 红线:fixture 的假 secretKey 占位不得渲染进 DOM
    expect(document.body.innerHTML).not.toContain(SECRET_KEY_PLACEHOLDER);
  });

  it('搜索:关键字按连接名/协议/模型名称综合过滤本地行', async () => {
    const user = userEvent.setup();
    renderPage();
    const table = await screen.findByRole('table');
    const searchInput = screen.getByLabelText('搜索模型名称或描述');
    await user.type(searchInput, 'ollama');
    expect(within(table).queryByText('demo-openai')).not.toBeInTheDocument();
    expect(within(table).getByText('demo-ollama')).toBeInTheDocument();
    await user.clear(searchInput);
    await user.type(searchInput, 'OPEN_AI');
    expect(within(table).getByText('demo-openai')).toBeInTheDocument();
    expect(within(table).queryByText('demo-ollama')).not.toBeInTheDocument();
    // 徽标展示的协议友好名也可搜(P3 审核:可见文本 OpenAI 要能搜到)
    await user.clear(searchInput);
    await user.type(searchInput, 'OpenAI');
    expect(within(table).getByText('demo-openai')).toBeInTheDocument();
    expect(within(table).queryByText('demo-ollama')).not.toBeInTheDocument();
  });

  it('用例 6:有 agent 引用的模型禁删并提示引用清单,不进确认态', async () => {
    const user = userEvent.setup();
    const deletes: string[] = [];
    server.use(
      http.delete('/api/chat/model/:id', ({ params }) => {
        deletes.push(String(params.id));
        return HttpResponse.json({ code: 200, msg: 'success', data: true, timestamp: 0, traceId: 'mock' });
      }),
    );
    renderPage();
    const row = (await screen.findByText('demo-openai')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: /更多/ }));
    // 更多菜单 portal 挂 body(fixed 定位逃逸表格 overflow 裁剪),菜单项全页唯一走 screen 级查询
    await user.click(screen.getByRole('menuitem', { name: '删除' }));
    expect(await screen.findByText(/被 2 个智能体引用/)).toBeInTheDocument();
    expect(screen.getByText(/客服助手、数据分析/)).toBeInTheDocument();
    // 未进入两步确认态,也未发 DELETE
    expect(screen.queryByRole('button', { name: '确认' })).not.toBeInTheDocument();
    expect(deletes).toHaveLength(0);
  });

  it('用例 6:无引用模型 → 两步确认 → DELETE 且列表刷新', async () => {
    const user = userEvent.setup();
    const deletes: string[] = [];
    // 走默认 DELETE 处理器(有状态副本同步裁剪,refetch 后列表变 2 行);经 events 捕获请求
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'DELETE') {
        deletes.push(new URL(request.url).pathname);
      }
    });
    renderPage();
    const row = (await screen.findByText('demo-ollama')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: /更多/ }));
    // 同上:菜单 portal 挂 body,screen 级查询
    await user.click(screen.getByRole('menuitem', { name: '删除' }));
    await user.click(await screen.findByRole('button', { name: '确认' }));
    await waitFor(() => expect(deletes).toEqual(['/api/chat/model/2']));
    await waitFor(() => expect(screen.getByText('共 2 个连接')).toBeInTheDocument());
    expect(screen.queryByText('demo-ollama')).not.toBeInTheDocument();
    server.events.removeAllListeners();
  });

  it('批量编辑 JSON 入口打开模态;模态内无 secretKey 明文', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('demo-openai');
    await user.click(screen.getByRole('button', { name: '批量编辑 JSON' }));
    expect(await screen.findByTestId('llm-json-modal')).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(SECRET_KEY_PLACEHOLDER);
  });
});
