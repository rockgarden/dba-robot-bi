// P6-3 全链路调试瀑布 GWT 用例(~6 例):门控/debugTrace 拉取+树/artifact 六类/Ⓩ占比条/搜索+隐藏跳过/Ⓨ无遮罩。
// 自包含路由安装(P6-2 p6-chat-render 同款);fixture 全占位串零真实业务名(红线 2);只读零写端点(红线 3)。
import { expect, type Page, test } from '@playwright/test';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

const AGENT = {
  id: 1,
  name: '占位助理甲',
  description: '占位描述甲',
  examples: [],
  status: 1,
  enableSearch: 0,
  enableFeedback: 0,
  toolConfig: '',
  chatAppConfig: {},
  modelConfig: null,
  multiTurnConfig: null,
  dataSetIds: [],
};

const CHAT_CONTEXT = {
  id: 1,
  queryId: 9001,
  aggType: '',
  modelId: 1,
  modelName: '占位模型甲',
  dateInfo: { dateMode: 'BETWEEN', period: 'DAY', startDate: '2026-12-01', endDate: '2026-12-10', unit: 1 },
  dimensions: [],
  metrics: [],
  elementMatches: [],
  nativeQuery: false,
  queryMode: 'METRIC',
  queryType: '',
  dimensionFilters: [],
  sqlInfo: {},
  textInfo: '',
};

const CONVERSATION = {
  chatId: 11,
  chatName: '占位会话一',
  creator: '占位管理员',
  lastQuestion: '占位最后问题一',
  lastTime: '2026-12-28 10:00:00',
  createTime: '2026-12-28 09:00:00',
};

