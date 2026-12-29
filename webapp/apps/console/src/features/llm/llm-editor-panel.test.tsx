// 大模型编辑台状态机测试(切片 p2-3 §6 用例 2/3/4/8 的单测部分;DOM 红线同时由 e2e 承接)。
// 密钥语义见任务包 §0.b-2/3:apiKey 编辑态回传 "******" 走后端沿用;secretKey 后端无沿用
// 语义——编辑态回传内存旧值;新增态两者都必须真填("******" 前端先行拦截)。
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { llmHandlers } from '../../mocks/handlers';
import { llmFixtures, SECRET_KEY_PLACEHOLDER } from '../../mocks/llm-fixtures';
import LlmEditorPanel from './llm-editor-panel';
import type { EditorTarget } from './llm-editor-panel';
import { API_KEY_MASK } from './api';

const server = setupServer(...llmHandlers);
beforeAll(() => server.listen());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function renderPanel(target: EditorTarget) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <ToastProvider>
      <QueryClientProvider client={queryClient}>
        <LlmEditorPanel target={target} onSaved={() => {}} onClose={() => {}} />
      </QueryClientProvider>
    </ToastProvider>,
  );
}

/** 捕获 PUT /api/chat/model(编辑保存)请求体。 */
function captureUpdateBody(): { bodies: Record<string, unknown>[] } {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.put('/api/chat/model', async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ code: 200, msg: 'success', data: bodies[0], timestamp: 0, traceId: 'mock' });
    }),
  );
  return { bodies };
}

/** 捕获 POST /api/chat/model(新建保存)请求体。 */
function captureCreateBody(): { bodies: Record<string, unknown>[] } {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.post('/api/chat/model', async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ code: 200, msg: 'success', data: bodies[0], timestamp: 0, traceId: 'mock' });
    }),
  );
  return { bodies };
}

describe('大模型编辑台', () => {
  it('用例 2:编辑态回填非密钥字段;apiKey/secretKey 盲输入且 DOM 不含 secretKey', async () => {
    const user = userEvent.setup();
    renderPanel({ mode: 'edit', model: llmFixtures[0]! });
    expect(await screen.findByLabelText('模型名称')).toHaveValue('demo-openai');
    expect(await screen.findByLabelText('BaseUrl')).toHaveValue('https://fixture-api.example.com/v1');
    // 红线:apiKey/secretKey 框空 + 占位文案;secretKey 明文不得出现在任何 DOM 里
    const apiKeyInput = screen.getByLabelText('ApiKey') as HTMLInputElement;
    expect(apiKeyInput).toHaveValue('');
    expect(apiKeyInput).toHaveAttribute('placeholder', '留空保持原 API Key');
    // secretKey 在高级折叠区内
    await user.click(screen.getByRole('button', { name: '高级参数' }));
    const secretInput = screen.getByLabelText('Secret Key') as HTMLInputElement;
    expect(secretInput).toHaveValue('');
    expect(secretInput).toHaveAttribute('placeholder', '留空保持原 Secret Key');
    expect(document.body.innerHTML).not.toContain(SECRET_KEY_PLACEHOLDER);
  });

  it('用例 3:留空密钥保存 → apiKey 回传 "******"(沿用)、secretKey 回传内存旧值(无沿用语义)', async () => {
    const user = userEvent.setup();
    const { bodies } = captureUpdateBody();
    renderPanel({ mode: 'edit', model: llmFixtures[0]! });
    await screen.findByLabelText('模型名称');
    await screen.findByLabelText('ApiKey');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    const config = bodies[0]?.config as Record<string, unknown>;
    expect(bodies[0]?.id).toBe(1);
    expect(config.apiKey).toBe(API_KEY_MASK);
    expect(config.secretKey).toBe(SECRET_KEY_PLACEHOLDER);
  });

  it('输入新密钥保存 → 请求体携带新值(不改 provider 时的联动不覆盖用户输入)', async () => {
    const user = userEvent.setup();
    const { bodies } = captureUpdateBody();
    renderPanel({ mode: 'edit', model: llmFixtures[0]! });
    await screen.findByLabelText('模型名称');
    const apiKeyInput = await screen.findByLabelText('ApiKey');
    await user.type(apiKeyInput, 'sk-new-value');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    const config = bodies[0]?.config as Record<string, unknown>;
    expect(config.apiKey).toBe('sk-new-value');
  });

  it('用例 8:动态参数渲染——provider 下拉(candidateValues)、module 分组、依赖显隐联动', async () => {
    const user = userEvent.setup();
    renderPanel({ mode: 'edit', model: llmFixtures[0]! });
    expect(await screen.findByText('对话模型配置')).toBeInTheDocument();
    const provider = (await screen.findByLabelText('接口协议')) as HTMLSelectElement;
    expect(provider).toHaveValue('OPEN_AI');
    // OPEN_AI → apiKey 可见(dataType=password);切到 OLLAMA → 隐藏(dependencies.includesValue)
    expect(screen.getByLabelText('ApiKey')).toBeInTheDocument();
    await user.selectOptions(provider, 'OLLAMA');
    expect(screen.queryByLabelText('ApiKey')).not.toBeInTheDocument();
    await user.selectOptions(provider, 'OPEN_AI');
    expect(screen.getByLabelText('ApiKey')).toBeInTheDocument();
  });

  it('provider 变更联动:依赖参数按 setDefaultValue 自动填默认值', async () => {
    const user = userEvent.setup();
    renderPanel({ mode: 'create' });
    const provider = (await screen.findByLabelText('接口协议')) as HTMLSelectElement;
    expect(provider).toHaveValue('OPEN_AI');
    // 清空 baseUrl → 切 OLLAMA(fixture 无该 provider 默认值,不覆盖)→ 切回 OPEN_AI 填入默认
    const baseUrl = screen.getByLabelText('BaseUrl') as HTMLInputElement;
    await user.clear(baseUrl);
    await user.selectOptions(provider, 'OLLAMA');
    expect(baseUrl).toHaveValue('');
    await user.selectOptions(provider, 'OPEN_AI');
    expect(baseUrl).toHaveValue('https://fixture-api.example.com/v1');
  });

  it('用例 4:新增校验——apiKey 留空/占位符均拦截,不发保存请求', async () => {
    const user = userEvent.setup();
    const { bodies } = captureCreateBody();
    renderPanel({ mode: 'create' });
    await screen.findByText('新建大模型连接');
    await screen.findByLabelText('ApiKey');
    await user.type(screen.getByLabelText('模型名称'), 'new-model');
    // apiKey 留空
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByText('新增连接必须填写 API Key')).toBeInTheDocument();
    // apiKey 字面 "******"(后端对新增会拒,前端先行拦截)
    await user.type(screen.getByLabelText('ApiKey'), API_KEY_MASK);
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(
      screen.getByText('新增连接不能使用 "******" 占位符，请填写真实 API Key'),
    ).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
  });

  it('新增:真值保存 → POST 携带 config(apiKey 为输入值)', async () => {
    const user = userEvent.setup();
    const { bodies } = captureCreateBody();
    renderPanel({ mode: 'create' });
    await screen.findByText('新建大模型连接');
    const apiKeyInput = await screen.findByLabelText('ApiKey');
    await user.type(screen.getByLabelText('模型名称'), 'new-model');
    await user.type(apiKeyInput, 'sk-real');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    const config = bodies[0]?.config as Record<string, unknown>;
    expect(config.apiKey).toBe('sk-real');
    expect(config.provider).toBe('OPEN_AI');
  });
});
