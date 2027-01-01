// 问答配置页签组件测试(切片 p3-2;受控视图,交互回调经 mock 断言;红线:断言不含 prompt 值)。
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ToastProvider } from '../../shared/ui/toast';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { agentHandlers } from '../../mocks/handlers';
import { modelAppListFixture } from '../../mocks/agent-fixtures';
import { AgentQaTab } from './agent-qa-tab';
import type { QaScenario } from './agent-qa-tab';
import { buildQaDraft } from './version-logic';
import type { QaDraft } from './version-logic';

const server = setupServer(...agentHandlers);
beforeAll(() => server.listen());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const scenarios: QaScenario[] = Object.keys(modelAppListFixture).map((appKey) => ({
  appKey,
  label: modelAppListFixture[appKey]?.name ?? appKey,
  description: modelAppListFixture[appKey]?.description ?? '',
  defaultPrompt: '',
}));

const draft: QaDraft = buildQaDraft(
  {
    visualConfig: { promptProfile: '' },
    chatAppConfig: {
      S2SQL_PARSER: { prompt: '占位', enable: true },
    },
  } as Parameters<typeof buildQaDraft>[0],
  modelAppListFixture,
);

function renderTab(overrides?: Partial<Parameters<typeof AgentQaTab>[0]>) {
  const props: Parameters<typeof AgentQaTab>[0] = {
    editable: true,
    isCreate: false,
    saving: false,
    draft,
    scenarios,
    llmOptions: [
      { id: 1, name: '模型A' },
      { id: 2, name: '模型B' },
    ],
    dirtyKeys: [],
    onPatchApp: vi.fn(),
    onBatchApply: vi.fn(),
    onPlannerPreset: vi.fn(),
    onResetVersioned: vi.fn(),
    onSaveActivate: vi.fn(),
    versionEditable: true,
    activeVersion: 1,
    ...overrides,
  };
  return render(
    <ToastProvider>
      <AgentQaTab {...props} />
    </ToastProvider>,
  );
}

async function selectScene(appKey: string) {
  const user = userEvent.setup();
  await user.click(screen.getByTestId(`agent-qa-scene-${appKey}`));
}

