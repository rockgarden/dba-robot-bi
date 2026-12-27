// 助理管理 GWT 用例(p3-1 §6 + p3-2 §6:CI 用例 4/5/6/7/8/10;单测覆盖同一状态机,
// 此处验真实浏览器渲染链路)。API 用 page.route 拦截(LIFO 注册序),fixture 与 vitest 共用。
// 红线:断言不含 prompt 值(保存体仅校验结构与空串/非空,不比对内容);新建合并 prompt 置空。
import { expect, type Page, test } from '@playwright/test';
import { AGENT_FORBIDDEN_ID } from '../src/features/agent/constants';
import {
  agentFixtures,
  currentUserFixture,
  modelAppListFixture,
  nonAdminUserFixture,
  versionDetailFixture,
  versionDiffFixture,
  versionRowsFixture,
} from '../src/mocks/agent-fixtures';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

/** 与 src/mocks/handlers.ts 同语义的 route 版(有状态副本 rows/versionRows);注册序=LIFO 优先级。 */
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
  await page.route('**/api/chat/model/json', (route) =>
    route.fulfill({
      json: envelope([
        { id: 1, name: '模型A' },
        { id: 2, name: '模型B' },
      ]),
    }),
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

  // ---- p3-2 版本五接口(注册在后=优先级高于上面的 fallback 路由)----
  const versionRows = versionRowsFixture.map((row) => ({ ...row }));
  // Playwright glob 不匹配查询串:version 接口全带 ?agentId=…,模式须以 * 收尾(* 不跨 /,
  // 故 versions* 不会误吞 versions/diff、versions/activate)
  await page.route('**/api/chat/agent/versionDetail*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const detail = versionDetailFixture[`${params.get('agentId')}:${params.get('version')}`];
    if (!detail) {
      return route.fulfill({ json: envelope(null, 404, '版本不存在(fixture 模拟)') });
    }
    return route.fulfill({ json: envelope(detail) });
  });
  await page.route('**/api/chat/agent/versions/diff*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const base = Number(params.get('baseVersion'));
    const target = Number(params.get('targetVersion'));
    if (base === target) {
      return route.fulfill({
        json: envelope({ ...versionDiffFixture, hasChanges: false, chatAppDiffs: {}, promptProfileDiff: undefined }),
      });
    }
    return route.fulfill({ json: envelope(versionDiffFixture) });
  });
  await page.route('**/api/chat/agent/versions/activate*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const agentId = Number(params.get('agentId'));
    const version = Number(params.get('version'));
    if (agentId === AGENT_FORBIDDEN_ID) {
      return route.fulfill({ json: envelope(null, 403, '无操作权限(fixture 模拟)') });
    }
    const target = versionRows.find((row) => row.agentId === agentId && row.version === version);
    if (!target) {
      return route.fulfill({ json: envelope(null, 404, '版本不存在(fixture 模拟)') });
    }
    for (const row of versionRows) {
      if (row.agentId === agentId) {
        row.status = row.version === version ? 'active' : row.status === 'active' ? 'snapshot' : row.status;
      }
    }
    return route.fulfill({ json: envelope(target) });
  });
  await page.route('**/api/chat/agent/versions*', (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown> & { agentId: number; activate?: boolean; remark?: string };
      if (body.agentId === AGENT_FORBIDDEN_ID) {
        return route.fulfill({ json: envelope(null, 403, '无操作权限(fixture 模拟)') });
      }
      const nextVersion =
        Math.max(...versionRows.filter((row) => row.agentId === body.agentId).map((row) => row.version ?? 0), 0) + 1;
      if (body.activate) {
        for (const row of versionRows) {
          if (row.agentId === body.agentId && row.status === 'active') {
            row.status = 'snapshot';
          }
        }
      }
      const created = {
        id: 900 + nextVersion,
        agentId: body.agentId,
        version: nextVersion,
        status: body.activate ? 'active' : 'snapshot',
        remark: body.remark,
        contentHash: `hash-${body.agentId}-v${nextVersion}`,
        createdBy: 'jack',
        createdAt: '2026-12-27T12:00:00',
        created: false,
      };
      versionRows.push(created);
      return route.fulfill({ json: envelope(created) });
    }
    const agentId = Number(new URL(request.url()).searchParams.get('agentId'));
    if (agentId === AGENT_FORBIDDEN_ID) {
      return route.fulfill({ json: envelope(null, 403, '无操作权限(fixture 模拟)') });
    }
    return route.fulfill({
      json: envelope(versionRows.filter((row) => row.agentId === agentId)),
    });
  });
}

