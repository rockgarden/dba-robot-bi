// P6-4 Copilot 浮窗+移动端收口 GWT 用例(~6 例):悬浮球挂壳/开窗/ESC/mask/新页面打开/mobile 抽屉+openapi 前缀。
// fixture 全占位串零真实业务名(红线 2);零写端点(红线 3)。
import { expect, type Page, test } from '@playwright/test';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

const makeAgent = (id: number, name: string) => ({
  id,
  name,
  description: `占位描述${id}`,
  examples: [],
  status: 1,
  enableSearch: 0,
  enableFeedback: 0,
  toolConfig: '',
  chatAppConfig: {},
  modelConfig: null,
  multiTurnConfig: null,
  dataSetIds: [],
});

const CONVERSATION = {
  chatId: 11,
  chatName: '占位会话一',
  creator: '占位管理员',
  lastQuestion: '占位最后问题一',
  lastTime: '2026-12-28 10:00:00',
  createTime: '2026-12-28 09:00:00',
};

async function installShellRoutes(page: Page, agents: unknown[] = [makeAgent(1, '占位助理甲')]) {
  const apiUrls: string[] = [];
  const track = (route: { request: () => { url: () => string } }) => {
    apiUrls.push(route.request().url());
    return route.fulfill({ json: envelope([]) });
  };
  await page.route('**/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({ json: envelope({ id: 1, name: '占位管理员', superAdmin: true }) }),
  );
  await page.route('**/chat/agent/getAgentList', (route) =>
    route.fulfill({ json: envelope(agents) }),
  );
  await page.route('**/chat/manage/getAll*', (route) => route.fulfill({ json: envelope([CONVERSATION]) }));
  await page.route('**/chat/manage/save*', (route) => route.fulfill({ json: envelope(true) }));
  await page.route('**/chat/manage/pageQueryInfo*', (route) =>
    route.fulfill({ json: envelope({ hasNextPage: false, list: [] }) }),
  );
  await page.route('**/chat/query/search', track);
  await page.route('**/chat/query/parse', (route) =>
    route.fulfill({
      json: envelope({
        chatId: 11, queryId: 9001, queryText: '占位问题', state: 'COMPLETED',
        selectedParses: [], candidateParses: [], similarSolvedQuery: [],
      }),
    }),
  );
  await page.route('**/chat/query/execute', (route) =>
    route.fulfill({ json: envelope({ queryId: 9001, queryState: 'SUCCESS', queryMode: 'NATURAL', queryColumns: [], queryResults: [], textResult: '占位文本' }) }),
  );
  return { apiUrls };
}

test.describe('P6-4 Copilot 浮窗', () => {
  test('悬浮球挂壳:任意壳内页在场,点击开窗渲染 Chat,ESC 关闭', async ({ page }) => {
    await installShellRoutes(page);
    await page.goto('/model');
    const fab = page.getByTestId('copilot-fab');
    await expect(fab).toBeVisible();
    await fab.click();
    await expect(page.getByTestId('copilot-popover')).toBeVisible();
    await expect(page.getByTestId('chat-root')).toBeVisible();
    await expect(page.getByTestId('chat-input')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('copilot-popover')).toHaveCount(0);
    await expect(fab).toBeVisible();
  });

  test('mask 点击与关闭按钮均可收窗;悬浮球仍在', async ({ page }) => {
    await installShellRoutes(page);
    await page.goto('/model');
    await page.getByTestId('copilot-fab').click();
    await expect(page.getByTestId('copilot-popover')).toBeVisible();
    await page.getByTestId('copilot-close').click();
    await expect(page.getByTestId('copilot-popover')).toHaveCount(0);
    await page.getByTestId('copilot-fab').click();
    await page.locator('.cu-copilot-mask').click({ position: { x: 40, y: 40 } });
    await expect(page.getByTestId('copilot-popover')).toHaveCount(0);
  });

  test('「在新页面打开」跳转 /chat(带当前助理 agentId)', async ({ page }) => {
    await installShellRoutes(page);
    await page.goto('/model');
    await page.getByTestId('copilot-fab').click();
    await expect(page.getByTestId('chat-root')).toBeVisible();
    await page.getByTestId('copilot-open-page').click();
    await expect(page).toHaveURL(/\/chat(\?agentId=\d+)?$/);
    await expect(page.getByTestId('chat-root')).toBeVisible();
  });

  test('壳外独立页(/chat/external)无悬浮球、无壳顶栏', async ({ page }) => {
    await installShellRoutes(page);
    await page.goto('/chat/external?agentId=1');
    await expect(page.getByTestId('chat-root')).toBeVisible();
    await expect(page.getByTestId('copilot-fab')).toHaveCount(0);
    await expect(page.locator('header')).toHaveCount(0);
  });
});

