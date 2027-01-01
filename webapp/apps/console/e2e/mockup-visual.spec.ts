// VA-F27：12 核心视图 Light / Dark 双主题 × 桌面(1440×900) / 窄屏(390×844) Mockup 视觉与布局总验收。
// 全脱敏占位 fixture（零真实业务名、零写实盘接口）；四项硬断言：
// 1. Light / Dark 双主题下核心工作台容器可见；
// 2. 1440×900 与 390×844 零意外横向溢出（scrollWidth <= innerWidth + 1）；
// 3. 全视图零违禁原型演示文案；
// 4. 关键视觉对齐新增交互（MetricInspector、流水线分屏对照、记忆审核台、FloatingSaveBar、Copilot 与对话并排等）全部可触达。
import { expect, type Page, test } from '@playwright/test';

const FORBIDDEN_DEMO_TEXTS = [
  '任意账号密码均可登录',
  '原型演示不分页',
  '查询条件仅改写演示数据',
];

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e-visual' };
}

const DOMAIN_FIXTURE = {
  id: 1,
  name: '占位主题域甲',
  bizName: 'placeholder_domain_a',
  description: '占位主题域描述',
  icon: '📊',
  parentId: 0,
  status: 1,
  hasEditPermission: true,
  isOpen: 1,
  admins: ['占位管理员'],
  adminOrgs: [],
  viewers: ['占位访客'],
  viewOrgs: [],
  modelCount: 1,
  datasetCount: 1,
  metricCount: 2,
  dimensionCount: 2,
  termCount: 1,
};

const MODEL_FIXTURE = {
  id: 10,
  domainId: 1,
  name: '占位模型甲',
  bizName: 'placeholder_model_a',
  description: '占位模型描述',
  status: 1,
  databaseId: 1,
  createdBy: '占位管理员',
  updatedAt: '2026-12-28 10:00:00',
  hasEditPermission: true,
  isOpen: 1,
  admins: ['占位管理员'],
  adminOrgs: [],
  viewers: [],
  viewOrgs: [],
  modelDetail: { queryType: 'table_query', tableQuery: 'placeholder_tbl' },
};

const DATASET_FIXTURE = {
  id: 100,
  domainId: 1,
  name: '占位数据集甲',
  bizName: 'placeholder_ds_a',
  description: '占位数据集描述',
  status: 1,
  createdBy: '占位管理员',
  updatedAt: '2026-12-28 10:00:00',
  dataSetDetail: {
    dataSetModelConfigs: [{ id: 10, includesAll: false, metrics: [21], dimensions: [31] }],
  },
};

const METRIC_FIXTURE = {
  id: 21,
  domainId: 1,
  modelId: 10,
  modelName: '占位模型甲',
  modelBizName: 'placeholder_model_a',
  name: '占位核心指标',
  bizName: 'placeholder_metric_a',
  description: '占位指标口径说明',
  alias: '占位别名',
  classifications: ['核心口径'],
  sensitiveLevel: 1,
  status: 1,
  isPublish: 1,
  isCollect: false,
  hasAdminRes: true,
  createdBy: '占位管理员',
  updatedAt: '2026-12-28 10:00:00',
  metricDefineType: 'MEASURE',
  metricDefineByMeasureParams: {
    expr: 'SUM(placeholder_amount)',
    measures: [{ bizName: 'placeholder_amount', agg: 'SUM', constraint: '' }],
  },
  relateDimension: { drillDownDimensions: [{ dimensionId: 31 }] },
};

const DIM_FIXTURE = {
  id: 31,
  domainId: 1,
  modelId: 10,
  name: '占位维度甲',
  bizName: 'placeholder_dim_a',
  type: 'categorical',
  sensitiveLevel: 0,
  status: 1,
  description: '占位维度描述',
};

