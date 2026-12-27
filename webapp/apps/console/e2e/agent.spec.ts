// 助理管理 GWT 用例 1/3/4/6/7(切片 p3-1 §6;单测覆盖同一状态机,此处验真实浏览器渲染链路)。
// API 用 page.route 拦截,fixture 与 vitest 共用;启停/保存请求体契约在真实浏览器链路复验
// (仅 {id,status};保存体不含 promptProfile/chatAppConfig);新建合并模板 prompt 一律空串(红线)。
import { expect, type Page, test } from '@playwright/test';
import { AGENT_FORBIDDEN_ID } from '../src/features/agent/constants';
import {
  agentFixtures,
  currentUserFixture,
  modelAppListFixture,
} from '../src/mocks/agent-fixtures';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

/** 与 src/mocks/handlers.ts 同语义的 route 版(有状态副本 rows);注册序=LIFO 优先级。 */
async function installAgentRoutes(page: Page) {
  const rows = agentFixtures.map((row) => ({ ...row }));
  // 最低优先级:DELETE /api/chat/agent/:id(403 注入桩=id 4)
  await page.route('**/api/chat/agent/*', (route) => {
    if (route.request().method() !== 'DELETE') {
      return route.fallback();
    }
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    if (id === AGENT_FORBIDDEN_ID) {
      return route.fulfill({ json: envelope(null, 403, '无操作权限(fixture 模拟)') });
    }
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) {
      rows.splice(index, 1);
    }
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({ json: envelope(currentUserFixture) }),
  );
  await page.route('**/api/chat/model/getModelAppList', (route) =>
    route.fulfill({ json: envelope(modelAppListFixture) }),
  );
  await page.route('**/api/chat/agent/updateNonVersionedFields', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown> & { id?: number };
    if (body.id === AGENT_FORBIDDEN_ID) {
      return route.fulfill({ json: envelope(null, 403, '无操作权限(fixture 模拟)') });
    }
    const index = rows.findIndex((row) => row.id === body.id);
    if (index >= 0) {
      rows[index] = { ...rows[index], ...body };
    }
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/api/chat/agent', (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const nextId = Math.max(...rows.map((row) => row.id ?? 0), 0) + 1;
    rows.push({ ...body, id: nextId, status: 1, configVersion: 1, createdBy: 'jack' });
    return route.fulfill({ json: envelope({ ...body, id: nextId, status: 1, configVersion: 1 }) });
  });
  await page.route('**/api/chat/agent/getAgentList', (route) =>
    route.fulfill({ json: envelope(rows) }),
  );
}

test('用例 1(e2e):/agent 渲染 4 行、徽标计数;搜索本地过滤;非 admin 行禁用', async ({ page }) => {
  await installAgentRoutes(page);
  await page.goto('/agent');
  await expect(page.getByRole('table')).toBeVisible();
  for (const name of ['数据分析师', '客服助手', '运维巡检助理', '指标解读助手']) {
    await expect(page.getByText(name)).toBeVisible();
  }
  await expect(page.getByText('共 4 个助理')).toBeVisible();
  const switches = page.getByRole('switch');
  await expect(switches).toHaveCount(4);
  // id 3 非 admin 行:开关与删除均禁用
  const row3 = page.getByText('运维巡检助理').locator('xpath=ancestor::tr');
  await expect(row3.getByRole('switch')).toBeDisabled();
  await expect(row3.getByRole('button', { name: '删除' })).toBeDisabled();
  // 搜索本地过滤
  await page.getByLabel('搜索助理名称或描述').fill('客服');
  await expect(page.getByText('数据分析师')).not.toBeVisible();
  await expect(page.getByText('客服助手')).toBeVisible();
});

test('用例 3(e2e):新建 → 模板合并(prompt 置空)→ 跳 /agent/{id}', async ({ page }) => {
  await installAgentRoutes(page);
  const createBodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/chat/agent')) {
      createBodies.push(request.postDataJSON());
    }
  });
  await page.goto('/agent/new');
  const form = page.getByTestId('agent-basic-form');
  await expect(form).toBeVisible({ timeout: 15_000 });
  await form.getByLabel('助理名称').fill('巡检助理');
  await form.getByLabel('描述').fill('自动巡检');
  await form.getByRole('button', { name: '添加示例' }).click();
  await form.getByLabel('示例问题 1').fill('昨天失败了几单');
  await page.getByTestId('agent-basic-save').click();
  await expect(page.getByText('助理已创建,初始版本 v1')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/agent\/5$/);
  expect(createBodies).toHaveLength(1);
  const body = createBodies[0]!;
  expect(body.name).toBe('巡检助理');
  const chatAppConfig = body.chatAppConfig as Record<string, { prompt?: string }>;
  expect(Object.keys(chatAppConfig)).toEqual(['smallTalk', 'dataInterpreter']);
  expect(Object.values(chatAppConfig).every((app) => app.prompt === '')).toBe(true);
});

