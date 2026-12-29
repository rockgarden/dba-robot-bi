// JSON 批量编辑模态测试(切片 p2-3 §6 用例 7 的单测部分;红线纯函数直测 + CM6 挂载冒烟)。
// CodeMirror 6 jsdom 适配同 database-sql-drawer.test.tsx(Range 几何 API + rAF)。
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { llmHandlers } from '../../mocks/handlers';
import { llmFixtures, SECRET_KEY_PLACEHOLDER } from '../../mocks/llm-fixtures';
import LlmJsonModal, { restoreSecretKeys, serializeForEditor } from './llm-json-modal';
import { API_KEY_MASK } from './api';

const server = setupServer(...llmHandlers);
beforeAll(() => {
  server.listen();
  // jsdom 的 Range 未实现 CM6 光标测量所需的几何 API
  const rects = () => ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: [][Symbol.iterator](),
  });
  const rect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 });
  if (!Range.prototype.getClientRects) {
    Object.defineProperty(Range.prototype, 'getClientRects', { value: rects });
  }
  if (!Range.prototype.getBoundingClientRect) {
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { value: rect });
  }
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

if (!globalThis.requestAnimationFrame) {
  (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 16);
}

describe('JSON 序列化红线纯函数', () => {
  it('serializeForEditor:secretKey 渲染前替换为 "******",旧值入内存映射', () => {
    const { text, secretKeys } = serializeForEditor(llmFixtures);
    expect(text).not.toContain(SECRET_KEY_PLACEHOLDER);
    expect(secretKeys.get(1)).toBe(SECRET_KEY_PLACEHOLDER);
    const parsed = JSON.parse(text) as { config?: { secretKey?: string } }[];
    expect(parsed[0]?.config?.secretKey).toBe(API_KEY_MASK);
    expect(parsed[1]?.config?.secretKey).toBeUndefined();
  });

  it('restoreSecretKeys:占位/缺失恢复内存原值;改写视为新值;移除条目进 deleteIds', () => {
    // 占位恢复
    const kept = restoreSecretKeys(
      [{ id: 1, name: 'a', config: { provider: 'OPEN_AI', apiKey: API_KEY_MASK, secretKey: API_KEY_MASK } }],
      llmFixtures,
    );
    expect(kept.models[0]?.config?.secretKey).toBe(SECRET_KEY_PLACEHOLDER);
    // 缺失也恢复(防误清空)
    const missing = restoreSecretKeys([{ id: 1, name: 'a', config: { provider: 'OPEN_AI' } }], llmFixtures);
    expect(missing.models[0]?.config?.secretKey).toBe(SECRET_KEY_PLACEHOLDER);
    // 用户改写新值 → 保留
    const rewritten = restoreSecretKeys(
      [{ id: 1, name: 'a', config: { secretKey: 'user-new-secret' } }],
      llmFixtures,
    );
    expect(rewritten.models[0]?.config?.secretKey).toBe('user-new-secret');
    // 条目被移除 → deleteIds(基于全部原始 id,不只含 secretKey 的条目)
    const removed = restoreSecretKeys(llmFixtures.slice(0, 1), llmFixtures);
    expect(removed.deleteIds).toEqual([2, 3]);
  });
});

describe('JSON 批量编辑模态', () => {
  function renderModal(onSaved: () => void = () => {}) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    });
    return render(
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <LlmJsonModal models={llmFixtures} onSaved={onSaved} onClose={() => {}} />
        </QueryClientProvider>
      </ToastProvider>,
    );
  }

  it('打开:CM6 渲染 3 条(apiKey 占位形态),DOM 无 secretKey 明文', () => {
    renderModal();
    const modal = screen.getByTestId('llm-json-modal');
    expect(modal).toBeInTheDocument();
    expect(modal.textContent).toContain('demo-openai');
    expect(modal.textContent).toContain(API_KEY_MASK);
    expect(document.body.innerHTML).not.toContain(SECRET_KEY_PLACEHOLDER);
  });

  it('语法错误:即时提示且保存禁用', async () => {
    const user = userEvent.setup();
    renderModal();
    const content = document.querySelector<HTMLElement>('.cm-content');
    expect(content).not.toBeNull();
    content!.focus();
    // userEvent 的键描述符里 "{" 是特殊字符起始,字面 "{" 须写成 "{{"
    await user.type(content!, '{{');
    expect(await screen.findByTestId('llm-json-syntax-error')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  it('保存:PUT 请求体 secretKey 已恢复原值、apiKey 保持占位、deleteIds 为空', async () => {
    const user = userEvent.setup();
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.put('/api/chat/model/json', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ code: 200, msg: 'success', data: [], timestamp: 0, traceId: 'mock' });
      }),
    );
    renderModal();
    const save = await screen.findByRole('button', { name: '保存' });
    await user.click(save);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(bodies).toHaveLength(1);
    const models = bodies[0]?.models as { config?: { secretKey?: string; apiKey?: string } }[];
    expect(models[0]?.config?.secretKey).toBe(SECRET_KEY_PLACEHOLDER);
    expect(models[0]?.config?.apiKey).toBe(API_KEY_MASK);
    expect(bodies[0]?.deleteIds).toEqual([]);
  });
});
