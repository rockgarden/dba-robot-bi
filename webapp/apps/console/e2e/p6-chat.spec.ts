// P6-1 /chat 问答骨架 GWT 用例(任务包 §4 规划 ~12 例,本刀 14 例)。
// API 用 page.route 拦截;fixture 全占位串零真实业务名(红线 2)。
// 写端点(save/delete/updateChatName/parse/execute)只断言捕获的请求体,不落真机(红线 3)。
// 路由 glob 用 '**/chat/...' 而非 '**/api/chat/...':移动端 UA 下 chat-ui 走 /openapi 前缀,
// 桌面走 /api,一套拦截两入口通吃(chat-logic.prefixFor)。
// 文本结论 fixture 带 queryMode PLAIN_TEXT:hasDataResponse 只有列+结果或三种文本态为真,
// 否则 SUCCESS 空数据命中 SEARCH_EXCEPTION_TIP 分支,不渲染 textSummary。
import { expect, type Page, test } from '@playwright/test';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

const AGENTS = [
  {
    id: 1,
    name: '占位助理甲',
    description: '占位描述甲',
    examples: ['占位示例问一', '占位示例问二'],
    status: 1,
    enableSearch: 0,
    enableFeedback: 0,
    toolConfig: '',
    chatAppConfig: {},
    modelConfig: null,
    multiTurnConfig: null,
    dataSetIds: [],
  },
  {
    id: 2,
    name: '占位助理乙',
    description: '占位描述乙',
    examples: [],
    status: 1,
    enableSearch: 0,
    enableFeedback: 0,
    toolConfig: '',
    chatAppConfig: {},
    modelConfig: null,
    multiTurnConfig: null,
    dataSetIds: [],
  },
];

const CONVERSATIONS = [
  {
    chatId: 11,
    chatName: '占位会话一',
    creator: '占位管理员',
    lastQuestion: '占位最后问题一',
    lastTime: '2026-12-28 10:00:00',
    createTime: '2026-12-28 09:00:00',
  },
  {
    chatId: 12,
    chatName: '占位会话二',
    creator: '占位管理员',
    lastQuestion: '占位最后问题二',
    lastTime: '2026-12-27 09:00:00',
    createTime: '2026-12-27 08:00:00',
  },
];

const HISTORY = {
  hasNextPage: false,
  list: [
    {
      questionId: 101,
      queryText: '占位历史问题一',
      parseInfos: [],
      parseTimeCost: { parseStartTime: 1766887200000, parseTime: 12, sqlTime: 3 },
      queryResult: {
        queryId: 1,
        queryState: 'SUCCESS',
        queryMode: 'PLAIN_TEXT',
        textSummary: '占位历史结论一',
        queryColumns: [],
        queryResults: [],
      },
      chatId: 11,
      createTime: '2026-12-28 10:00:00',
      feedback: '',
      score: 0,
      similarQueries: [],
    },
  ],
};

type ChatCapture = {
  parseBodies: Record<string, unknown>[];
  executeBodies: Record<string, unknown>[];
  decomposedBodies: Record<string, unknown>[];
  summaryCalls: number;
  saveBodies: string[];
  deleteIds: string[];
  renameBodies: string[];
  historyChatIds: string[];
  searchCalls: number;
};

type ParseFixture = {
  subQuestionGroups?: unknown[];
  bizStatus?: string;
  agentIntro?: string;
  clarification?: unknown;
  selectedParses?: unknown[];
  state?: string;
  errorMsg?: string;
};