test.describe('P6-4 移动端收口', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });

  test('/chat/mobile 走 /openapi 前缀拉助理与会话', async ({ page }) => {
    // /api 兜底返回「占位助理甲」;openapi 前缀专属 route 返回「占位OpenApi助理」——
    // 渲染 OpenApi 名即证明 mobile UA 请求走了 /openapi 前缀(LIFO 后挂先命中)
    await installShellRoutes(page);
    await page.route('**/openapi/chat/agent/getAgentList', (route) =>
      route.fulfill({ json: envelope([makeAgent(9, '占位OpenApi助理')]) }),
    );
    await page.route('**/openapi/chat/manage/getAll*', (route) => route.fulfill({ json: envelope([CONVERSATION]) }));
    await page.route('**/openapi/chat/query/search', (route) => route.fulfill({ json: envelope([]) }));
    await page.route('**/openapi/chat/manage/save*', (route) => route.fulfill({ json: envelope(true) }));
    await page.route('**/openapi/chat/manage/pageQueryInfo*', (route) =>
      route.fulfill({ json: envelope({ hasNextPage: false, list: [] }) }),
    );
    await page.goto('/chat/mobile?agentId=1');
    await expect(page.getByTestId('chat-root')).toBeVisible();
    await expect(page.getByTestId('chat-root')).toContainText('占位OpenApi助理');
  });

  test('多助理时移动端「智能助理」按钮在场,点击开底部抽屉并可选助理', async ({ page }) => {
    await installShellRoutes(page, [makeAgent(1, '占位助理甲'), makeAgent(2, '占位助理乙')]);
    await page.route('**/openapi/chat/agent/getAgentList', (route) =>
      route.fulfill({ json: envelope([makeAgent(1, '占位助理甲'), makeAgent(2, '占位助理乙')]) }),
    );
    await page.route('**/openapi/chat/manage/getAll*', (route) => route.fulfill({ json: envelope([CONVERSATION]) }));
    await page.route('**/openapi/chat/query/search', (route) => route.fulfill({ json: envelope([]) }));
    await page.route('**/openapi/chat/manage/save*', (route) => route.fulfill({ json: envelope(true) }));
    await page.route('**/openapi/chat/manage/pageQueryInfo*', (route) =>
      route.fulfill({ json: envelope({ hasNextPage: false, list: [] }) }),
    );
    await page.goto('/chat/mobile?agentId=1');
    await expect(page.getByTestId('chat-root')).toBeVisible();
    await page.getByTestId('chat-agents-toggle').click();
    await expect(page.getByTestId('chat-mobile-agents')).toBeVisible();
    await expect(page.getByTestId('chat-mobile-agent-item')).toHaveCount(2);
    await page.getByTestId('chat-mobile-agent-item').nth(1).click();
    // 选中后抽屉关闭,助理切换生效(欢迎卡文案为新助理名)
    await expect(page.getByTestId('chat-mobile-agents')).toHaveCount(0);
    await expect(page.getByTestId('chat-root')).toContainText('占位助理乙');
  });
});