const AGENT_FIXTURE = {
  id: 1,
  name: '占位智能助理',
  description: '占位助理能力说明',
  examples: ['占位示例问一'],
  status: 1,
  enableSearch: 1,
  enableFeedback: 1,
  createdBy: '占位管理员',
  updatedAt: '2026-12-28 10:00:00',
  admins: ['占位管理员'],
  adminOrgs: [],
  viewers: ['占位访客'],
  viewOrgs: [],
  dataSetIds: [100],
  toolConfig: JSON.stringify({ tools: [{ id: 't1', type: 'DATASET', name: '占位工具', dataSetIds: [100] }] }),
  chatAppConfig: {
    REWRITE_MULTI_TURN: { enable: true, prompt: '多轮改写 {{question}}', chatModelId: 1 },
    QUERY_PLANNER: { enable: true, prompt: '规划提示 {{question}}', chatModelId: 1 },
    S2SQL_PARSER: { enable: true, prompt: '语义 SQL {{question}}', chatModelId: 1 },
    DATA_INTERPRETER: { enable: true, prompt: '结果解读 {{question}}', chatModelId: 1 },
  },
};

const TRACE_FIXTURE = {
  queryId: 9001,
  agentId: 1,
  queryText: '占位调试问题',
  totalCostMs: 180,
  status: 'SUCCESS',
  phases: [
    {
      id: 'p1',
      stage: 'PARSE',
      name: '问题理解',
      kind: 'PHASE',
      status: 'SUCCESS',
      startTime: 0,
      costMs: 100,
      children: [
        {
          id: 'p1-1',
          stage: 'PARSE',
          name: 'MultiTurnRewrite',
          kind: 'LLM',
          status: 'SUCCESS',
          startTime: 0,
          costMs: 60,
          artifacts: [
            { title: '占位SQL', type: 'sql', data: 'SELECT 1 -- placeholder' },
          ],
        },
      ],
    },
    {
      id: 'p2',
      stage: 'DATA_INTERPRET',
      name: '结果解读',
      kind: 'PHASE',
      status: 'SUCCESS',
      startTime: 100,
      costMs: 80,
      children: [],
    },
  ],
};