/** 进入助理 1 的 qa 页签(已有整包配置的 fixture 行)。 */
async function openQaTab(page: Page) {
  await page.goto('/agent/1');
  await expect(page.getByTestId('agent-basic-form')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('tab', { name: /问答配置/ }).click();
  await expect(page.getByTestId('agent-qa-tab')).toBeVisible({ timeout: 15_000 });
}

test('用例 1(p3-1):/agent 渲染 4 行、徽标计数;搜索本地过滤;非 admin 行禁用', async ({ page }) => {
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

test('用例 3(p3-1):新建 → 模板合并(prompt 置空)→ 跳 /agent/{id}', async ({ page }) => {
  await installAgentRoutes(page);
  const createBodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && !request.url().includes('/versions')) {
      if (new URL(request.url()).pathname === '/api/chat/agent') {
        createBodies.push(request.postDataJSON());
      }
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
  // 键集=模板 UPPER_CASE 键(getModelAppList fixture),prompt 全空串(红线:仅校验空串)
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
});

test('用例 4(p3-1):详情回填;保存体仅非版本化字段(不含 promptProfile/chatAppConfig);基线重置', async ({ page }) => {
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

test('用例 6(p3-1):删除两步确认文案含级联范围;成功刷新;403 档真实报错列表不变', async ({ page }) => {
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

test('用例 7(p3-1):深链 /agent/2 直达详情回填;qa 页签可切换;/agent 回列表', async ({ page }) => {
  await installAgentRoutes(page);
  await page.goto('/agent/2');
  const form = page.getByTestId('agent-basic-form');
  await expect(form.getByLabel('助理名称')).toHaveValue('客服助手', { timeout: 15_000 });
  await expect(page.getByRole('tab', { name: /问答配置/ })).toBeEnabled();
  await page.getByRole('button', { name: '返回' }).click();
  await expect(page.getByText('共 4 个助理')).toBeVisible({ timeout: 15_000 });
});

// ---- p3-2 CI 用例 4/5/6/7/8/10(§6)----

test('用例 4(p3-2):qa 页签渲染——阶段序号 01-04+场景开关状态;仅看已启用过滤;搜索定位', async ({ page }) => {
  await installAgentRoutes(page);
  await openQaTab(page);
  // 四阶段序号(01-04);限定流水线列(编辑器头部也有同名序号,strict 模式会撞)
  for (const n of ['01', '02', '03', '04']) {
    await expect(page.locator('.s2-qa-stage').getByText(n, { exact: true })).toBeVisible();
  }
  // S2SQL_PARSER 默认选中且开启(fixture enable:true);编辑器显示「已自定义」标记(不校验值)
  await expect(page.getByTestId('agent-qa-scene-S2SQL_PARSER')).toBeVisible();
  await expect(page.getByText('已自定义')).toBeVisible();
  // 仅看已启用:禁用场景(S2SQL_CORRECTOR)隐藏,开启场景保留
  await page.getByLabel('仅看已启用').check();
  await expect(page.getByTestId('agent-qa-scene-S2SQL_CORRECTOR')).toHaveCount(0);
  await expect(page.getByTestId('agent-qa-scene-DATA_INTERPRETER')).toBeVisible();
  await page.getByLabel('仅看已启用').uncheck();
  // 搜索定位场景
  await page.getByLabel('搜索场景名称').fill('修正');
  await expect(page.getByTestId('agent-qa-scene-S2SQL_CORRECTOR')).toBeVisible();
  await expect(page.getByTestId('agent-qa-scene-S2SQL_PARSER')).toHaveCount(0);
  // 版本条:无改动时保存按钮禁用,生效版本 v1
  await expect(page.getByTestId('agent-qa-versionbar')).toContainText('当前生效 v1');
  await expect(page.getByTestId('agent-qa-save-activate')).toBeDisabled();
});

test('用例 5(p3-2):改场景 prompt → 保存并生效 → 整包契约+成功文案+生效版本前进', async ({ page }) => {
  await installAgentRoutes(page);
  const versionBodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/chat/agent/versions') {
      versionBodies.push(request.postDataJSON());
    }
  });
  await openQaTab(page);
  // 默认选中 S2SQL_PARSER,在提示词编辑器输入(占位文本;断言只看结构不比对内容)
  const editor = page.getByTestId('agent-qa-editor');
  await editor.getByLabel('语义SQL解析 自定义提示词').fill('e2e 占位提示词');
  const activate = page.getByTestId('agent-qa-save-activate');
  await expect(activate).toHaveText(/保存并生效\(1\)/);
  await activate.click();
  await expect(page.getByText('已保存并生效')).toBeVisible({ timeout: 15_000 });
  // fixture 已有 v1-v3,整包保存创建并激活 v4
  await expect(page.getByTestId('agent-qa-versionbar')).toContainText('当前生效 v4');
  expect(versionBodies).toHaveLength(1);
  const body = versionBodies[0]!;
  expect(body).toMatchObject({ agentId: 1, activate: true });
  // wire 序列化后 undefined 键被丢弃:toolConfig(fixture 助理 1 无值)与 remark(未填)不入体
  expect(Object.keys(body).sort()).toEqual(['activate', 'agentId', 'chatAppConfig', 'promptProfile'].sort());
  // 场景对象 9 键白名单;prompt 仅校验非空字符串(红线:不比对内容)
  const app = (body.chatAppConfig as Record<string, Record<string, unknown>>).S2SQL_PARSER!;
  expect(Object.keys(app).sort()).toEqual(
    ['name', 'description', 'prompt', 'enable', 'chatModelId', 'intercept', 'resultCorrectionEnabled', 'temperature', 'selfConsistencyNumber'].sort(),
  );
  expect(typeof app.prompt).toBe('string');
  expect(app.prompt as string).not.toBe('');
  // 保存后基线重置:按钮回到禁用
  await expect(activate).toBeDisabled();
});

test('用例 6(p3-2):存候选——填 remark→activate:false→「线上仍为当前生效」;抽屉出现候选快照', async ({ page }) => {
  await installAgentRoutes(page);
  const versionBodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/chat/agent/versions') {
      versionBodies.push(request.postDataJSON());
    }
  });
  await openQaTab(page);
  await page.getByTestId('agent-qa-scene-DATA_INTERPRETER').click();
  await page.getByLabel('结果数据解读 启用开关').click();
  await page.getByLabel('版本备注(可选,≤200 字)').fill('调参实验');
  await page.getByTestId('agent-qa-save-candidate').click();
  await expect(page.getByText('已存为候选版本(线上仍为当前生效版本)')).toBeVisible({ timeout: 15_000 });
  // 生效版本不推进;抽屉新行 v4(fixture 已有 v1-v3)= 候选快照 + 备注,按备注唯一定位
  await expect(page.getByTestId('agent-qa-versionbar')).toContainText('当前生效 v1');
  await page.getByTestId('agent-qa-version-manage').click();
  const drawer = page.getByTestId('agent-version-drawer');
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  const rowNew = drawer.locator('.s2-qa-version-row').filter({ hasText: '调参实验' });
  await expect(rowNew).toContainText('候选快照');
  await expect(rowNew).toContainText('v4');
  expect(versionBodies).toHaveLength(1);
  expect(versionBodies[0]).toMatchObject({ agentId: 1, activate: false, remark: '调参实验' });
});

test('用例 7(p3-2):版本抽屉——Tag/diff 双栏/载入编辑回填/设为生效徽标更新', async ({ page }) => {
  await installAgentRoutes(page);
  await openQaTab(page);
  await page.getByTestId('agent-qa-version-manage').click();
  const drawer = page.getByTestId('agent-version-drawer');
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  await expect(drawer).toContainText('共 3 个版本');
  await expect(drawer).toContainText('生效中');
  await expect(drawer).toContainText('候选快照');
  // 与生效版对比(v2):结构化 diff 渲染(prompt 双栏 pre)
  await drawer.locator('.s2-qa-version-row').filter({ hasText: 'v2' }).getByRole('button', { name: '与生效版对比' }).click();
  const diff = page.getByTestId('agent-version-diff');
  await expect(diff).toBeVisible({ timeout: 15_000 });
  await expect(diff).toContainText('S2SQL_PARSER');
  await expect(diff).toContainText('提示词语言套件');
  await expect(diff.locator('pre')).toHaveCount(2);
  // 载入编辑(v1):回填+载入标记
  await drawer.locator('.s2-qa-version-row').filter({ hasText: 'v1' }).getByRole('button', { name: '载入编辑' }).click();
  await expect(page.getByTestId('agent-version-drawer')).toHaveCount(0);
  await expect(page.getByText('已载入 v1 的配置快照')).toBeVisible({ timeout: 15_000 });
  // 设为生效(v2):Modal 确认 → 徽标前进 v2
  await page.getByTestId('agent-qa-version-manage').click();
  await expect(page.getByTestId('agent-version-drawer')).toBeVisible({ timeout: 15_000 });
  await page.locator('.s2-qa-version-row').filter({ hasText: 'v2' }).getByRole('button', { name: '设为生效' }).click();
  await page.getByTestId('agent-activate-modal').getByRole('button', { name: '确认生效' }).click();
  await expect(page.getByText('v2 已设为生效')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('agent-qa-versionbar')).toContainText('当前生效 v2');
});

test('用例 8(p3-2):并发冲突——他人推进生效版本→确认弹窗;取消不发版本请求', async ({ page }) => {
  await installAgentRoutes(page);
  const versionBodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/chat/agent/versions') {
      versionBodies.push(request.postDataJSON());
    }
  });
  await openQaTab(page);
  await page.getByTestId('agent-qa-scene-DATA_INTERPRETER').click();
  await page.getByLabel('结果数据解读 启用开关').click();
  // 模拟他人保存:版本列表(含保存前的冲突检查)此后只返回 active v9。
  // ?* 只命中带查询串的 GET;裸 POST /versions 不带 ? 由上一优先级路由承接
  await page.route('**/api/chat/agent/versions?*', (route) => {
    if (route.request().method() !== 'GET') {
      return route.fallback();
    }
    return route.fulfill({
      json: envelope([{ id: 999, agentId: 1, version: 9, status: 'active', remark: '他人保存' }]),
    });
  });
  await page.getByTestId('agent-qa-save-activate').click();
  const modal = page.getByTestId('agent-qa-conflict-modal');
  await expect(modal).toBeVisible({ timeout: 15_000 });
  await expect(modal).toContainText('v9');
  // 头部 ✕ 的 aria-label 也是「取消」,按 footer 次级按钮样式唯一定位
  await modal.locator('button.s2-btn-secondary').click();
  await expect(page.getByTestId('agent-qa-conflict-modal')).toHaveCount(0);
  expect(versionBodies).toHaveLength(0);
});

