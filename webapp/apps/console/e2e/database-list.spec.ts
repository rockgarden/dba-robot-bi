// 数源连接列表 GWT 用例 1/4（切片 p2-1 §6；单测覆盖同一状态机，此处验真实浏览器渲染链路）。
// API 用 page.route 拦截，fixture 与 vitest 共用；MSW 的 msw/node 只能在 Node 侧用，
// 浏览器侧直接 route.fulfill 同语义 envelope。
import { expect, type Page, test } from '@playwright/test';
import { databaseFixtures, DELETE_FAIL_ID } from '../src/mocks/database-fixtures';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

/**
 * 与 src/mocks/handlers.ts 同语义的 route 版。rows 是可变副本，删除会从列表生效。
 * 注册顺序：page.route 后注册的先匹配（LIFO）——getDatabaseList 模式最精确，
 * 放最后注册，保证 DELETE /:id 不被列表模式吞掉、列表 GET 不落入 DELETE 模式。
 */
async function installDatabaseRoutes(page: Page) {
  const rows = databaseFixtures.map((row) => ({ ...row }));
  await page.route('**/api/semantic/database/*', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    if (id === DELETE_FAIL_ID) {
      return route.fulfill({ json: envelope(null, 500, '删除失败（fixture 模拟）') });
    }
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) {
      rows.splice(index, 1);
    }
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/api/telemetry/events', (route) =>
    route.fulfill({ json: envelope(null) }),
  );
  await page.route('**/api/semantic/database/getDatabaseList', (route) =>
    route.fulfill({ json: envelope(rows) }),
  );
}

test('用例 1:打开 /database 渲染 3 行、徽标计数与时间格式化', async ({ page }) => {
  await installDatabaseRoutes(page);
  await page.goto('/database');
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByText('demo-mysql')).toBeVisible();
  await expect(page.getByText('demo-clickhouse')).toBeVisible();
  await expect(page.getByText('readonly-hive')).toBeVisible();
  await expect(page.getByText('共 3 个连接')).toBeVisible();
  // 更新时间 YYYY-MM-DD HH:mm:ss 形状 × 3 行（依赖本地时区，只断形状）
  await expect(page.locator('td', { hasText: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/ })).toHaveCount(3);
});

test('用例 4:删除确认发出 DELETE 且列表刷新;取消不发请求', async ({ page }) => {
  await installDatabaseRoutes(page);
  const deleteCalls: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'DELETE') {
      deleteCalls.push(request.url());
    }
  });
  await page.goto('/database');
  await expect(page.getByText('demo-mysql')).toBeVisible();

  // 取消分支:无 DELETE 请求
  await page.getByRole('button', { name: '删除' }).first().click();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByText('demo-mysql')).toBeVisible();
  expect(deleteCalls).toHaveLength(0);

  // 确认分支:DELETE /api/semantic/database/1 + 列表刷新为 2 行
  await page.getByRole('button', { name: '删除' }).first().click();
  await page.getByRole('button', { name: '确认' }).click();
  await expect(page.getByText('共 2 个连接')).toBeVisible();
  await expect(page.getByText('demo-mysql')).toHaveCount(0);
  expect(deleteCalls).toHaveLength(1);
  expect(deleteCalls[0]).toContain('/api/semantic/database/1');
});