describe('问答配置页签(流水线/场景卡片/编辑器)', () => {
  it('四阶段渲染;S2SQL_PARSER 置顶为默认选中;编辑器显示自定义标记(不校验 prompt 值)', async () => {
    renderTab();
    const nav = screen.getByTestId('agent-qa-tab');
    expect(nav).toHaveTextContent('问题理解');
    expect(nav).toHaveTextContent('意图与问题规划');
    expect(nav).toHaveTextContent('SQL 生成与修正');
    expect(nav).toHaveTextContent('结果与回答');
    // 场景卡片按模板键渲染(主流水线键;分支场景默认折叠)
    expect(screen.getByTestId('agent-qa-scene-S2SQL_PARSER')).toBeInTheDocument();
    expect(screen.getByTestId('agent-qa-scene-DATA_INTERPRETER')).toBeInTheDocument();
    // 编辑器默认选中 S2SQL_PARSER;「已自定义」为状态标记,不含 prompt 内容
    expect(await screen.findByText('已自定义')).toBeInTheDocument();
    expect(screen.getByLabelText('语义SQL解析 提示词模板')).toBeInTheDocument();
  });

  it('QUERY_PLANNER 主场景:无提示词编辑器,拦截开关可编辑', async () => {
    renderTab();
    await selectScene('QUERY_PLANNER');
    expect(await screen.findByLabelText('拦截非数据查询与超范围问题')).toBeInTheDocument();
    expect(screen.queryByLabelText('意图与问题规划 提示词模板')).not.toBeInTheDocument();
  });

  it('搜索过滤场景卡片;仅看已启用过滤禁用场景', async () => {
    const user = userEvent.setup();
    renderTab();
    await screen.findByTestId('agent-qa-scene-S2SQL_PARSER');
    await user.type(screen.getByLabelText('搜索场景，如：SQL / 改写 / 图表'), '修正');
    expect(screen.getByTestId('agent-qa-scene-S2SQL_CORRECTOR')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-qa-scene-S2SQL_PARSER')).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('搜索场景，如：SQL / 改写 / 图表'));
    await user.click(screen.getByLabelText('仅看已启用'));
    expect(screen.getByTestId('agent-qa-scene-S2SQL_PARSER')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-qa-scene-S2SQL_CORRECTOR')).not.toBeInTheDocument();
  });

  it('批量设置模型:应用到已启用场景回调 (modelId, enabled)', async () => {
    const onBatchApply = vi.fn();
    const user = userEvent.setup();
    renderTab({ onBatchApply });
    await screen.findByTestId('agent-qa-scene-S2SQL_PARSER');
    await user.selectOptions(screen.getByLabelText('选择目标应用模型'), '2');
    await user.click(screen.getByRole('button', { name: '应用到已启用场景' }));
    expect(onBatchApply).toHaveBeenCalledWith(2, 'enabled');
    await user.click(screen.getByRole('button', { name: '应用到全部场景' }));
    expect(onBatchApply).toHaveBeenCalledWith(2, 'all');
  });

  it('SMALL_TALK 依赖告警:缺模型缺拦截时展示一键开启;前往配置跳转场景', async () => {
    const onPlannerPreset = vi.fn();
    const user = userEvent.setup();
    renderTab({ onPlannerPreset });
    await screen.findByTestId('agent-qa-scene-S2SQL_PARSER');
    // SMALL_TALK 属条件分支组,默认折叠,先展开
    await user.click(screen.getByRole('button', { name: /分支与旁路/ }));
    await selectScene('SMALL_TALK');
    expect(await screen.findByText('「闲聊与能力引导」依赖尚未就绪')).toBeInTheDocument();
    await user.click(screen.getByTestId('agent-qa-planner-preset'));
    expect(onPlannerPreset).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: '前往配置' }));
    // 已切到规划器场景(主开关可见)
    expect(await screen.findByLabelText('拦截非数据查询与超范围问题')).toBeInTheDocument();
  });

  it('dirty 标记:dirtyKeys 命中的场景卡片出现圆点,通知条展示撤销', async () => {
    const onResetVersioned = vi.fn();
    const user = userEvent.setup();
    renderTab({ dirtyKeys: ['S2SQL_PARSER'], onResetVersioned });
    expect(screen.getByTestId('agent-qa-scene-S2SQL_PARSER').querySelector('.s2-qa-dirty-dot')).toBeInTheDocument();
    expect(screen.getByText(/问答配置有未保存修改\(1 个场景\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '撤销修改' }));
    expect(onResetVersioned).toHaveBeenCalledTimes(1);
  });

  it('场景启停走 onPatchApp', async () => {
    const onPatchApp = vi.fn();
    const user = userEvent.setup();
    renderTab({ onPatchApp });
    await screen.findByTestId('agent-qa-scene-S2SQL_PARSER');
    await user.click(screen.getByLabelText('语义SQL解析 启用开关'));
    expect(onPatchApp).toHaveBeenCalledWith('S2SQL_PARSER', { enable: false });
  });

  it('只读态(非 admin):开关禁用 + 只读提示', () => {
    renderTab({ editable: false });
    expect(screen.getByLabelText('语义SQL解析 启用开关')).toBeDisabled();
    expect(screen.getByText('问答配置与版本管理仅系统管理员可操作,当前为只读视图')).toBeInTheDocument();
  });

  it('分屏对照渲染系统默认模板（真实后端信封），点击变量芯片插入模板变量并支持光标位置插入', async () => {
    server.use(
      http.get('/api/chat/prompt/catalog', () =>
        HttpResponse.json({
          code: 200,
          msg: 'success',
          data: {
            activeProfile: 'default',
            prompts: [
              {
                id: 'S2SQL_PARSER',
                template: 'SYSTEM_DEFAULT_TEMPLATE_LINE_1\nLINE_2',
                requiredVariables: ['question'],
                optionalVariables: ['schema'],
              },
            ],
          },
        }),
      ),
    );
    const onPatchApp = vi.fn();
    const user = userEvent.setup();
    renderTab({ onPatchApp });
    await user.click(await screen.findByTestId('agent-qa-mode-split'));
    expect(await screen.findByTestId('agent-qa-system-template')).toHaveTextContent(
      'SYSTEM_DEFAULT_TEMPLATE_LINE_1',
    );
    await user.click(await screen.findByTestId('agent-qa-var-question'));
    expect(onPatchApp).toHaveBeenCalledWith('S2SQL_PARSER', { prompt: '占位{{question}}' });

    const textarea = screen.getByLabelText('语义SQL解析 提示词模板') as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(1, 1);
    await user.click(screen.getByTestId('agent-qa-var-schema'));
    expect(onPatchApp).toHaveBeenLastCalledWith('S2SQL_PARSER', { prompt: '占{{schema}}位' });
  });

  it('catalog 接口失败时静默降级不崩页', async () => {
    server.use(
      http.get('/api/chat/prompt/catalog', () =>
        HttpResponse.json({ code: 500, msg: 'error', data: null }, { status: 500 }),
      ),
    );
    renderTab();
    expect(await screen.findByTestId('agent-qa-editor')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
