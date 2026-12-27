// P6-2 /chat 结构化回答渲染面 GWT 用例(~9 例):ChatMsg 决策链分发+渲染器+Tools。
// API 用 page.route 拦截;fixture 全占位串零真实业务名(红线 2);写端点只断捕获请求不落真机(红线 3)。
// 历史消息 list 置空,新消息是唯一 execute-item,断言无需 .last()(P6-1 strict 勘误的根因消除)。
// 路由 glob 用 '**/chat/...':桌面 /api 与移动端 /openapi 前缀一套通吃(chat-logic.prefixFor)。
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

type ColumnFixture = {
  name: string;
  nameEn: string;
  bizName: string;
  showType: string;
  type: string;
  authorized?: boolean;
  dataFormatType?: string;
  dataFormat?: { decimalPlaces: number; needMultiply100: boolean };
};

type ExecuteFixture = {
  queryMode: string;
  queryColumns: ColumnFixture[];
  queryResults: Record<string, unknown>[];
  interpretStatus?: string;
  interpretWarning?: string;
  textResult?: string;
  textSummary?: string;
};

function col(partial: Partial<ColumnFixture> & { name: string; bizName: string; showType: string; type: string }): ColumnFixture {
  return {
    nameEn: partial.bizName,
    authorized: true,
    dataFormatType: '',
    dataFormat: { decimalPlaces: 2, needMultiply100: false },
    ...partial,
  };
}

const CONVERSATION = {
  chatId: 11,
  chatName: '占位会话一',
  creator: '占位管理员',
  lastQuestion: '占位最后问题一',
  lastTime: '2026-12-28 10:00:00',
  createTime: '2026-12-28 09:00:00',
};

async function installRenderRoutes(page: Page, execute: ExecuteFixture) {
  await page.route('**/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({ json: envelope({ id: 1, name: '占位管理员', superAdmin: true }) }),
  );
  await page.route('**/chat/agent/getAgentList', (route) => route.fulfill({ json: envelope([AGENT]) }));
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
            queryMode: execute.queryMode,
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
  await page.route('**/chat/query/execute', (route) =>
    route.fulfill({
      json: envelope({
        queryId: 9001,
        queryState: 'SUCCESS',
        queryMode: execute.queryMode,
        queryText: '占位问题',
        queryColumns: execute.queryColumns,
        queryResults: execute.queryResults,
        chatContext: CHAT_CONTEXT,
        interpretStatus: execute.interpretStatus,
        interpretWarning: execute.interpretWarning,
        textResult: execute.textResult ?? '',
        textSummary: execute.textSummary ?? '',
      }),
    }),
  );
  await page.route('**/chat/query/queryData', (route) =>
    route.fulfill({
      json: envelope({
        queryId: 9001,
        queryState: 'SUCCESS',
        queryMode: execute.queryMode,
        queryColumns: execute.queryColumns,
        queryResults: execute.queryResults,
      }),
    }),
  );
  const feedbackUrls: string[] = [];
  await page.route('**/chat/manage/updateQAFeedback*', (route) => {
    feedbackUrls.push(route.request().url());
    return route.fulfill({ json: envelope(true) });
  });
  return { feedbackUrls };
}

async function ask(page: Page, question: string) {
  await page.goto('/chat?agentId=1');
  await page.getByTestId('chat-input').fill(question);
  await page.getByTestId('chat-send').click();
}