async function installVisualRoutes(page: Page) {
  await page.route('**/api/telemetry/events', (r) => r.fulfill({ json: envelope(null) }));
  await page.route('**/api/auth/user/getCurrentUser', (r) =>
    r.fulfill({ json: envelope({ id: 1, name: '占位管理员', superAdmin: true, isAdmin: 1 }) }),
  );
  await page.route('**/api/auth/user/getUserList', (r) =>
    r.fulfill({ json: envelope([{ id: 1, name: '占位管理员', displayName: '占位管理员' }]) }),
  );
  await page.route('**/api/auth/user/getOrganizationTree', (r) => r.fulfill({ json: envelope([]) }));

  // Agent & QA & Memory & Versions & Prompt Catalog
  await page.route('**/api/chat/agent/getAgentList', (r) =>
    r.fulfill({ json: envelope([AGENT_FIXTURE]) }),
  );
  await page.route('**/api/chat/agent/getToolTypes', (r) =>
    r.fulfill({ json: envelope({ DATASET: '数据集查询' }) }),
  );
  await page.route('**/api/chat/agent/versions*', (r) => r.fulfill({ json: envelope([]) }));
  await page.route('**/api/chat/prompt/catalog*', (r) =>
    r.fulfill({
      json: envelope({
        prompts: [
          {
            appKey: 'REWRITE_MULTI_TURN',
            template: '系统默认多轮改写 {{question}}',
            requiredVariables: ['question'],
            optionalVariables: ['history'],
          },
          {
            appKey: 'S2SQL_PARSER',
            template: '系统默认语义 SQL 模板 {{question}}',
            requiredVariables: ['question'],
            optionalVariables: ['schema'],
          },
        ],
      }),
    }),
  );
  await page.route('**/api/chat/memory/pageMemories', (r) =>
    r.fulfill({
      json: envelope({
        list: [
          {
            id: 501,
            agentId: 1,
            question: '占位历史问句',
            dbSchema: 'placeholder_schema',
            s2sql: 'SELECT SUM(a) FROM t',
            status: 'PENDING',
            llmReviewRet: 'POSITIVE',
            humanReviewRet: '',
            updatedAt: '2026-12-28 10:00:00',
          },
        ],
        total: 1,
      }),
    }),
  );
  await page.route('**/api/chat/memory/statusCounts*', (r) =>
    r.fulfill({ json: envelope({ total: 1, pending: 1, enabled: 0, disabled: 0 }) }),
  );

  // LLM & Database & Plugin & System
  await page.route('**/api/chat/model/getModelAppList', (r) =>
    r.fulfill({
      json: envelope({
        REWRITE_MULTI_TURN: { name: '多轮改写', enable: true },
        QUERY_PLANNER: { name: '意图规划', enable: true },
        S2SQL_PARSER: { name: '语义 SQL 解析', enable: true },
        DATA_INTERPRETER: { name: '结果解读', enable: true },
      }),
    }),
  );
  await page.route('**/api/chat/model/json', (r) =>
    r.fulfill({
      json: envelope([
        {
          id: 1,
          name: '占位模型配置',
          description: '占位说明',
          createdBy: '占位管理员',
          updatedAt: '2026-12-28 10:00:00',
          config: { provider: 'OPEN_AI', modelName: 'placeholder-gpt', baseUrl: 'https://example.invalid/v1' },
        },
      ]),
    }),
  );
  await page.route('**/api/chat/model/getModelParameters', (r) => r.fulfill({ json: envelope([]) }));
  await page.route('**/api/chat/model/usages', (r) => r.fulfill({ json: envelope({}) }));
  await page.route('**/api/semantic/database/getDatabaseList', (r) =>
    r.fulfill({
      json: envelope([
        {
          id: 1,
          name: '占位主库',
          type: 'mysql',
          host: '127.0.0.1',
          port: '3306',
          version: '8.0',
          description: '占位数据库',
          createdBy: '占位管理员',
          updatedAt: '2026-12-28 10:00:00',
          hasEditPermission: true,
        },
      ]),
    }),
  );
  await page.route('**/api/semantic/database/getDatabaseParameters', (r) =>
    r.fulfill({ json: envelope({}) }),
  );
  await page.route('**/api/chat/plugin/query', (r) =>
    r.fulfill({
      json: envelope([
        {
          id: 7,
          name: '占位插件甲',
          type: 'WEB_PAGE',
          parseMode: 'FUNCTION_CALL',
          pattern: '占位描述',
          dataSetList: [100],
          createdBy: '占位管理员',
          updatedAt: '2026-12-28 10:00:00',
        },
      ]),
    }),
  );
  await page.route('**/api/chat/conf/getDomainDataSetTree', (r) =>
    r.fulfill({
      json: envelope([
        { id: 1, name: '占位主题域甲', type: 'DOMAIN', children: [{ id: 100, name: '占位数据集甲', type: 'DATASET' }] },
      ]),
    }),
  );
  await page.route('**/api/semantic/parameter', (r) =>
    r.fulfill({
      json: envelope({
        id: 1,
        admins: ['占位管理员'],
        parameters: [
          {
            name: 'placeholder.demo.switch',
            comment: '占位演示开关',
            description: '占位参数说明',
            dataType: 'string',
            module: '基础配置',
            value: 'default-val',
            defaultValue: 'default-val',
          },
        ],
      }),
    }),
  );

  // Domain / Model / DataSet / Metric / Dimension / AuthGroup
  await page.route('**/api/semantic/domain/getDomainList', (r) =>
    r.fulfill({ json: envelope([DOMAIN_FIXTURE]) }),
  );
  await page.route('**/api/semantic/dataSet/*', (r) =>
    r.fulfill({ json: envelope(DATASET_FIXTURE) }),
  );
  await page.route('**/api/semantic/dataSet/getDataSetList*', (r) =>
    r.fulfill({ json: envelope([DATASET_FIXTURE]) }),
  );
  await page.route('**/api/semantic/model/getModel/*', (r) =>
    r.fulfill({ json: envelope(MODEL_FIXTURE) }),
  );
  await page.route('**/api/semantic/model/getModelList/**', (r) =>
    r.fulfill({ json: envelope([MODEL_FIXTURE]) }),
  );
  await page.route('**/api/semantic/viewInfo/getDomainSchemaRela/**', (r) =>
    r.fulfill({
      json: envelope([
        { model: MODEL_FIXTURE, dimensions: [DIM_FIXTURE], metrics: [METRIC_FIXTURE] },
      ]),
    }),
  );
  await page.route('**/api/semantic/modelRela/list*', (r) => r.fulfill({ json: envelope([]) }));
  await page.route('**/api/semantic/term*', (r) => r.fulfill({ json: envelope([]) }));
  await page.route('**/api/semantic/metric/queryMetric', (r) =>
    r.fulfill({ json: envelope({ list: [METRIC_FIXTURE], total: 1 }) }),
  );
  await page.route('**/api/semantic/metric/queryMetricMarket', (r) =>
    r.fulfill({ json: envelope({ list: [METRIC_FIXTURE], total: 1 }) }),
  );
  await page.route('**/api/semantic/metric/getMetric/*', (r) =>
    r.fulfill({ json: envelope(METRIC_FIXTURE) }),
  );
  await page.route('**/api/semantic/metric/getDrillDownDimension*', (r) =>
    r.fulfill({ json: envelope([{ dimensionId: 31 }]) }),
  );
  await page.route('**/api/semantic/dimension/queryDimension', (r) =>
    r.fulfill({ json: envelope({ list: [DIM_FIXTURE], total: 1 }) }),
  );
  await page.route('**/api/semantic/query/metric', (r) =>
    r.fulfill({
      json: envelope({
        columns: [
          { name: '日期', nameEn: 'sys_imp_date', showType: 'DATE' },
          { name: '占位核心指标', nameEn: 'placeholder_metric_a', showType: 'NUMBER' },
        ],
        resultList: [
          { sys_imp_date: '2026-12-26', placeholder_metric_a: 120 },
          { sys_imp_date: '2026-12-27', placeholder_metric_a: 155 },
          { sys_imp_date: '2026-12-28', placeholder_metric_a: 180 },
        ],
      }),
    }),
  );
  await page.route('**/api/auth/queryGroup*', (r) => r.fulfill({ json: envelope([]) }));

  // Chat / Copilot
  await page.route('**/api/chat/manage/getAll*', (r) =>
    r.fulfill({
      json: envelope([
        {
          chatId: 11,
          chatName: '占位会话',
          creator: '占位管理员',
          lastQuestion: '占位调试问题',
          lastTime: '2026-12-28 10:00:00',
          createTime: '2026-12-28 09:00:00',
        },
      ]),
    }),
  );
  await page.route('**/api/chat/manage/save*', (r) => r.fulfill({ json: envelope(true) }));
  await page.route('**/api/chat/manage/pageQueryInfo*', (r) =>
    r.fulfill({ json: envelope({ hasNextPage: false, list: [] }) }),
  );
  await page.route('**/api/chat/query/search', (r) => r.fulfill({ json: envelope([]) }));
  await page.route('**/api/chat/query/parse', (r) =>
    r.fulfill({
      json: envelope({
        chatId: 11,
        queryId: 9001,
        queryText: '占位调试问题',
        state: 'COMPLETED',
        selectedParses: [
          {
            id: 1,
            queryId: 9001,
            queryMode: 'METRIC',
            queryText: '占位调试问题',
            properties: {},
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
  await page.route('**/api/chat/query/execute', (r) =>
    r.fulfill({
      json: envelope({
        queryId: 9001,
        queryState: 'SUCCESS',
        queryMode: 'METRIC',
        queryText: '占位调试问题',
        queryColumns: [
          {
            name: '占位核心指标',
            nameEn: 'placeholder_metric_a',
            bizName: 'placeholder_metric_a',
            showType: 'NUMBER',
            type: 'NUMBER',
            authorized: true,
          },
        ],
        queryResults: [{ placeholder_metric_a: 180 }],
        interpretStatus: 'COMPLETED',
        textResult: '占位回答结论',
      }),
    }),
  );
  await page.route('**/api/chat/query/9001/debugTrace', (r) =>
    r.fulfill({ json: envelope(TRACE_FIXTURE) }),
  );
}

async function applyTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((mode) => {
    window.localStorage.setItem('s2-console-theme', mode);
  }, theme);
}

async function assertViewHealth(page: Page, theme: 'light' | 'dark') {
  const actualTheme = await page.evaluate(() => document.documentElement.dataset.theme);
  if (theme === 'dark') {
    expect(actualTheme).toBe('dark');
  } else {
    expect(actualTheme ?? 'light').toBe('light');
  }

  const overflow = await page.evaluate(() => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const offenders: string[] = [];
    if (sw > iw + 1) {
      for (const el of Array.from(document.querySelectorAll('*'))) {
        const rect = el.getBoundingClientRect();
        if (rect.right > iw + 2 && rect.width > 0) {
          offenders.push(
            `${el.tagName.toLowerCase()}.${String(el.className).trim().replace(/\s+/g, '.')}(right=${Math.round(rect.right)},w=${Math.round(rect.width)})`,
          );
          if (offenders.length >= 6) {
            break;
          }
        }
      }
    }
    return { scrollWidth: sw, innerWidth: iw, url: window.location.pathname, offenders };
  });
  expect(
    overflow.scrollWidth,
    `Horizontal overflow on ${overflow.url}: ${overflow.offenders.join(', ')}`,
  ).toBeLessThanOrEqual(overflow.innerWidth + 1);

  const bodyText = await page.locator('body').innerText();
  for (const forbidden of FORBIDDEN_DEMO_TEXTS) {
    expect(bodyText).not.toContain(forbidden);
  }
}

const THEMES: Array<'light' | 'dark'> = ['light', 'dark'];
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

for (const theme of THEMES) {
  test.describe(`VA-F27 Mockup 视觉与布局总验收 [${theme}]`, () => {
    test.beforeEach(async ({ page }) => {
      await applyTheme(page, theme);
      await installVisualRoutes(page);
    });

    for (const vp of VIEWPORTS) {
      test(`核心视图组 A（Login / Agent / Plugin / Database / LLM / System）@${vp.name}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });

        // 1. /login
        await page.goto('/login');
        await expect(page.getByTestId('login-title')).toBeVisible();
        await assertViewHealth(page, theme);

        // 2. /agent (默认卡片 + 列表)
        await page.goto('/agent');
        await expect(page.getByText('占位智能助理')).toBeVisible();
        await expect(page.getByTestId('agent-card-1')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByTestId('agent-view-table').click();
        await expect(page.getByRole('table')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByTestId('agent-view-cards').click();
        await expect(page.getByTestId('agent-card-1')).toBeVisible();
        await assertViewHealth(page, theme);

        // 3. /plugin (table + card)
        await page.goto('/plugin');
        await expect(page.getByTestId('plugin-row-7')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByTestId('plugin-view-card').click();
        await expect(page.getByTestId('plugin-card-7')).toBeVisible();
        await assertViewHealth(page, theme);

        // 4. /database (+ SQL drawer)
        await page.goto('/database');
        await expect(page.getByRole('table').getByText('占位主库')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByRole('button', { name: 'SQL 编辑' }).click();
        await expect(page.locator('.s2-sql-drawer')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.keyboard.press('Escape');

        // 5. /llm
        await page.goto('/llm');
        await expect(page.getByRole('table').getByText('占位模型配置')).toBeVisible();
        await assertViewHealth(page, theme);

        // 6. /system (左侧 Sticky 模块导航 + FloatingSaveBar 硬断言)
        await page.goto('/system');
        await expect(page.getByTestId('system-anchor')).toBeVisible();
        await expect(page.getByTestId('system-group').first()).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByTestId('system-field-placeholder.demo.switch').fill('modified-val');
        await expect(page.getByTestId('system-floating-savebar')).toBeVisible();
        await assertViewHealth(page, theme);
      });

      test(`核心视图组 B（Agent 详情 / 语义建模 / 数据集编辑 / 指标市场 / 指标探索 / Copilot 并排调试）@${vp.name}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });

        // 7. /agent/1 (四阶段流水线 + 分屏提示词对照 + 记忆审核工作台 + 权限总览)
        await page.goto('/agent/1');
        await expect(page.getByTestId('agent-basic-form')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByRole('tab', { name: /问答配置/ }).click();
        await expect(page.getByTestId('agent-qa-versionbar')).toBeVisible();
        await expect(page.locator('.s2-qa-stage')).toHaveCount(4);
        await page.getByTestId('agent-qa-scene-S2SQL_PARSER').click();
        await page.getByTestId('agent-qa-mode-split').click();
        await expect(page.getByTestId('agent-qa-system-template')).toBeVisible();
        await expect(page.getByTestId('agent-qa-var-question')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByRole('tab', { name: /记忆管理/ }).click();
        await expect(page.getByTestId('agent-memory-tab')).toBeVisible();
        await page.getByText('占位历史问句').click();
        await expect(page.getByTestId('agent-memory-edit-modal')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByRole('tab', { name: /权限管理/ }).click();
        await expect(page.getByTestId('agent-perm-overview')).toBeVisible();
        await assertViewHealth(page, theme);

        // 8. /model (域头统计卡 + 语义画布 300px 详情栏) & 模型行级权限规划卡
        await page.goto('/model');
        await expect(page.getByTestId('domain-head')).toBeVisible();
        await expect(page.getByTestId('domain-head-count')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByTestId('domain-tab-modelManage').click();
        await expect(page.getByTestId('model-tab')).toBeVisible();
        await page.getByTestId('model-view-canvas').click();
        await expect(page.getByTestId('model-canvas')).toBeVisible();
        await expect(page.getByTestId('model-canvas-inspector')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.goto('/model/model/1/10?tab=permission');
        await expect(page.getByTestId('model-row-perm-planning')).toBeVisible();
        await assertViewHealth(page, theme);

        // 9. /model/dataset/1/100 (编号区块与字段池)
        await page.goto('/model/dataset/1/100');
        await expect(page.getByTestId('dse-page')).toBeVisible();
        await assertViewHealth(page, theme);

        // 10. /metric (分段筛选 + 400px Sticky MetricInspector)
        await page.goto('/metric');
        await expect(page.getByTestId('metric-market-inspector')).toBeVisible();
        await assertViewHealth(page, theme);

        // 11. /metric/detail/21 (4 列定义卡 + 左趋势图 / 右 400px 明细表)
        await page.goto('/metric/detail/21');
        await expect(page.getByTestId('metric-explore-chart')).toBeVisible();
        await expect(page.getByTestId('metric-explore-table')).toBeVisible();
        await assertViewHealth(page, theme);

        // 12. Copilot 宽屏模态 + 内嵌「与对话并排」调试面板
        await page.getByTestId('copilot-fab').click();
        await expect(page.getByTestId('copilot-popover')).toBeVisible();
        await assertViewHealth(page, theme);
        await page.getByTestId('chat-input').fill('占位调试问题');
        await page.getByTestId('chat-send').click();
        await expect(page.getByTestId('chat-debug')).toBeVisible();
        await page.getByTestId('chat-debug').getByRole('button', { name: '全链路调试' }).click();
        await expect(page.getByTestId('chat-debug-panel')).toBeVisible();
        await page.getByTestId('chat-debug-side-by-side').click();
        await expect(page.getByTestId('chat-debug-chat-ref')).toBeVisible();
        await assertViewHealth(page, theme);
        // Escape 先关闭调试面板而非击穿关闭 Copilot
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('chat-debug-panel')).toHaveCount(0);
        await expect(page.getByTestId('copilot-popover')).toBeVisible();
      });
    }
  });
}
