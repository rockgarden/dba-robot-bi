// 数源连接列表 GWT 用例 1/4（切片 p2-1 §6；单测覆盖同一状态机，此处验真实浏览器渲染链路）。
// API 用 page.route 拦截，fixture 与 vitest 共用；MSW 的 msw/node 只能在 Node 侧用，
// 浏览器侧直接 route.fulfill 同语义 envelope。
import { expect, type Page, test } from '@playwright/test';
import {
  databaseDetailFixture,
  databaseFixtures,
  databaseParametersFixture,
  DELETE_FAIL_ID,
  DETAIL_PASSWORD_CIPHERTEXT,
  sqlResultFixture,
  TEST_CONNECT_FAIL_NAME,
} from '../src/mocks/database-fixtures';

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
    // 只承接 DELETE;详情/参数等 GET 交给后注册的编辑台 handler(LIFO:后注册者先匹配)
    if (route.request().method() !== 'DELETE') {
      return route.fallback();
    }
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

/**
 * 编辑台路由(p2-2):必须在 installDatabaseRoutes 之后调用才拿得到 LIFO 优先级。
 * 数字路径的 GET 是详情;其余路径(getDatabaseParameters 等)回落到具体 handler。
 */
async function installEditorRoutes(page: Page) {
  await page.route('**/api/semantic/database/executeSql', (route) =>
    route.fulfill({ json: envelope(sqlResultFixture) }),
  );
  await page.route('**/api/semantic/database/createOrUpdateDatabase', (route) =>
    route.fulfill({ json: envelope({ id: 1, name: 'demo-mysql' }) }),
  );
  await page.route('**/api/semantic/database/testConnect', (route) => {
    const body = route.request().postDataJSON() as { name?: string };
    if (body.name === TEST_CONNECT_FAIL_NAME) {
      return route.fulfill({ json: envelope(null, 500, '连接失败（fixture 模拟）') });
    }
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/api/semantic/database/getDatabaseParameters', (route) =>
    route.fulfill({ json: envelope(databaseParametersFixture) }),
  );
  await page.route('**/api/semantic/database/*', (route) => {
    const request = route.request();
    const segment = new URL(request.url()).pathname.split('/').pop() ?? '';
    if (request.method() === 'GET' && /^\d+$/.test(segment)) {
      return route.fulfill({ json: envelope(databaseDetailFixture(Number(segment))) });
    }
    return route.fallback();
  });
}

test('用例 2(e2e):点击行打开编辑台;密码不回显(DOM 红线)', async ({ page }) => {
  await installDatabaseRoutes(page);
  await installEditorRoutes(page);
  await page.goto('/database');
  await expect(page.getByRole('table').getByText('demo-mysql')).toBeVisible();

  await page.getByRole('table').getByText('demo-mysql').click();
  const editor = page.getByTestId('database-editor');
  await expect(editor).toBeVisible({ timeout: 15_000 });
  // 断言收窄到编辑台容器:列表搜索框 aria-label「搜索连接名称或描述」会子串撞「连接名称」
  await expect(editor.getByLabel('连接名称')).toHaveValue('demo-mysql');
  await expect(editor.getByLabel('用户名')).toHaveValue('fixture-user');

  // 红线①:密码框空 + 占位文案;假密文不得出现在整个文档的任何位置
  const passwordInput = editor.getByLabel('密码');
  await expect(passwordInput).toHaveValue('');
  await expect(passwordInput).toHaveAttribute('placeholder', '留空保持原密码');
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  expect(html).not.toContain(DETAIL_PASSWORD_CIPHERTEXT);

  // 权限红线:无编辑权限行没有可点击样式,不触发编辑台
  await expect(page.locator('tr', { hasText: 'readonly-hive' })).not.toHaveClass(/s2-row-clickable/);
});

test('用例 4(e2e):编辑台测试连接成功提示', async ({ page }) => {
  await installDatabaseRoutes(page);
  await installEditorRoutes(page);
  await page.goto('/database');
  await page.getByRole('table').getByText('demo-mysql').click();
  await expect(page.getByTestId('database-editor')).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: '测试连接' }).click();
  await expect(page.getByText('连接测试通过')).toBeVisible();
});

test('用例 1:打开 /database 渲染 3 行、徽标计数与时间格式化', async ({ page }) => {
  await installDatabaseRoutes(page);
  await page.goto('/database');
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('table').getByText('demo-mysql')).toBeVisible();
  await expect(page.getByText('demo-clickhouse')).toBeVisible();
  await expect(page.getByText('readonly-hive')).toBeVisible();
  await expect(page.getByText('共 3 个连接')).toBeVisible();
  // 更新时间 YYYY-MM-DD HH:mm 形状 × 3 行（依赖本地时区，只断形状）
  await expect(page.locator('td', { hasText: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/ })).toHaveCount(3);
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
  await expect(page.getByRole('table').getByText('demo-mysql')).toBeVisible();

  // 取消分支:无 DELETE 请求
  await page.getByTestId('database-more-1').click();
  await page.getByTestId('database-delete-1').click();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByRole('table').getByText('demo-mysql')).toBeVisible();
  expect(deleteCalls).toHaveLength(0);

  // 确认分支:DELETE /api/semantic/database/1 + 列表刷新为 2 行
  await page.getByTestId('database-more-1').click();
  await page.getByTestId('database-delete-1').click();
  await page.getByRole('button', { name: '确认' }).click();
  await expect(page.getByText('共 2 个连接')).toBeVisible();
  await expect(page.getByRole('table').getByText('demo-mysql')).toHaveCount(0);
  expect(deleteCalls).toHaveLength(1);
  expect(deleteCalls[0]).toContain('/api/semantic/database/1');
});

// B1-2 一致性守卫前端镜像:留空沿用密码时改 URL 被拦截(不发请求),重输密码放行
test('用例 5(e2e):留空沿用+改 URL → 拦截提示重输密码;输入新密码放行', async ({ page }) => {
  await installDatabaseRoutes(page);
  await installEditorRoutes(page);
  const savedBodies: Array<Record<string, unknown>> = [];
  // LIFO:后注册者先匹配,覆盖 installEditorRoutes 的兜底 fulfill
  await page.route('**/api/semantic/database/createOrUpdateDatabase', (route) => {
    savedBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill({ json: envelope({ id: 1, name: 'demo-mysql' }) });
  });
  await page.goto('/database');
  await page.getByRole('table').getByText('demo-mysql').click();
  const editor = page.getByTestId('database-editor');
  await expect(editor).toBeVisible({ timeout: 15_000 });

  // 改 URL + 密码留空(沿用路径)→ 前端拦截,不发 createOrUpdateDatabase
  await editor.getByLabel('JDBC URL').fill('jdbc:mysql://attacker-host:3306/demo');
  await page.getByRole('button', { name: /^保存$/ }).click();
  await expect(editor.getByText('连接信息已变更，请重新输入密码')).toBeVisible();
  await expect(editor.getByLabel('密码')).toBeFocused();
  expect(savedBodies).toHaveLength(0);

  // 输入新密码 → 显式改密路径,保存放行且 payload 非占位符
  await editor.getByLabel('密码').fill('new-password-1');
  await page.getByRole('button', { name: /^保存$/ }).click();
  await expect(page.getByText('保存成功')).toBeVisible();
  expect(savedBodies).toHaveLength(1);
  expect(savedBodies[0]?.password).not.toBe('******');
});