async function installChatRoutes(
  page: Page,
  opts: {
    agents?: typeof AGENTS;
    parse?: ParseFixture;
    streaming?: boolean;
  } = {},
): Promise<ChatCapture> {
  const capture: ChatCapture = {
    parseBodies: [],
    executeBodies: [],
    decomposedBodies: [],
    summaryCalls: 0,
    saveBodies: [],
    deleteIds: [],
    renameBodies: [],
    historyChatIds: [],
    searchCalls: 0,
  };
  const agents = opts.agents ?? AGENTS;
  await page.route('**/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({ json: envelope({ id: 1, name: '占位管理员', superAdmin: true }) }),
  );
  await page.route('**/chat/agent/getAgentList', (route) =>
    route.fulfill({ json: envelope(agents) }),
  );
  await page.route('**/chat/manage/getAll*', (route) =>
    route.fulfill({ json: envelope(CONVERSATIONS) }),
  );
  await page.route('**/chat/manage/save*', (route) => {
    capture.saveBodies.push(route.request().url());
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/chat/manage/delete*', (route) => {
    capture.deleteIds.push(route.request().url());
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/chat/manage/updateChatName*', (route) => {
    capture.renameBodies.push(route.request().url());
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/chat/manage/pageQueryInfo*', (route) => {
    capture.historyChatIds.push(route.request().url());
    return route.fulfill({ json: envelope(HISTORY) });
  });
  await page.route('**/chat/query/search', (route) => {
    capture.searchCalls += 1;
    return route.fulfill({ json: envelope([]) });
  });
  await page.route('**/chat/query/parse', (route) => {
    capture.parseBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({
      json: envelope({
        chatId: 11,
        queryId: 9001,
        queryText: '占位问题',
        state: opts.parse?.state ?? 'COMPLETED',
        selectedParses: opts.parse?.selectedParses ?? [
          {
            id: 1,
            queryId: 9001,
            queryMode: 'NATUAL_TO_QUERY',
            queryText: '占位问题',
            properties: { type: 'placeholder' },
            dimensions: [],
            metrics: [],
            dimensionFilters: [],
          },
        ],
        candidateParses: [],
        similarSolvedQuery: [],
        bizStatus: opts.parse?.bizStatus,
        agentIntro: opts.parse?.agentIntro,
        clarification: opts.parse?.clarification,
        subQuestionGroups: opts.parse?.subQuestionGroups,
      }),
    });
  });
  await page.route('**/chat/query/execute', (route) => {
    capture.executeBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({
      json: envelope({
        queryId: 9001,
        queryState: 'SUCCESS',
        queryMode: 'PLAIN_TEXT',
        queryText: '占位问题',
        queryColumns: [],
        queryResults: [],
        textSummary: '占位首帧结论',
        interpretStreaming: opts.streaming ?? false,
      }),
    });
  });
  await page.route('**/chat/query/getExecuteSummary', (route) => {
    capture.summaryCalls += 1;
    const call = capture.summaryCalls;
    return route.fulfill({
      json: envelope({
        queryId: 9001,
        textSummary: call >= 2 ? '占位完整结论' : '占位流式结论',
        interpretStreaming: call >= 2 ? false : true,
      }),
    });
  });
  await page.route('**/chat/query/executeDecomposed', (route) => {
    capture.decomposedBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({
      json: envelope({
        queryId: 9001,
        queryState: 'SUCCESS',
        decompositionStatus: 'COMPLETED',
        decompositionWarning: '占位拆解提示',
        relatedResults: [
          { subQuestionId: 1, subQuestionText: '占位子问一', textSummary: '占位子结论一' },
          { subQuestionId: 2, subQuestionText: '占位子问二', textSummary: '占位子结论二' },
        ],
      }),
    });
  });
  return capture;
}