const METRIC_EXECUTE = {
  queryId: 9001,
  queryState: 'SUCCESS',
  queryMode: 'METRIC',
  queryText: '占位问题',
  queryColumns: [
    { name: '占位指标', nameEn: 'd_value', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER', authorized: true, dataFormatType: '', dataFormat: { decimalPlaces: 2, needMultiply100: false } },
  ],
  queryResults: [{ d_value: 42 }],
  chatContext: CHAT_CONTEXT,
  interpretStatus: 'COMPLETED',
  interpretWarning: '',
  textResult: '',
  textSummary: '',
};

// 调试 trace fixture:两阶段树,第二阶段 FAILED 节点带四类 artifact+SKIPPED 兄弟节点。
// 节点名 MultiTurnRewrite 命中静态映射,运行时名由 getModelAppList fixture 提供。
const TRACE = {
  queryId: 9001,
  agentId: 1,
  queryText: '占位问题',
  totalCostMs: 150,
  status: 'SUCCESS',
  phases: [
    {
      id: 'p1', stage: 'PARSE', name: '问题理解', kind: 'PHASE', status: 'SUCCESS', startTime: 0, costMs: 80,
      children: [
        {
          id: 'p1-1', stage: 'PARSE', name: 'MultiTurnRewrite', kind: 'LLM', status: 'SUCCESS', startTime: 0, costMs: 50,
          artifacts: [{ title: '占位IO', type: 'llm_io', data: { request: '占位Prompt输入', response: '占位模型输出', promptMeta: 'id=REWRITE_MULTI_TURN' } }],
        },
      ],
    },
    {
      id: 'p2', stage: 'DATA_INTERPRET', name: '结果解读', kind: 'PHASE', status: 'FAILED', startTime: 80, costMs: 70,
      children: [
        {
          id: 'p2-1', stage: 'DATA_INTERPRET', name: 'SqlExecutor', kind: 'SQL', status: 'FAILED', startTime: 90, costMs: 40,
          error: '占位执行错误',
          artifacts: [
            { title: '占位SQL', type: 'sql', data: 'SELECT 1 -- fixture' },
            { title: '占位SQL差异', type: 'sql_diff', data: { before: 'SELECT 1 -- fixture', after: 'SELECT 2 -- fixture' } },
            { title: '占位KV', type: 'kv', data: { 占位键: '占位值' } },
            { title: '占位文本', type: 'text', data: '占位文本内容' },
          ],
        },
        { id: 'p2-2', stage: 'DATA_INTERPRET', name: '占位跳过节点', kind: 'SPI', status: 'SKIPPED', startTime: 130, costMs: 0 },
      ],
    },
  ],
};

async function installDebugRoutes(page: Page, agentOverrides: Record<string, unknown> = {}) {
  const debugTraceUrls: string[] = [];
  await page.route('**/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({ json: envelope({ id: 1, name: '占位管理员', superAdmin: true }) }),
  );
  await page.route('**/chat/agent/getAgentList', (route) =>
    route.fulfill({ json: envelope([{ ...AGENT, ...agentOverrides }]) }),
  );
  await page.route('**/chat/manage/getAll*', (route) => route.fulfill({ json: envelope([CONVERSATION]) }));
  await page.route('**/chat/manage/save*', (route) => route.fulfill({ json: envelope(true) }));
  await page.route('**/chat/manage/pageQueryInfo*', (route) =>
    route.fulfill({ json: envelope({ hasNextPage: false, list: [] }) }),
  );
  await page.route('**/chat/query/search', (route) => route.fulfill({ json: envelope([]) }));
  await page.route('**/chat/query/parse', (route) =>
    route.fulfill({
      json: envelope({
        chatId: 11,
        queryId: 9001,
        queryText: '占位问题',
        state: 'COMPLETED',
        selectedParses: [
          {
            id: 1,
            queryId: 9001,
            queryMode: 'METRIC',
            queryText: '占位问题',
            properties: { type: 'placeholder' },
            dimensions: [],
            metrics: [],
            dimensionFilters: [],
          },
        ],
        candidateParses: [],
        similarSolvedQuery: [],
      }),
    }),
  );
  await page.route('**/chat/query/execute', (route) => route.fulfill({ json: envelope(METRIC_EXECUTE) }));
  await page.route('**/chat/model/getModelAppList', (route) =>
    route.fulfill({ json: envelope({ REWRITE_MULTI_TURN: { name: '占位多轮改写', enable: true } }) }),
  );
  await page.route('**/chat/query/9001/debugTrace', (route) => {
    debugTraceUrls.push(route.request().url());
    return route.fulfill({ json: envelope(TRACE) });
  });
  return { debugTraceUrls };
}

async function ask(page: Page, question: string) {
  await page.goto('/chat?agentId=1');
  await page.getByTestId('chat-input').fill(question);
  await page.getByTestId('chat-send').click();
}

test.describe('P6-3 全链路调试瀑布', () => {
  test('门控:debugMode=false 不渲染入口,默认渲染且带解析/执行耗时', async ({ page }) => {
    await installDebugRoutes(page, { toolConfig: '{"debugMode":false}' });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-execute-item').last()).toBeVisible();
    await expect(page.getByTestId('chat-debug')).toHaveCount(0);

    // 默认 agent(toolConfig 空→debugMode undefined→true)与 queryId 在场时渲染
    await installDebugRoutes(page);
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-debug')).toBeVisible();
    await expect(page.getByTestId('chat-debug').getByRole('button', { name: '全链路调试' })).toBeVisible();
  });

  test('debugTrace 拉取+树渲染:点开面板,静态映射节点显示运行时名与 raw 名', async ({ page }) => {
    const { debugTraceUrls } = await installDebugRoutes(page);
    await ask(page, '占位问题');
    await page.getByTestId('chat-debug').getByRole('button', { name: '全链路调试' }).click();
    await expect(page.getByTestId('chat-debug-panel')).toBeVisible();
    await expect.poll(() => debugTraceUrls.some((u) => u.includes('/chat/query/9001/debugTrace'))).toBe(true);
    // 树:PHASE 行(问题理解)+LLM 子节点(displayName=运行时名,raw=类名)
    await expect(page.getByTestId('chat-debug-panel')).toContainText('问题理解');
    await expect(page.getByTestId('chat-debug-panel')).toContainText('占位多轮改写');
    await expect(page.getByTestId('chat-debug-panel')).toContainText('MultiTurnRewrite');
    await expect(page.getByTestId('chat-debug-status')).toContainText('SUCCESS');
  });

  test('artifact 六类:FAILED 节点展开呈现 sql/sql_diff/llm_io/kv/text', async ({ page }) => {
    await installDebugRoutes(page);
    await ask(page, '占位问题');
    await page.getByTestId('chat-debug').getByRole('button', { name: '全链路调试' }).click();
    // legacy 展开语义:depth<1 或 FAILED 默认展开;p1-1(depth=1,SUCCESS)需点击行展开
    await page.locator('.cu-dbg-node-row', { hasText: '占位多轮改写' }).first().click();
    await expect(page.getByTestId('cu-dbg-artifact-llm-io')).toBeVisible();
    // p2 phase FAILED→默认展开,SQL 子节点有 error+四类 artifact
    await expect(page.getByTestId('chat-debug-panel')).toContainText('占位执行错误');
    await expect(page.getByTestId('cu-dbg-artifact-sql')).toContainText('SELECT 1 -- fixture');
    await expect(page.getByTestId('cu-dbg-artifact-sql-diff')).toContainText('修正前');
    await expect(page.getByTestId('cu-dbg-artifact-kv')).toContainText('占位键');
    await expect(page.getByTestId('cu-dbg-artifact-text')).toContainText('占位文本内容');
  });

  test('Ⓩ 阶段占比条+legend:两段占比,点击 legend 跳转选中对应 phase', async ({ page }) => {
    await installDebugRoutes(page);
    await ask(page, '占位问题');
    await page.getByTestId('chat-debug').getByRole('button', { name: '全链路调试' }).click();
    await expect(page.getByTestId('chat-debug-phase-bar').locator('.cu-dbg-phase-seg')).toHaveCount(2);
    const legend = page.getByTestId('chat-debug-phase-bar').locator('.cu-dbg-phase-legend-item');
    await expect(legend).toHaveCount(2);
    await expect(legend.first()).toContainText('问题理解');
    await expect(legend.nth(1)).toContainText('70ms');
    // 点击 legend 第二项→p2 树行进入选中态
    await legend.nth(1).click();
    await expect(page.locator('.cu-dbg-node-selected')).toContainText('结果解读');
  });

  test('节点搜索+隐藏跳过:SKIPPED 默认隐藏,开关切换显隐,搜索过滤树', async ({ page }) => {
    await installDebugRoutes(page);
    await ask(page, '占位问题');
    await page.getByTestId('chat-debug').getByRole('button', { name: '全链路调试' }).click();
    const panel = page.getByTestId('chat-debug-panel');
    await expect(panel).not.toContainText('占位跳过节点');
    // 开关关闭隐藏→SKIPPED 行可见
    await panel.getByRole('switch').click();
    await expect(panel).toContainText('占位跳过节点');
    // 搜索命中 SQL 执行节点;搜索后不匹配行收敛(SKIPPED 行即使未隐藏也被文本过滤)
    await page.getByTestId('chat-debug-search').fill('SqlExecutor');
    await expect(panel).toContainText('占位SQL');
    await expect(panel).not.toContainText('占位跳过节点');
  });

  test('Ⓨ 无第二层遮罩:面板固定层呈现,返回对话关闭后回归消息流', async ({ page }) => {
    await installDebugRoutes(page);
    await ask(page, '占位问题');
    await page.getByTestId('chat-debug').getByRole('button', { name: '全链路调试' }).click();
    await expect(page.getByTestId('chat-debug-panel')).toBeVisible();
    // 无遮罩:自研面板无 backdrop;页面无专属遮罩类(legacy Drawer 的第二层遮罩已取消)
    await expect(page.locator('.cu-dbg-mask')).toHaveCount(0);
    await expect(page.getByTestId('chat-metric-card')).toBeVisible();
    await page.getByRole('button', { name: '← 返回对话' }).click();
    await expect(page.getByTestId('chat-debug-panel')).toHaveCount(0);
    await expect(page.getByTestId('chat-metric-card')).toBeVisible();
  });
});
