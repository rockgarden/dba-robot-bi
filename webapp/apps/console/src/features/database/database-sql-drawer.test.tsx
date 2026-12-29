// SQL 抽屉状态机测试(切片 p2-2 §6 用例 7:执行回显 + 空 SQL 不发请求 + 失败提示)。
// CodeMirror 6 无 React 包装器,jsdom 下经 DOM 节点上的 cmView 内部引用注入文档,
// 避开 contenteditable 模拟输入的浏览器差异(只测状态机,CM 自身行为归 e2e/真实浏览器)。
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { databaseHandlers } from '../../mocks/handlers';
import DatabaseSqlDrawer from './database-sql-drawer';

const server = setupServer(...databaseHandlers);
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

// jsdom 默认无 requestAnimationFrame,CM6 更新循环依赖它
if (!globalThis.requestAnimationFrame) {
  (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 16);
}

function renderDrawer() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  render(
    <ToastProvider>
      <QueryClientProvider client={queryClient}>
        <DatabaseSqlDrawer id={1} onClose={() => {}} />
      </QueryClientProvider>
    </ToastProvider>,
  );
}

/** 对 CM6 contenteditable 模拟键入(userEvent 走 beforeinput,CM6 由此接管)。 */
async function typeEditorSql(user: ReturnType<typeof userEvent.setup>, text: string) {
  const content = document.querySelector<HTMLElement>('.cm-content');
  if (!content) {
    throw new Error('CodeMirror content not mounted');
  }
  content.focus();
  await user.type(content, text);
}

describe('数源 SQL 抽屉', () => {
  it('用例 7:输入 SQL 执行 → POST {id, sql} 且结果表格渲染', async () => {
    const user = userEvent.setup();
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post('/api/semantic/database/executeSql', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({
          code: 200,
          msg: 'success',
          data: {
            columns: [
              { nameEn: 'id', name: 'ID', type: 'BIGINT' },
              { nameEn: 'name', name: '名称', type: 'VARCHAR' },
            ],
            resultList: [
              { id: 1, name: 'demo-row-1' },
              { id: 2, name: 'demo-row-2' },
            ],
          },
          timestamp: 0,
          traceId: 'mock',
        });
      }),
    );
    renderDrawer();
    await typeEditorSql(user, 'select id, name from demo');
    await user.click(screen.getByRole('button', { name: '执行' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ id: 1, sql: 'select id, name from demo' });
    expect(await screen.findByText('demo-row-1')).toBeInTheDocument();
    expect(screen.getByText('demo-row-2')).toBeInTheDocument();
  });

  it('用例 7(失败):约定标记触发失败提示', async () => {
    const user = userEvent.setup();
    renderDrawer();
    await typeEditorSql(user, 'select * from broken_table');
    await user.click(screen.getByRole('button', { name: '执行' }));
    expect(await screen.findByText('SQL 执行失败(fixture 模拟)')).toBeInTheDocument();
  });

  it('空 SQL 点击执行 → 不发请求', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.post('/api/semantic/database/executeSql', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ code: 200, msg: 'success', data: null, timestamp: 0, traceId: 'mock' });
      }),
    );
    renderDrawer();
    await user.click(screen.getByRole('button', { name: '执行' }));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(bodies).toHaveLength(0);
  });
});
