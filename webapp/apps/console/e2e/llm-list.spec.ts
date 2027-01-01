// 大模型连接台 GWT 用例 1/2/5/7(切片 p2-3 §6;单测覆盖同一状态机,此处验真实浏览器渲染链路)。
// API 用 page.route 拦截,fixture 与 vitest 共用;红线断言(apiKey/secretKey 不进 DOM、
// 保存请求体回传占位/恢复值)在真实浏览器链路复验。
import { expect, type Page, test } from '@playwright/test';
import {
  DEBUG_FAIL_MARKER,
  llmDebugFixture,
  llmFixtures,
  llmParametersFixture,
  llmUsagesFixture,
  SECRET_KEY_PLACEHOLDER,
  TEST_CONN_FAIL_NAME,
} from '../src/mocks/llm-fixtures';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

/**
 * 与 src/mocks/handlers.ts 同语义的 route 版(有状态副本 rows)。
 * 注册顺序:page.route 后注册的先匹配(LIFO)——通配 DELETE 最先注册(最低优先级),
 * GET /json 等具体路径最后注册;非 DELETE 请求在通配里 fallback 给后面的具体 handler。
 */
async function installLlmRoutes(page: Page) {
  const rows = llmFixtures.map((row) => ({ ...row }));
  await page.route('**/api/chat/model/*', (route) => {
    if (route.request().method() !== 'DELETE') {
      return route.fallback();
    }
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) {
      rows.splice(index, 1);
    }
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  await page.route('**/api/chat/model/debugConnection', (route) => {
    const body = route.request().postDataJSON() as { prompt?: string };
    return route.fulfill({ json: envelope(llmDebugFixture(body.prompt)) });
  });
  await page.route('**/api/chat/model/testConnection*', (route) => {
    const body = route.request().postDataJSON() as { modelName?: string };
    if (body.modelName === TEST_CONN_FAIL_NAME) {
      return route.fulfill({ json: envelope(null, 500, '连接失败(fixture 模拟)') });
    }
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/api/chat/model/getModelParameters', (route) =>
    route.fulfill({ json: envelope(llmParametersFixture) }),
  );
  await page.route('**/api/chat/model/usages', (route) =>
    route.fulfill({ json: envelope(llmUsagesFixture) }),
  );
  await page.route('**/api/chat/model', (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    return route.fulfill({ json: envelope({ ...llmFixtures[0], name: 'new-model', id: 9 }) });
  });
  // 批量保存:回显请求体供断言;沿用通配 rows 副本(CLOSURE 共享需在 PUT handler 内改 rows)
  await page.route('**/api/chat/model/json', (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const body = request.postDataJSON() as { models?: { id?: number }[] };
      return route.fulfill({ json: envelope(body.models ?? []) });
    }
    return route.fulfill({ json: envelope(rows) });
  });
}

test('用例 1(e2e):/llm 渲染 3 行、徽标计数;apiKey 占位形态、secretKey 不进 DOM', async ({ page }) => {
  await installLlmRoutes(page);
  await page.goto('/llm');
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('table').getByText('demo-openai')).toBeVisible();
  await expect(page.getByText('demo-ollama')).toBeVisible();
  await expect(page.getByText('demo-dify')).toBeVisible();
  await expect(page.getByText('共 3 个连接')).toBeVisible();
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  expect(html).not.toContain(SECRET_KEY_PLACEHOLDER);
});

test('用例 2(e2e):行点击进编辑台;密钥盲输入(DOM 红线)', async ({ page }) => {
  await installLlmRoutes(page);
  await page.goto('/llm');
  await page.getByRole('table').getByText('demo-openai').click();
  const editor = page.getByTestId('llm-editor');
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await expect(editor.getByLabel('模型名称')).toHaveValue('demo-openai');
  // 红线:apiKey 盲输入 + 占位文案;"******" 与 secretKey 均不得出现在 DOM
  const apiKeyInput = editor.getByLabel('ApiKey');
  await expect(apiKeyInput).toHaveValue('');
  await expect(apiKeyInput).toHaveAttribute('placeholder', '留空保持原 API Key');
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  expect(html).not.toContain('******');
  expect(html).not.toContain(SECRET_KEY_PLACEHOLDER);
});

test('用例 5(e2e):测试连接成功提示;调试抽屉 AUTH_ERROR 展示分类与建议', async ({ page }) => {
  await installLlmRoutes(page);
  const testUrls: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/chat/model/testConnection')) {
      testUrls.push(request.url());
    }
  });
  await page.goto('/llm');
  await page.getByRole('table').getByText('demo-openai').click();
  const editor = page.getByTestId('llm-editor');
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await editor.getByRole('button', { name: '测试连接' }).click();
  await expect(page.getByText('连接测试通过')).toBeVisible();
  expect(new URL(testUrls[0] ?? '').searchParams.get('modelId')).toBe('1');

  // 调试:prompt 含约定标记 → AUTH_ERROR(鉴权失败)+ suggestion
  await editor.getByRole('button', { name: '调试' }).click();
  const drawer = page.getByTestId('llm-debug-drawer');
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  await drawer.getByLabel('测试 Prompt（可选）').fill(DEBUG_FAIL_MARKER);
  await drawer.getByRole('button', { name: '开始调试' }).click();
  await expect(page.getByTestId('llm-debug-result')).toContainText('鉴权失败');
  await expect(page.getByTestId('llm-debug-result')).toContainText('检查 API Key 是否有效');
});

test('用例 7(e2e):批量编辑 JSON——CM6 渲染、保存请求体 secretKey 恢复且 apiKey 保持占位', async ({ page }) => {
  await installLlmRoutes(page);
  const putBodies: { models?: { config?: { apiKey?: string; secretKey?: string } }[]; deleteIds?: number[] }[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/api/chat/model/json')) {
      putBodies.push(request.postDataJSON());
    }
  });
  await page.goto('/llm');
  await page.getByRole('button', { name: '批量编辑 JSON' }).click();
  const modal = page.getByTestId('llm-json-modal');
  await expect(modal).toBeVisible({ timeout: 15_000 });
  // CM6 内容渲染 3 条;DOM 无 secretKey 明文
  await expect(modal.locator('.cm-content')).toContainText('demo-openai');
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  expect(html).not.toContain(SECRET_KEY_PLACEHOLDER);
  // 直接保存:请求体 models 3 条,apiKey 保持 "******",secretKey 已从内存恢复
  await modal.getByRole('button', { name: '保存' }).click();
  await expect
    .poll(() => putBodies.length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  const body = putBodies[0]!;
  expect(body.models).toHaveLength(3);
  expect(body.models![0]?.config?.apiKey).toBe('******');
  expect(body.models![0]?.config?.secretKey).toBe(SECRET_KEY_PLACEHOLDER);
  expect(body.deleteIds).toEqual([]);
});