test('用例 9(p3-2):非 admin 只读降级——无版本条、qa 只读、编辑器禁用', async ({ page }) => {
  await installAgentRoutes(page);
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({ json: envelope(nonAdminUserFixture) }),
  );
  await page.goto('/agent/1');
  await expect(page.getByTestId('agent-basic-form')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('agent-qa-versionbar')).toHaveCount(0);
  await page.getByRole('tab', { name: /问答配置/ }).click();
  await expect(page.getByTestId('agent-qa-tab')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('问答配置与版本管理仅系统管理员可操作,当前为只读视图')).toBeVisible();
  await expect(page.getByTestId('agent-qa-scene-S2SQL_PARSER').locator('.s2-toggle')).toBeDisabled();
});

test('用例 10(p3-2):批量设置模型——应用到已启用场景→整包保存体含更新值', async ({ page }) => {
  await installAgentRoutes(page);
  const versionBodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/chat/agent/versions') {
      versionBodies.push(request.postDataJSON());
    }
  });
  await openQaTab(page);
  await page.getByLabel('选择应用模型').selectOption('2');
  await page.getByRole('button', { name: '应用到已启用场景' }).click();
  await page.getByTestId('agent-qa-save-activate').click();
  await expect(page.getByText('已保存并生效')).toBeVisible({ timeout: 15_000 });
  expect(versionBodies).toHaveLength(1);
  const chatAppConfig = versionBodies[0]!.chatAppConfig as Record<string, { enable?: boolean; chatModelId?: number | null }>;
  // 已启用场景 chatModelId=2;禁用场景保持空(继承)
  for (const [appKey, app] of Object.entries(chatAppConfig)) {
    if (appKey === 'S2SQL_PARSER' || appKey === 'DATA_INTERPRETER' || appKey === 'SMALL_TALK' || appKey === 'QUERY_PLANNER' || appKey === 'REWRITE_MULTI_TURN') {
      expect(app.chatModelId).toBe(2);
    } else {
      expect(app.chatModelId).toBeNull();
    }
  }
});

test('用例 12(p3-2):卡片视图——切换渲染卡片、点击进详情;对话测试按钮零渲染', async ({ page }) => {
  await installAgentRoutes(page);
  await page.goto('/agent');
  await page.getByTestId('agent-view-cards').click();
  const cards = page.getByTestId('agent-cards');
  await expect(cards).toBeVisible({ timeout: 15_000 });
  await expect(cards.locator('.s2-agent-card')).toHaveCount(4);
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByText('对话测试')).toHaveCount(0);
  await page.getByTestId('agent-card-1').click();
  await expect(page.getByTestId('agent-basic-form')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel('助理名称')).toHaveValue('数据分析师');
});
