// 助理详情页状态机测试(切片 p3-1 §6 用例 3/4/5 单测部分;e2e 复验见 e2e/agent.spec.ts)。
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { App as AntdApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { agentHandlers } from '../../mocks/handlers';
import AgentDetailPage from './agent-detail-page';
import AgentListPage from './agent-list-page';

const server = setupServer(...agentHandlers);
beforeAll(() => server.listen());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'mock' };
}

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <AntdApp>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/agent" element={<AgentListPage />} />
            <Route path="/agent/:agentId" element={<AgentDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </AntdApp>,
  );
}

describe('助理详情骨架', () => {
  it('五页签壳:基本信息可用,问答/工具/记忆/权限禁用占位(迁移中提示);promptProfile 禁用占位', async () => {
    renderAt('/agent/2');
    expect(await screen.findByRole('tab', { name: '基本信息' })).toBeEnabled();
    for (const name of ['问答配置', '工具配置', '记忆管理', '权限管理']) {
      const tab = screen.getByRole('tab', { name });
      expect(tab).toBeDisabled();
      expect(tab).toHaveAttribute('title', 'P3-2/P3-3 迁移中');
    }
    const promptProfile = await screen.findByLabelText('提示词语言套件');
    expect(promptProfile).toBeDisabled();
    expect(screen.getByText('随问答配置版本保存,P3-2 启用')).toBeInTheDocument();
  });

  it('404:不存在的 agentId 提示并可返回列表', async () => {
    const user = userEvent.setup();
    renderAt('/agent/999');
    expect(await screen.findByText('助理不存在或已被删除')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '返回' }));
    expect(await screen.findByText('共 4 个助理')).toBeInTheDocument();
  });
});

describe('用例 4:详情回填与保存(仅非版本化字段)', () => {
  it('回填 → 改描述 → 保存体契约与基线重置(dirty 消失)', async () => {
    const user = userEvent.setup();
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post('/api/chat/agent/updateNonVersionedFields', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(envelope(true));
      }),
    );
    renderAt('/agent/2');
    const form = await screen.findByTestId('agent-basic-form');
    expect((form.querySelector('input[aria-label="助理名称"]') as HTMLInputElement).value).toBe('客服助手');
    expect((screen.getByLabelText('开启输入联想') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();

    await user.type(screen.getByLabelText('描述'), '(改)');
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    const body = bodies[0]!;
    expect(body).toMatchObject({ id: 2, name: '客服助手', description: '智能客服问答(改)', enableSearch: 0, enableFeedback: 0 });
    expect(Object.keys(body).sort()).toEqual(
      [
        'description',
        'enableFeedback',
        'enableSearch',
        'examples',
        'id',
        'name',
        'toolConfig',
        'visualConfig',
      ].sort(),
    );
    expect(body).not.toHaveProperty('promptProfile');
    expect(body).not.toHaveProperty('chatAppConfig');
    // 基线重置:dirty 消失,保存再度禁用
    await waitFor(() => expect(screen.getByRole('button', { name: '保存' })).toBeDisabled());
    expect(screen.queryByText('未保存')).not.toBeInTheDocument();
  });
});

describe('用例 5:未保存离开拦截', () => {
  it('改名称 → 返回 → 弹层;留在当前页不写库,放弃并返回回列表', async () => {
    const user = userEvent.setup();
    renderAt('/agent/2');
    await screen.findByTestId('agent-basic-form');
    await user.type(screen.getByLabelText('助理名称'), 'x');
    await user.click(screen.getByRole('button', { name: '返回' }));
    const modal = await screen.findByTestId('agent-leave-modal');
    expect(modal).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '留在当前页' }));
    expect(screen.queryByTestId('agent-leave-modal')).not.toBeInTheDocument();
    expect((screen.getByLabelText('助理名称') as HTMLInputElement).value).toBe('客服助手x');

    await user.click(screen.getByRole('button', { name: '返回' }));
    await user.click(await screen.findByRole('button', { name: '放弃并返回' }));
    expect(await screen.findByText('共 4 个助理')).toBeInTheDocument();
  });
});

describe('用例 3:新建(场景模板合并,prompt 置空)', () => {
  it('新建态骨架 → 填名称/描述/示例 → POST body 含空 prompt 模板 → 跳详情并提示 v1', async () => {
    const user = userEvent.setup();
    // 走默认 POST 处理器(有状态副本同步追加 id=5),经 events 捕获请求体断言
    const createBodies: Record<string, unknown>[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST' && new URL(request.url).pathname === '/api/chat/agent') {
        void request.clone().json().then((body) => createBodies.push(body as Record<string, unknown>));
      }
    });
    renderAt('/agent/new');
    const form = await screen.findByTestId('agent-basic-form');
    // 新建态:无 promptProfile 占位(尚无版本化基线),头部无启停开关
    expect(screen.queryByLabelText('提示词语言套件')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);

    await user.type(form.querySelector('input[aria-label="助理名称"]')!, '巡检助理');
    await user.type(screen.getByLabelText('描述'), '自动巡检');
    await user.click(screen.getByRole('button', { name: '添加示例' }));
    await user.type(screen.getByLabelText('示例问题 1'), '昨天失败了几单');
    await user.click(screen.getByTestId('agent-basic-save'));

    await waitFor(() => expect(createBodies).toHaveLength(1));
    const body = createBodies[0]!;
    expect(body.name).toBe('巡检助理');
    const chatAppConfig = body.chatAppConfig as Record<string, { prompt?: string }>;
    expect(Object.keys(chatAppConfig)).toEqual(['smallTalk', 'dataInterpreter']);
    expect(Object.values(chatAppConfig).every((app) => app.prompt === '')).toBe(true);
    // 成功后跳 /agent/5(详情态加载 fixture 追加行),提示初始版本 v1
    expect(await screen.findByText('助理已创建,初始版本 v1')).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: '基本信息' })).toBeInTheDocument();
    server.events.removeAllListeners();
  });
});