test.describe('P6-2 结构化回答渲染', () => {
  test('表格:TAG_DETAIL 走 TABLE,12 行分页 1/2,日期列点选排序', async ({ page }) => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      d_name: `占位条目${i}`,
      d_date: i % 2 === 0 ? `2026-12-${10 + i}` : `2026-11-${10 + i}`,
      d_value: i + 1,
    }));
    await installRenderRoutes(page, {
      queryMode: 'TAG_DETAIL',
      queryColumns: [
        col({ name: '占位维度', bizName: 'd_name', showType: 'CATEGORY', type: 'CHAR' }),
        col({ name: '占位日期', bizName: 'd_date', showType: 'DATE', type: 'DATE' }),
        col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER' }),
      ],
      queryResults: rows,
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-msg-table')).toBeVisible();
    await expect(page.getByTestId('chat-table-pager')).toContainText('1 / 2');
    // 日期列排序:点击升序后首行应为最早日期(奇数行为 11 月:11/13/...);th 的 ARIA 角色是 columnheader
    await page.getByRole('columnheader', { name: /占位日期/ }).click();
    await expect(page.locator('.cu-msg-table tbody tr').first()).toContainText('2026-11-11');
  });

  test('指标卡:METRIC 单行单指标,千分位+小数格式化', async ({ page }) => {
    await installRenderRoutes(page, {
      queryMode: 'METRIC',
      queryColumns: [
        col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER' }),
      ],
      queryResults: [{ d_value: 1234567.89 }],
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-metric-card')).toBeVisible();
    // legacy 语义:指标卡 ≥10000 走 getFormattedValue 缩写(123.5万),非千分位全量
    await expect(page.getByTestId('chat-metric-card')).toContainText('123.5万');
  });

  test('文本结果:queryColumns 空走 TEXT,textResult 直出', async ({ page }) => {
    await installRenderRoutes(page, {
      queryMode: 'NATURAL',
      queryColumns: [],
      queryResults: [],
      textResult: '占位文本结论正文',
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-msg-text')).toContainText('占位文本结论正文');
    await expect(page.getByTestId('chat-msg-table')).toHaveCount(0);
  });

  test('柱图:类目+单指标含负值走 METRIC_BAR,echarts 懒块出画布', async ({ page }) => {
    await installRenderRoutes(page, {
      queryMode: 'METRIC',
      queryColumns: [
        col({ name: '占位类目', bizName: 'd_name', showType: 'CATEGORY', type: 'CHAR' }),
        col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER' }),
      ],
      queryResults: Array.from({ length: 8 }, (_, i) => ({ d_name: `占位${i}`, d_value: i === 0 ? -5 : i })),
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-echart')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.cu-chat-msg canvas')).toBeVisible();
  });

  test('趋势:日期聚合切周触发 queryData,请求体 unit=2', async ({ page }) => {
    const queryDataBodies: Record<string, unknown>[] = [];
    await installRenderRoutes(page, {
      queryMode: 'METRIC',
      queryColumns: [
        col({ name: '占位日期', bizName: 'd_date', showType: 'DATE', type: 'DATE' }),
        col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER' }),
      ],
      queryResults: [
        { d_date: '2026-12-01', d_value: 1 },
        { d_date: '2026-12-02', d_value: 2 },
      ],
    });
    // 后注册者先命中(page.route LIFO),捕获 handler 必须挂在 installRenderRoutes 之后(二十坑勘误)
    await page.route('**/chat/query/queryData', (route) => {
      queryDataBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({
        json: envelope({
          queryId: 9001,
          queryState: 'SUCCESS',
          queryMode: 'METRIC',
          queryColumns: [
            col({ name: '占位日期', bizName: 'd_date', showType: 'DATE', type: 'DATE' }),
            col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER' }),
          ],
          queryResults: [
            { d_date: '2026-12-01', d_value: 1 },
            { d_date: '2026-12-02', d_value: 2 },
          ],
        }),
      });
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-date-options')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('chat-date-options').getByText('周', { exact: true }).click();
    await expect.poll(() => queryDataBodies.length).toBe(1);
    expect((queryDataBodies[0] as { dateInfo?: { unit?: number } }).dateInfo?.unit).toBe(2);
  });

  test('Tools:图表态显导出图片,点赞发 updateQAFeedback score=5', async ({ page }) => {
    const { feedbackUrls } = await installRenderRoutes(page, {
      queryMode: 'METRIC',
      queryColumns: [
        col({ name: '占位类目', bizName: 'd_name', showType: 'CATEGORY', type: 'CHAR' }),
        col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER' }),
      ],
      queryResults: Array.from({ length: 8 }, (_, i) => ({ d_name: `占位${i}`, d_value: i === 0 ? -5 : i })),
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-tools')).toBeVisible();
    await expect(page.getByTestId('chat-tool-export-image')).toBeVisible();
    await page.getByTestId('chat-tool-like').click();
    await expect.poll(() => feedbackUrls.length).toBe(1);
    expect(feedbackUrls[0]).toContain('score=5');
  });

  test('MISMATCH:警示条可展开原始结果表格', async ({ page }) => {
    await installRenderRoutes(page, {
      queryMode: 'TAG_DETAIL',
      queryColumns: [
        col({ name: '占位维度', bizName: 'd_name', showType: 'CATEGORY', type: 'CHAR' }),
        col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER' }),
      ],
      queryResults: [{ d_name: '占位条目', d_value: 3 }],
      interpretStatus: 'MISMATCH',
      interpretWarning: '占位解析歧义提示',
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-execute-mismatch')).toContainText('占位解析歧义提示');
    await page.getByTestId('chat-execute-mismatch').getByRole('button').click();
    // TAG_DETAIL 主渲染也是表格,strict 撞名:展开的原始结果限定在警示条内(P6-1 .last() 同款勘误)
    await expect(page.getByTestId('chat-execute-mismatch').getByTestId('chat-msg-table')).toBeVisible();
  });

  test('无权限:指标列 unauthorized 图表占位,表格列渲染申请权限', async ({ page }) => {
    await installRenderRoutes(page, {
      queryMode: 'METRIC',
      queryColumns: [
        col({ name: '占位类目', bizName: 'd_name', showType: 'CATEGORY', type: 'CHAR' }),
        col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER', authorized: false }),
      ],
      queryResults: Array.from({ length: 8 }, (_, i) => ({ d_name: `占位${i}`, d_value: i === 0 ? -5 : i })),
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-no-permission')).toContainText('您暂无该指标的权限');
  });

  test('表格列无权限:单元格显示申请权限标识', async ({ page }) => {
    await installRenderRoutes(page, {
      queryMode: 'TAG_DETAIL',
      queryColumns: [
        col({ name: '占位维度', bizName: 'd_name', showType: 'CATEGORY', type: 'CHAR' }),
        col({ name: '占位指标', bizName: 'd_value', showType: 'NUMBER', type: 'NUMBER', authorized: false }),
      ],
      queryResults: [{ d_name: '占位条目', d_value: 3 }],
    });
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-msg-table')).toContainText('申请权限');
  });

  test('简单模式:enableSimpleMode 走 MARKDOWN 懒块渲染 textResult', async ({ page }) => {
    await installRenderRoutes(page, {
      queryMode: 'NATURAL',
      queryColumns: [],
      queryResults: [],
      textResult: '占位**加粗**结论',
    });
    await page.route('**/chat/agent/getAgentList', (route) =>
      route.fulfill({
        json: envelope([
          { ...AGENT, visualConfig: { enableSimpleMode: true, showDebugInfo: false } },
        ]),
      }),
    );
    await ask(page, '占位问题');
    await expect(page.getByTestId('chat-markdown')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('chat-markdown')).toContainText('占位');
  });
});
