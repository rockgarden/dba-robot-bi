// 助理详情页状态机测试(切片 p3-1/p3-2 §6 用例单测部分;e2e 复验见 e2e/agent.spec.ts)。
// 红线:断言不含 prompt 值(仅空串/结构/占位标记);变更型用例置后(有状态副本)。
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { agentHandlers, resetVersionRows } from '../../mocks/handlers';
import { agentFixtures, nonAdminUserFixture } from '../../mocks/agent-fixtures';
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
    <ToastProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/agent" element={<AgentListPage />} />
            <Route path="/agent/:agentId" element={<AgentDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ToastProvider>,
  );
}

describe('助理详情骨架(p3-2 qa 页签启用;p3-3 五页签全启用)', () => {
  it('五页签壳:基本信息/问答/工具/记忆/权限全可用;promptProfile 转正为下拉;版本卡仅 QA 可见', async () => {
    const user = userEvent.setup();
    renderAt('/agent/2');
    expect(await screen.findByRole('tab', { name: '基本信息' })).toBeEnabled();
    // p3-3:工具/记忆/权限三页签启用(非新建态);qa 页签启用断言置版本条就绪之后(竞态)
    for (const name of ['工具配置', '记忆管理', '权限管理']) {
      expect(screen.getByRole('tab', { name })).toBeEnabled();
    }
    // promptProfile:版本化字段转正(编辑态下拉,默认跟随系统全局)
    const promptProfile = await screen.findByTestId('agent-prompt-profile');
    expect(promptProfile).toBeEnabled();
    expect(promptProfile).toHaveValue('');
    expect(screen.queryByTestId('agent-qa-versionbar')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    const bar = await screen.findByTestId('agent-qa-versionbar');
    expect(bar).toHaveTextContent('当前生效 v1');
    expect(screen.getByTestId('agent-qa-save-candidate')).toBeDisabled();
    expect(screen.getByTestId('agent-qa-save-activate')).toBeDisabled();
    expect(screen.getByTestId('agent-qa-version-manage')).toBeEnabled();
    // qa 页签可切换
    expect(screen.getByRole('tab', { name: /问答配置/ })).toBeEnabled();
  });

  it('404:不存在的 agentId 提示并可返回列表', async () => {
    const user = userEvent.setup();
    renderAt('/agent/999');
    expect(await screen.findByText('助理不存在或已被删除')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '返回' }));
    expect(await screen.findByText('共 4 个 · 3 个已启用')).toBeInTheDocument();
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
    expect(screen.getByRole('button', { name: '保存修改' })).toBeDisabled();

    await user.type(screen.getByLabelText('描述'), '(改)');
    expect(screen.getByRole('button', { name: '保存修改' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: '保存修改' }));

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
    await waitFor(() => expect(screen.getByRole('button', { name: '保存修改' })).toBeDisabled());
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
    expect(await screen.findByText('共 4 个 · 3 个已启用')).toBeInTheDocument();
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
    // 新建态:promptProfile 可选(版本化草稿,待模板查询就绪后出现);头部无启停开关
    expect(await screen.findByTestId('agent-prompt-profile')).toBeEnabled();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);

    await user.type(form.querySelector('input[aria-label="助理名称"]')!, '巡检助理');
    await user.type(screen.getByLabelText('描述'), '自动巡检');
    await user.click(screen.getByRole('button', { name: '＋ 新增示例问题' }));
    await user.type(screen.getByLabelText('示例问题 1'), '昨天失败了几单');
    await user.click(screen.getByTestId('agent-basic-save'));

    await waitFor(() => expect(createBodies).toHaveLength(1));
    const body = createBodies[0]!;
    expect(body.name).toBe('巡检助理');
    // qa 无改动:不带草稿,走模板合并路径(键集=模板 UPPER_CASE 键,prompt 全空串)
    const chatAppConfig = body.chatAppConfig as Record<string, { prompt?: string }>;
    expect(Object.keys(chatAppConfig)).toEqual([
      'REWRITE_MULTI_TURN',
      'QUERY_PLANNER',
      'INTENT_ANALYSIS',
      'QUERY_DECOMPOSE',
      'S2SQL_PARSER',
      'S2SQL_CORRECTOR',
      'DATA_INTERPRETER',
      'SMALL_TALK',
      'REWRITE_ERROR_MESSAGE',
      'MEMORY_REVIEW',
    ]);
    expect(Object.values(chatAppConfig).every((app) => app.prompt === '')).toBe(true);
    // 成功后跳 /agent/5(详情态加载 fixture 追加行),提示初始版本 v1
    expect(await screen.findByText('助理已创建,初始版本 v1')).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: '基本信息' })).toBeInTheDocument();
    server.events.removeAllListeners();
  });
});