test.describe('P6-1 /chat 骨架', () => {
  test('壳内深链渲染历史消息与会话侧栏,导航无智能问答入口', async ({ page }) => {
    await installChatRoutes(page);
    await page.goto('/chat?agentId=1');

    await expect(page.getByTestId('chat-root')).toBeVisible();
    await expect(page.getByTestId('shell-nav-chat')).toHaveCount(0);
    await expect(page.getByTestId('chat-agent-list')).toBeVisible();
    await expect(page.locator('.cu-chat-header-title')).toHaveText('占位助理甲');
    await expect(page.getByTestId('chat-conversation-item')).toHaveCount(2);
    // 历史第 1 页随首会话拉取并回放
    await expect(page.getByText('占位历史问题一')).toBeVisible();
    await expect(page.getByText('占位历史结论一')).toBeVisible();
  });

  test('?agentId 深链选中指定助理并回写 AGENT_ID', async ({ page }) => {
    await installChatRoutes(page);
    await page.goto('/chat?agentId=2');

    await expect(page.locator('.cu-chat-header-title')).toHaveText('占位助理乙');
    const stored = await page.evaluate(() => localStorage.getItem('AGENT_ID'));
    expect(stored).toBe('2');
    await expect(page).toHaveURL(/agentId=2/);
  });

  test('空会话欢迎态:示例问题点击发送,QUESTION 气泡+parse 体携带 agentId/chatId', async ({ page }) => {
    const capture = await installChatRoutes(page);
    // 空历史 → sendHelloRsp 欢迎态(AgentTip 示例卡)——示例只在 hello 态出现
    await page.route('**/chat/manage/pageQueryInfo*', (route) =>
      route.fulfill({ json: envelope({ hasNextPage: false, list: [] }) }),
    );
    await page.goto('/chat?agentId=1');

    await expect(page.getByTestId('chat-agent-examples')).toBeVisible();
    await page.getByTestId('chat-agent-examples').getByText('占位示例问一').click();
    await expect(page.getByText('占位示例问一').nth(1)).toBeVisible();
    await expect.poll(() => capture.parseBodies).toHaveLength(1);
    expect(capture.parseBodies[0]).toMatchObject({ queryText: '占位示例问一', agentId: 1, chatId: 11 });
  });

  test('parse→execute 主链:execute 体含 queryId/parseId/streamingResult,渲染文本结论', async ({ page }) => {
    const capture = await installChatRoutes(page);
    await page.goto('/chat?agentId=1');

    await page.getByTestId('chat-input').fill('占位问题一');
    await page.getByTestId('chat-send').click();
    // 历史回放与新消息各渲染一个 execute-item,取 last() 限定新消息(strict 撞名)
    await expect(page.getByTestId('chat-execute-item').last()).toContainText('占位首帧结论');
    expect(capture.executeBodies).toHaveLength(1);
    expect(capture.executeBodies[0]).toMatchObject({
      queryId: 9001,
      parseId: 1,
      streamingResult: true,
    });
  });

  test('伪流式:summary 轮询至 interpretStreaming=false 后文本收敛', async ({ page }) => {
    const capture = await installChatRoutes(page, { streaming: true });
    await page.goto('/chat?agentId=1');

    await page.getByTestId('chat-input').fill('占位问题一');
    await page.getByTestId('chat-send').click();
    await expect(page.getByTestId('chat-execute-item').last()).toContainText('占位完整结论', { timeout: 10_000 });
    expect(capture.summaryCalls).toBeGreaterThanOrEqual(2);
  });

  test('待澄清:澄清卡渲染,点选项发送追问', async ({ page }) => {
    const capture = await installChatRoutes(page, {
      parse: {
        bizStatus: 'NEED_CLARIFICATION',
        clarification: {
          question: '占位澄清问题',
          options: [
            { label: '占位口径A', value: '口径A' },
            { label: '占位口径B', value: '口径B' },
          ],
        },
      },
    });
    await page.goto('/chat?agentId=1');

    await page.getByTestId('chat-input').fill('占位问题一');
    await page.getByTestId('chat-send').click();
    await expect(page.getByTestId('chat-clarification')).toBeVisible();
    await page.getByText('占位口径A').click();
    await expect.poll(() => capture.parseBodies).toHaveLength(2);
    expect(capture.parseBodies[1]).toMatchObject({ queryText: '口径A' });
  });

  test('非数据查询:意图提示卡与助理介绍', async ({ page }) => {
    await installChatRoutes(page, {
      parse: { bizStatus: 'NON_DATA_QUERY', agentIntro: '占位能力介绍' },
    });
    await page.goto('/chat?agentId=1');

    await page.getByTestId('chat-input').fill('占位问题一');
    await page.getByTestId('chat-send').click();
    await expect(page.getByTestId('chat-intent-tip')).toBeVisible();
    await expect(page.getByText('我的能力范围')).toBeVisible();
    await expect(page.getByText('占位能力介绍')).toBeVisible();
  });

  test('拆解态:executeDecomposed 一次执行,分组与子结论渲染', async ({ page }) => {
    const capture = await installChatRoutes(page, {
      parse: {
        subQuestionGroups: [
          { subQuestionId: 1, rewrittenQuestion: '占位子问一', status: 'PENDING', candidateParses: [] },
          { subQuestionId: 2, rewrittenQuestion: '占位子问二', status: 'PENDING', candidateParses: [] },
        ],
      },
    });
    await page.goto('/chat?agentId=1');

    await page.getByTestId('chat-input').fill('占位复合问题');
    await page.getByTestId('chat-send').click();
    await expect(page.getByTestId('chat-decomposition')).toBeVisible();
    await expect(page.getByText('占位子结论一')).toBeVisible();
    await expect(page.getByText('占位子结论二')).toBeVisible();
    expect(capture.decomposedBodies).toHaveLength(1);
    expect(capture.decomposedBodies[0]).toMatchObject({ queryId: 9001 });
  });

  test('解析失败呈现失败文案,零 execute', async ({ page }) => {
    const capture = await installChatRoutes(page, {
      parse: { state: 'FAILED', errorMsg: '', selectedParses: [] },
    });
    await page.goto('/chat?agentId=1');

    await page.getByTestId('chat-input').fill('占位问题一');
    await page.getByTestId('chat-send').click();
    await expect(page.getByText('问题解析失败，请更换问法或稍后再试')).toBeVisible();
    expect(capture.executeBodies).toHaveLength(0);
  });

  test('会话侧栏:切换会话按 chatId 拉历史,删除两步确认', async ({ page }) => {
    const capture = await installChatRoutes(page);
    await page.goto('/chat?agentId=1');

    // P7 批次一（2026-12-28）：同步下标断言与 axios ≥1.21 的请求派发时序存在竞速
    // （dev StrictMode 双跑 init 会产生第二次 chatId=11 的历史拉取，生产构建无此行为），
    // 改 poll 断言「某次拉取命中目标 chatId」，意图不变、不再依赖 axios 时序
    await expect.poll(() => capture.historyChatIds[0]).toContain('chatId=11');
    await page.getByTestId('chat-conversation-item').nth(1).click();
    await expect
      .poll(() => capture.historyChatIds.some((url) => url.includes('chatId=12')))
      .toBe(true);

    await page.getByTestId('chat-conversation-item').first().getByTestId('chat-conversation-delete').click();
    await page.getByTestId('chat-conversation-delete-confirm').click();
    await expect.poll(() => capture.deleteIds).toHaveLength(1);
    expect(capture.deleteIds[0]).toContain('chatId=11');
  });

  test('会话重命名:右键菜单→模态保存→updateChatName 体', async ({ page }) => {
    const capture = await installChatRoutes(page);
    await page.goto('/chat?agentId=1');

    await page.getByTestId('chat-conversation-item').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: '修改对话名称' }).click();
    await page.getByTestId('chat-rename-modal').getByLabel('对话名称').fill('占位新会话名');
    await page.getByTestId('chat-rename-save').click();
    // P7 批次一：同步断言改 poll（同会话侧栏例，消除 axios 派发时序竞速）
    await expect.poll(() => capture.renameBodies).toHaveLength(1);
    expect(capture.renameBodies[0]).toContain('chatName=');
    expect(capture.renameBodies[0]).toContain('chatId=11');
  });

  test('输入联想:/ 前缀助理快切零请求,普通输入触发 search', async ({ page }) => {
    const capture = await installChatRoutes(page);
    await page.goto('/chat?agentId=1');

    await page.getByTestId('chat-input').fill('/乙');
    await expect(page.getByTestId('chat-suggest')).toBeVisible();
    expect(capture.searchCalls).toBe(0);
    await page.getByTestId('chat-suggest').getByText('/占位助理乙').click();
    await expect(page.locator('.cu-chat-header-title')).toHaveText('占位助理乙');

    await page.getByTestId('chat-input').fill('占位普通问');
    await expect
      .poll(() => capture.searchCalls, { timeout: 5_000 })
      .toBeGreaterThanOrEqual(1);
  });
});