test('用例 4(e2e):详情回填;保存体仅非版本化字段(不含 promptProfile/chatAppConfig);基线重置', async ({ page }) => {
  await installAgentRoutes(page);
  const saveBodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('updateNonVersionedFields')) {
      saveBodies.push(request.postDataJSON());
    }
  });
  await page.goto('/agent/2');
  const form = page.getByTestId('agent-basic-form');
  await expect(form).toBeVisible({ timeout: 15_000 });
  await expect(form.getByLabel('助理名称')).toHaveValue('客服助手');
  await expect(form.getByLabel('开启输入联想')).not.toBeChecked();
  const save = page.getByTestId('agent-basic-save');
  await expect(save).toBeDisabled();

  await form.getByLabel('描述').fill('智能客服问答(改)');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('保存成功')).toBeVisible({ timeout: 15_000 });
  expect(saveBodies).toHaveLength(1);
  const body = saveBodies[0]!;
  expect(body).toMatchObject({ id: 2, name: '客服助手', description: '智能客服问答(改)' });
  expect(Object.keys(body).sort()).toEqual(
    ['description', 'enableFeedback', 'enableSearch', 'examples', 'id', 'name', 'toolConfig', 'visualConfig'].sort(),
  );
  expect(body).not.toHaveProperty('promptProfile');
  expect(body).not.toHaveProperty('chatAppConfig');
  // 基线重置:保存禁用、未保存徽标消失
  await expect(save).toBeDisabled();
  await expect(page.getByText('未保存')).toHaveCount(0);
});

test('用例 6(e2e):删除两步确认文案含级联范围;成功刷新;403 档真实报错列表不变', async ({ page }) => {
  await installAgentRoutes(page);
  await page.goto('/agent');
  // 成功档:删除「客服助手」
  const row2 = page.getByText('客服助手').locator('xpath=ancestor::tr');
  await row2.getByRole('button', { name: '删除' }).click();
  const modal = page.getByTestId('agent-delete-modal');
  await expect(modal).toBeVisible({ timeout: 15_000 });
  await expect(modal).toContainText('版本记录');
  await expect(modal).toContainText('记忆数据保留');
  await modal.getByRole('button', { name: '确认删除' }).click();
  await expect(page.getByText('删除成功')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('共 3 个助理')).toBeVisible();
  await expect(page.getByText('客服助手')).toHaveCount(0);

  // 失败档:id 4(注入桩)→ 403 message + 列表不变
  const row4 = page.getByText('指标解读助手').locator('xpath=ancestor::tr');
  await row4.getByRole('button', { name: '删除' }).click();
  const modal4 = page.getByTestId('agent-delete-modal');
  await expect(modal4).toBeVisible({ timeout: 15_000 });
  await modal4.getByRole('button', { name: '确认删除' }).click();
  await expect(page.getByText('无操作权限(fixture 模拟)')).toBeVisible({ timeout: 15_000 });
  // strict 模式:级联确认文案内也含该名,此处定位表格单元格
  await expect(page.getByRole('cell', { name: '指标解读助手', exact: true })).toBeVisible();
  await expect(page.getByText('共 3 个助理')).toBeVisible();
});

test('用例 7(e2e):深链 /agent/2 直达详情回填;/agent 回列表', async ({ page }) => {
  await installAgentRoutes(page);
  await page.goto('/agent/2');
  const form = page.getByTestId('agent-basic-form');
  await expect(form.getByLabel('助理名称')).toHaveValue('客服助手', { timeout: 15_000 });
  await expect(page.getByRole('tab', { name: '问答配置' })).toBeDisabled();
  // 返回(无脏数据)回列表
  await page.getByRole('button', { name: '返回' }).click();
  await expect(page.getByText('共 4 个助理')).toBeVisible({ timeout: 15_000 });
});