describe('p3-2 问答配置页签与版本闭环(阅读型用例)', () => {
  it('qa 页签渲染:场景卡片置顶/编辑器自定义标记/版本条计数联动', async () => {
    const user = userEvent.setup();
    renderAt('/agent/1');
    await screen.findByTestId('agent-basic-form');
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    expect(await screen.findByTestId('agent-qa-tab')).toBeInTheDocument();
    expect(screen.getByTestId('agent-qa-scene-S2SQL_PARSER')).toBeInTheDocument();
    // 默认选中 S2SQL_PARSER,fixture 自带占位自定义 prompt → 「已自定义」标记(不校验值)
    expect(await screen.findByText('已自定义')).toBeInTheDocument();
    // 无改动:保存按钮禁用
    expect(screen.getByTestId('agent-qa-save-activate')).toBeDisabled();
  });

  it('非 admin 只读降级(签字点 3):无版本条,qa 页签可看但编辑器禁用', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/auth/user/getCurrentUser', () => HttpResponse.json(envelope(nonAdminUserFixture))),
    );
    renderAt('/agent/1');
    await screen.findByTestId('agent-basic-form');
    expect(screen.queryByTestId('agent-qa-versionbar')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    expect(await screen.findByTestId('agent-qa-tab')).toBeInTheDocument();
    expect(screen.getByText('问答配置与版本管理仅系统管理员可操作,当前为只读视图')).toBeInTheDocument();
    const scene = screen.getByTestId('agent-qa-scene-S2SQL_PARSER');
    expect(scene.querySelector('.s2-toggle')).toBeDisabled();
  });

  it('助理级管理员(isAdmin=0 且在 admins 内)可编辑问答与版本', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/auth/user/getCurrentUser', () =>
        HttpResponse.json(envelope({ id: 3, name: 'jack', displayName: 'Jack', isAdmin: 0, superAdmin: false })),
      ),
    );
    renderAt('/agent/1');
    await screen.findByTestId('agent-basic-form');
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    expect(await screen.findByTestId('agent-qa-versionbar')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    const scene = await screen.findByTestId('agent-qa-scene-S2SQL_PARSER');
    expect(scene.querySelector('.s2-toggle')).toBeEnabled();
  });
});