test.describe('P6-1 独立入口与对话测试', () => {
  test('/chat/external 回收 URL token 到 localStorage 并清地址栏', async ({ page }) => {
    await installChatRoutes(page);
    await page.goto('/chat/external?SUPERSONIC_TOKEN=token-占位&agentId=1');

    await expect(page.getByTestId('chat-root')).toBeVisible();
    const token = await page.evaluate(() => localStorage.getItem('SUPERSONIC_TOKEN'));
    expect(token).toBe('token-占位');
    await expect(page).not.toHaveURL(/SUPERSONIC_TOKEN/);
  });

  test('助理详情「对话测试」模态:单助理侧栏不渲染,关闭回收', async ({ page }) => {
    const capture = await installChatRoutes(page);
    // 助理详情页挂载期数据源——URL 以 features/agent/api.ts 为准(p3-1~p3-3 契约)
    await page.route('**/api/chat/model/getModelAppList', (route) =>
      route.fulfill({ json: envelope({}) }),
    );
    await page.route('**/api/chat/model/json', (route) => route.fulfill({ json: envelope([]) }));
    await page.route('**/api/chat/agent/getToolTypes', (route) =>
      route.fulfill({ json: envelope({}) }),
    );
    await page.route('**/api/chat/agent/versions*', (route) =>
      route.fulfill({ json: envelope([]) }),
    );
    await page.route('**/api/chat/conf/getDomainDataSetTree', (route) =>
      route.fulfill({ json: envelope([]) }),
    );
    await page.route('**/api/chat/plugin/query', (route) => route.fulfill({ json: envelope([]) }));
    await page.route('**/api/auth/user/getUserList', (route) => route.fulfill({ json: envelope([]) }));
    await page.route('**/api/auth/user/getOrganizationTree', (route) =>
      route.fulfill({ json: envelope([]) }),
    );
    await page.route('**/api/chat/memory/pageMemories', (route) =>
      route.fulfill({ json: envelope({ list: [], total: 0 }) }),
    );
    await page.goto('/agent/1');

    await page.getByTestId('agent-preview-chat-test').click();
    await expect(page.getByTestId('agent-chat-test-modal')).toBeVisible();
    await expect(page.getByTestId('chat-root')).toBeVisible();
    // 单助理:AgentList 不渲染(length>1 才显示)
    await expect(page.getByTestId('agent-chat-test-modal').getByTestId('chat-agent-list')).toHaveCount(0);
    await page.getByLabel('取消').click();
    await expect(page.getByTestId('agent-chat-test-modal')).toHaveCount(0);
    expect(capture.executeBodies).toHaveLength(0);
  });

});

// 移动端 UA 须独立 describe:chat.tsx 的 MOBILE 在模块加载期取 UA,iPhone UA 让
// /openapi 前缀与移动端布局真实生效(test.use 只作用于本作用域,不能溢出到兄弟用例)。
test.describe('P6-1 移动端入口', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });

  test('/chat/mobile 全屏无壳无历史按钮(移动 UA 走 /openapi 前缀)', async ({ page }) => {
    await installChatRoutes(page);
    await page.goto('/chat/mobile?agentId=1');

    await expect(page.getByTestId('chat-root')).toBeVisible();
    await expect(page.locator('.s2-shell-bar')).toHaveCount(0);
    await expect(page.getByTestId('chat-history-toggle')).toHaveCount(0);
    await expect(page.getByTestId('chat-agent-list')).toHaveCount(0);
    // 移动端前缀 /openapi:历史照常加载即证明 glob/前缀贯通
    await expect(page.getByText('占位历史结论一')).toBeVisible();
  });
});
