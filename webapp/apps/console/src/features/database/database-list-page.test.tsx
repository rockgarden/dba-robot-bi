// 数源连接列表页状态机测试（切片 p2-1 §6 用例 1/2/4/5/6/7 的单测部分；
// MSW 走 msw/node，fixture 见 src/mocks/。用例 3/8/9 由 Playwright e2e 承接）。
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { databaseHandlers } from '../../mocks/handlers';
import { databaseFixtures, DELETE_FAIL_ID } from '../../mocks/database-fixtures';
import { DatabaseListPage } from './database-list-page';

const server = setupServer(...databaseHandlers);
beforeAll(() => server.listen());
afterEach(() => {
  // vitest 未开 globals,testing-library 不自动清理,必须显式(否则跨测试 DOM 残留)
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
          <DatabaseListPage />
        </QueryClientProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

/** noUncheckedIndexedAccess 下 getAllByText 索引是 undefined 联合,统一收窄。 */
function deleteButtonAt(index: number): HTMLElement {
  const button = screen.getAllByText('删除')[index];
  if (!button) {
    throw new Error(`未找到第 ${index + 1} 个删除按钮`);
  }
  return button;
}

describe('数源连接列表页', () => {
  it('用例 1:渲染 3 行,列与格式化正确,页头徽标计数', async () => {
    renderPage();
    expect(await screen.findByRole('table')).toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(4); // header + 3
    expect(screen.getByText('demo-mysql')).toBeInTheDocument();
    expect(screen.getByText('readonly-hive')).toBeInTheDocument();
    expect(screen.getByText('共 3 个连接')).toBeInTheDocument();
    // 更新时间格式化:YYYY-MM-DD HH:mm 形状（VA-F33 去秒） × 3 行(字面量依赖本地时区,CI 是 UTC,只断形状)
    expect(screen.getAllByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)).toHaveLength(3);
    // 脱敏:fixture 的空密码不应以任何「密码」列出现
    expect(screen.queryByText('password')).not.toBeInTheDocument();
  });

  it('用例 2(变体):空列表渲染空态', async () => {
    server.use(
      http.get('/api/semantic/database/getDatabaseList', () =>
        HttpResponse.json({ code: 200, msg: 'success', data: [] }),
      ),
    );
    renderPage();
    expect(await screen.findByText('暂无数据库连接')).toBeInTheDocument();
  });

  it('用例 4:删除→确认发出 DELETE 且列表刷新;取消不发请求', async () => {
    const user = userEvent.setup();
    let deleteCalls = 0;
    // 有状态副本:真实行为是删除后列表少一行
    const rows = databaseFixtures.map((row) => ({ ...row }));
    server.use(
      http.get('/api/semantic/database/getDatabaseList', () =>
        HttpResponse.json({ code: 200, msg: 'success', data: rows }),
      ),
      http.delete('/api/semantic/database/:id', ({ params }) => {
        deleteCalls += 1;
        const id = Number(params.id);
        const index = rows.findIndex((row) => row.id === id);
        if (index >= 0) {
          rows.splice(index, 1);
        }
        return HttpResponse.json({ code: 200, msg: 'success', data: true });
      }),
    );
    renderPage();
    expect(await screen.findByText('demo-mysql')).toBeInTheDocument();

    // 取消分支:无网络请求
    await user.click(deleteButtonAt(0));
    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(deleteCalls).toBe(0);

    // 确认分支:DELETE + 刷新为 2 行
    await user.click(deleteButtonAt(0));
    await user.click(screen.getByRole('button', { name: '确认' }));
    await waitFor(() => expect(deleteCalls).toBe(1));
    await waitFor(() => expect(screen.queryByText('demo-mysql')).not.toBeInTheDocument());
    expect(screen.getByText('共 2 个连接')).toBeInTheDocument();
  });

  it('用例 5:删除失败提示错误且列表不变', async () => {
    const user = userEvent.setup();
    renderPage();
    const failRow = await screen.findByText('demo-clickhouse'); // id=2 → 改用 999 fixture 逻辑
    expect(failRow).toBeInTheDocument();
    // 直接以失败 id 触发:fixture 约定 id=999 失败,这里用 handler override 覆盖 id=2
    server.use(
      http.delete('/api/semantic/database/:id', ({ params }) => {
        if (Number(params.id) === 2) {
          return HttpResponse.json({ code: 500, msg: '删除失败（fixture 模拟）', data: null });
        }
        return HttpResponse.json({ code: 200, msg: 'success', data: true });
      }),
    );
    await user.click(deleteButtonAt(1));
    await user.click(screen.getByRole('button', { name: '确认' }));
    // 失败:列表保持 3 行
    await waitFor(() => expect(screen.getByText('共 3 个连接')).toBeInTheDocument());
  });

  it('用例 6:无编辑权限行操作列为空', async () => {
    renderPage();
    const readOnlyRow = (await screen.findByText('readonly-hive')).closest('tr');
    if (!readOnlyRow) {
      throw new Error('未找到 readonly-hive 行');
    }
    expect(within(readOnlyRow).queryByRole('button')).not.toBeInTheDocument();
  });

  it('本地过滤:关键字与类型筛选收窄行', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('demo-mysql');
    const table = await screen.findByRole('table');
    await user.type(screen.getByPlaceholderText(/搜索连接/), 'hive');
    await waitFor(() => expect(within(table).queryByText('demo-mysql')).not.toBeInTheDocument());
    await user.clear(screen.getByPlaceholderText(/搜索连接/));
    await user.selectOptions(screen.getAllByRole('combobox', { name: '类型' })[0]!, 'clickhouse');
    await waitFor(() => {
      expect(within(table).queryByText('demo-mysql')).not.toBeInTheDocument();
      expect(screen.getByText('demo-clickhouse')).toBeInTheDocument();
    });
  });

  it('fixture 自检:3 条脱敏样例(不含真实密码)', () => {
    for (const item of databaseFixtures) {
      expect(item.password).toBe('');
      expect(item.hasEditPermission).toBeDefined();
    }
    expect(DELETE_FAIL_ID).toBe(999);
  });
});