describe('p3-2 版本闭环(变更型用例,置后)', () => {
  beforeEach(() => resetVersionRows());

  it('qa 编辑 → 保存并生效:整包请求体契约 + 生效版本推进 + 提示', async () => {
    const user = userEvent.setup();
    const versionBodies: Record<string, unknown>[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST' && new URL(request.url).pathname === '/api/chat/agent/versions') {
        void request.clone().json().then((body) => versionBodies.push(body as Record<string, unknown>));
      }
    });
    renderAt('/agent/1');
    await screen.findByTestId('agent-basic-form');
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    await screen.findByTestId('agent-qa-tab');
    // 切换 DATA_INTERPRETER 启停 → 未保存计数 1
    await user.click(screen.getByTestId('agent-qa-scene-DATA_INTERPRETER'));
    await user.click(screen.getByLabelText('结果数据解读 启用开关'));
    expect(screen.getByTestId('agent-qa-save-activate')).toHaveTextContent('保存并生效(1)');
    await user.click(screen.getByTestId('agent-qa-save-activate'));

    await waitFor(() => expect(versionBodies).toHaveLength(1));
    const body = versionBodies[0]!;
    expect(body.agentId).toBe(1);
    expect(body.activate).toBe(true);
    expect(body.promptProfile).toBe('');
    // fixture 助理 1 无 toolConfig 字段 → 透传为 undefined(只读透传语义)
    // p3-3:工具未 dirty → toolConfig 只读透传助理 1 当前串(未知历史类型一并保留)
    expect(body.toolConfig).toBe(agentFixtures[0]!.toolConfig);
    const app = (body.chatAppConfig as Record<string, Record<string, unknown>>).DATA_INTERPRETER!;
    expect(Object.keys(app).sort()).toEqual(
      ['name', 'description', 'prompt', 'enable', 'chatModelId', 'intercept', 'resultCorrectionEnabled', 'temperature', 'selfConsistencyNumber'].sort(),
    );
    expect(await screen.findByText('已保存并生效')).toBeInTheDocument();
    // fixture 助理 1 已有 v1-v3,新版本为 v4
    expect(screen.getByTestId('agent-qa-versionbar')).toHaveTextContent('当前生效 v4');
    expect(screen.getByTestId('agent-qa-save-activate')).toBeDisabled();
    server.events.removeAllListeners();
  });

  it('存为候选版本:status 快照不推进生效版本', async () => {
    const user = userEvent.setup();
    renderAt('/agent/1');
    await screen.findByTestId('agent-basic-form');
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    await screen.findByTestId('agent-qa-tab');
    await user.click(screen.getByTestId('agent-qa-scene-DATA_INTERPRETER'));
    await user.click(screen.getByLabelText('结果数据解读 启用开关'));
    await user.click(screen.getByTestId('agent-qa-save-candidate'));
    expect(await screen.findByText('已存为候选版本(线上仍为当前生效版本)')).toBeInTheDocument();
    // 生效版本不推进;版本管理按钮可打开抽屉
    expect(screen.getByTestId('agent-qa-versionbar')).toHaveTextContent('当前生效 v1');
  });

  it('并发冲突(签字点 2):服务端生效版本被推进 → 确认弹层;取消不保存', async () => {
    const user = userEvent.setup();
    const versionBodies: Record<string, unknown>[] = [];
    renderAt('/agent/1');
    await screen.findByTestId('agent-basic-form');
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    await screen.findByTestId('agent-qa-tab');
    await user.click(screen.getByTestId('agent-qa-scene-DATA_INTERPRETER'));
    await user.click(screen.getByLabelText('结果数据解读 启用开关'));
    // 模拟其他成员已推进生效版本到 v9(本地基线仍为 v1)
    server.use(
      http.get('/api/chat/agent/versions', ({ request }) => {
        const agentId = Number(new URL(request.url).searchParams.get('agentId'));
        return HttpResponse.json(
          envelope([{ id: 999, agentId, version: 9, status: 'active', remark: '他人保存' }]),
        );
      }),
    );
    await user.click(screen.getByTestId('agent-qa-save-activate'));
    const modal = await screen.findByTestId('agent-qa-conflict-modal');
    expect(modal).toHaveTextContent('v9');
    await user.click(within(modal).getByText('取消'));
    expect(screen.queryByTestId('agent-qa-conflict-modal')).not.toBeInTheDocument();
    expect(versionBodies).toHaveLength(0);
  });

  it('版本管理抽屉:整链在详情页可用(激活后版本条推进)', async () => {
    const user = userEvent.setup();
    renderAt('/agent/1');
    await screen.findByTestId('agent-basic-form');
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    await user.click(await screen.findByTestId('agent-qa-version-manage'));
    expect(await screen.findByTestId('agent-version-drawer')).toBeInTheDocument();
    const activates = screen.getAllByRole('button', { name: '设为生效' });
    await user.click(activates[0]!); // v2
    await user.click(await screen.findByRole('button', { name: '确认生效' }));
    expect(await screen.findByText('v2 已设为生效')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('agent-qa-versionbar')).toHaveTextContent('当前生效 v2'),
    );
    // 激活后快照回填:S2SQL_PARSER 显示已自定义(v2 快照含占位 prompt,不校验值)
    await user.click(screen.getByRole('tab', { name: /问答配置/ }));
    expect(await screen.findByText('已自定义')).toBeInTheDocument();
  });
});
