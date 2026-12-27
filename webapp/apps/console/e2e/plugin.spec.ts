// 插件管理 GWT 用例(p3-4 §6 用例 1-7;单测覆盖同一状态机,此处验真实浏览器渲染链路)。
// API 用 page.route 拦截(LIFO 注册序),fixture 与 src/mocks 共用数据集树;
// 红线:fixture/config/parseModeConfig 全占位串零真实 url;断言只查请求体键集与结构,
// 不含密钥;有状态副本按后端语义模拟(name 升序/id 自增/dataSet 逗号串 like/pattern OR)。
import { expect, type Page, test } from '@playwright/test';
import { dataSetTreeFixture } from '../src/mocks/agent-fixtures';
import type { PluginRow } from '../src/features/plugin/api';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

/** 三行覆盖:WEB_SERVICE+SEMANTIC 参数行 / WEB_PAGE+默认绑定 / 历史 NL2SQL_LLM 只读透传。 */
const pluginRowsFixture: PluginRow[] = [
  {
    id: 7,
    name: '占位插件A',
    type: 'WEB_SERVICE',
    parseMode: 'FUNCTION_CALL',
    pattern: '占位函数描述A',
    dataSetList: [11],
    config: JSON.stringify({
      url: 'https://plugin-a.example.test/v1',
      paramOptions: [{ paramType: 'SEMANTIC', key: '占位维度参数', dataSetId: 11, elementId: '21' }],
    }),
    parseModeConfig: JSON.stringify({ name: '占位函数A', description: '占位函数描述A', examples: ['占位示例A1'] }),
    updatedBy: '占位人甲',
    updatedAt: '2026-12-20 10:00:00',
  },
  {
    id: 8,
    name: '占位插件B',
    type: 'WEB_PAGE',
    parseMode: 'EMBEDDING_RECALL',
    pattern: '占位函数描述B',
    dataSetList: [-1],
    config: JSON.stringify({ url: 'https://plugin-b.example.test/page', paramOptions: [] }),
    parseModeConfig: JSON.stringify({ name: '', description: '', examples: [] }),
    updatedBy: '占位人乙',
    updatedAt: '2026-12-21 11:30:00',
  },
  {
    id: 9,
    name: '占位历史插件',
    type: 'NL2SQL_LLM',
    parseMode: 'EMBEDDING_RECALL',
    pattern: '占位历史描述',
    dataSetList: [12],
    config: JSON.stringify({ url: 'https://legacy.example.test/api', paramOptions: [] }),
    parseModeConfig: '',
    updatedBy: '占位人丙',
    updatedAt: '2026-11-01 09:00:00',
  },
];

const dataSetSchemaFixture = {
  dimensions: [
    { id: 21, name: '占位维度一', bizName: 'dim_one' },
    { id: 22, name: '占位维度二', bizName: 'dim_two' },
  ],
};

type Capture = {
  queryBodies: Record<string, string>[];
  saveBodies: { method: string; body: Record<string, unknown> }[];
};

/** 与后端 PluginServiceImpl.query 同语义的有状态副本;记录请求体供契约断言。 */
async function installPluginRoutes(page: Page, seed: PluginRow[] = pluginRowsFixture): Promise<Capture> {
  const rows = seed.map((row) => ({ ...row }));
  const capture: Capture = { queryBodies: [], saveBodies: [] };
  // 最低优先级:DELETE /api/chat/plugin/:id(通配含 /query,非 DELETE 一律 fallback)
  await page.route('**/api/chat/plugin/*', (route) => {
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
  await page.route('**/api/chat/plugin/query', async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<string, string>;
    capture.queryBodies.push(body);
    const { type = '', parseMode = '', name = '', pattern = '', dataSet = '' } = body;
    let list = rows.slice();
    if (type) {
      list = list.filter((row) => row.type === type);
    }
    if (parseMode) {
      list = list.filter((row) => row.parseMode === parseMode);
    }
    // name like 由 pattern 的 OR 语义覆盖之外单独支持(PluginServiceImpl name like)
    if (name) {
      list = list.filter((row) => (row.name ?? '').includes(name));
    }
    if (pattern) {
      // 后端 pattern 筛选 = pattern OR name 双搜(内存二次过滤,PluginServiceImpl:113-119)
      list = list.filter(
        (row) => (row.pattern ?? '').includes(pattern) || (row.name ?? '').includes(pattern),
      );
    }
    if (dataSet) {
      list = list.filter((row) => (row.dataSetList ?? []).join(',').includes(dataSet));
    }
    list.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
    return route.fulfill({ json: envelope(list) });
  });
  await page.route('**/api/chat/plugin', async (route) => {
    const method = route.request().method();
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    capture.saveBodies.push({ method, body });
    if (method === 'POST') {
      const id = Math.max(0, ...rows.map((row) => row.id ?? 0)) + 1;
      rows.push({ ...body, id } as unknown as PluginRow);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'PUT') {
      const index = rows.findIndex((row) => row.id === body.id);
      if (index >= 0) {
        rows[index] = body as unknown as PluginRow;
      }
      return route.fulfill({ json: envelope(true) });
    }
    return route.fallback();
  });
  await page.route('**/api/chat/conf/getDomainDataSetTree', (route) =>
    route.fulfill({ json: envelope(dataSetTreeFixture) }),
  );
  await page.route('**/api/chat/conf/getDataSetSchema/*', (route) =>
    route.fulfill({ json: envelope(dataSetSchemaFixture) }),
  );
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

test.describe('插件管理 /plugin', () => {
  // 用例 1:列表渲染+四筛选(请求体恰键;不发旧版 model 死参)
  test('列表渲染与四筛选', async ({ page }) => {
    const { queryBodies } = await installPluginRoutes(page);
    await page.goto('/plugin');
    await expect(page.getByTestId('plugin-count')).toHaveText('共 3 个插件');
    await expect(page.getByTestId('plugin-row-7')).toBeVisible();
    await expect(page.getByTestId('plugin-row-9')).toContainText('NL2SQL_LLM');
    await expect(page.getByTestId('plugin-row-9')).toContainText('历史类型');
    // 首载请求体为空对象
    await expect.poll(() => queryBodies.length).toBeGreaterThanOrEqual(1);
    expect(queryBodies[0]).toEqual({});

    // 搜索词发 pattern(OR 双搜);不发 model 死参
    await page.getByLabel('搜索插件名称、函数描述').fill('占位插件A');
    await expect.poll(() => queryBodies.at(-1)).toMatchObject({ pattern: '占位插件A' });
    await expect(page.getByTestId('plugin-row-7')).toBeVisible();
    await expect(page.getByTestId('plugin-row-8')).toHaveCount(0);
    await page.getByLabel('搜索插件名称、函数描述').fill('');

    // 类型/解析模式/数据集三下拉
    await page.getByLabel('插件类型').selectOption('WEB_PAGE');
    await expect.poll(() => queryBodies.at(-1)).toMatchObject({ type: 'WEB_PAGE' });
    await expect(page.getByTestId('plugin-row-8')).toBeVisible();
    await page.getByLabel('插件类型').selectOption('');

    await page.getByLabel('解析模式').selectOption('EMBEDDING_RECALL');
    await expect.poll(() => queryBodies.at(-1)).toMatchObject({ parseMode: 'EMBEDDING_RECALL' });
    await page.getByLabel('解析模式').selectOption('');

    await page.getByLabel('数据集').selectOption('11');
    await expect.poll(() => queryBodies.at(-1)).toMatchObject({ dataSet: '11' });
    await expect(page.getByTestId('plugin-row-7')).toBeVisible();
    await page.getByLabel('数据集').selectOption('');
    expect(queryBodies.every((body) => !('model' in body))).toBe(true);
  });

  // 用例 2:编辑台回填与 SEMANTIC 维度联动
  test('编辑台回填与维度联动', async ({ page }) => {
    await installPluginRoutes(page);
    await page.goto('/plugin');
    await page.getByTestId('plugin-row-7').click();
    const editor = page.getByTestId('plugin-editor');
    await expect(editor).toBeVisible();
    await expect(editor).toContainText('编辑插件');
    await expect(page.getByTestId('plugin-name-input')).toHaveValue('占位插件A');
    await expect(page.getByTestId('plugin-url-input')).toHaveValue('https://plugin-a.example.test/v1');
    await expect(page.getByTestId('plugin-example-row-0').locator('input')).toHaveValue('占位示例A1');
    // SEMANTIC 参数行:数据集=已绑定销售数据集(11),维度经 getDataSetSchema 联动
    await expect(page.getByLabel('数据集 1')).toHaveValue('11');
    await expect(page.getByLabel('维度 1')).toContainText('占位维度一');
    // 历史行载入只读态
    await page.getByTestId('plugin-row-9').click();
    await expect(editor).toContainText('历史类型');
    await expect(page.getByTestId('plugin-name-input')).toBeDisabled();
    await expect(page.getByTestId('plugin-save')).toHaveCount(0);
  });

  // 用例 3:新建保存体恰键(config 白名单+FORWARD height;parseModeConfig 三键无 parameters)
  test('新建保存体契约', async ({ page }) => {
    const { saveBodies } = await installPluginRoutes(page);
    await page.goto('/plugin');
    await page.getByTestId('plugin-new').click();
    const editor = page.getByTestId('plugin-editor');
    await expect(editor).toContainText('新建插件');
    await page.getByTestId('plugin-name-input').fill('占位新插件');
    await page.getByTestId('plugin-url-input').fill('https://new.example.test/x ');
    await page.getByTestId('plugin-example-add').click();
    await page.getByTestId('plugin-example-row-0').locator('input').fill(' 占位新示例 ');
    await page.getByTestId('plugin-param-add').click();
    await page.getByTestId('plugin-param-row-0').locator('input').first().fill('p1');
    await page.getByTestId('plugin-param-row-0').locator('input').nth(1).fill('v1');
    await page.getByLabel('高度').fill('480');
    await page.getByTestId('plugin-save').click();

    await expect.poll(() => saveBodies.length).toBeGreaterThanOrEqual(1);
    const posted = saveBodies.find((item) => item.method === 'POST');
    expect(posted).toBeTruthy();
    const body = posted!.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      ['config', 'dataSetList', 'name', 'parseMode', 'parseModeConfig', 'pattern', 'type'].sort(),
    );
    expect('id' in body).toBe(false);
    expect(body.name).toBe('占位新插件');
    const config = JSON.parse(body.config as string) as Record<string, unknown>;
    expect(Object.keys(config).sort()).toEqual(['paramOptions', 'url'].sort());
    expect(config.url).toBe('https://new.example.test/x');
    expect(config.paramOptions).toEqual([
      { paramType: 'CUSTOM', key: 'p1', value: 'v1' },
      { paramType: 'FORWARD', key: 'height', value: 480 },
    ]);
    const parseModeConfig = JSON.parse(body.parseModeConfig as string) as Record<string, unknown>;
    expect(Object.keys(parseModeConfig).sort()).toEqual(['description', 'examples', 'name'].sort());
    expect(parseModeConfig.examples).toEqual(['占位新示例']);
    expect('parameters' in parseModeConfig).toBe(false);
    // 保存后回选择态,列表刷新出现新行
    await expect(page.getByTestId('plugin-editor')).toContainText('点击左侧列表行');
    await expect(page.getByText('占位新插件')).toBeVisible();
  });

  // 用例 4:编辑保存+重置
  test('编辑保存与重置', async ({ page }) => {
    const { saveBodies } = await installPluginRoutes(page);
    await page.goto('/plugin');
    await page.getByTestId('plugin-row-7').click();
    // 重置恢复列表现值
    await page.getByTestId('plugin-name-input').fill('占位插件A改');
    await page.getByTestId('plugin-reset').click();
    await expect(page.getByTestId('plugin-name-input')).toHaveValue('占位插件A');
    // 保存 → PUT 带 id;列表刷新反映变更
    await page.getByTestId('plugin-name-input').fill('占位插件A改');
    await page.getByTestId('plugin-save').click();
    await expect.poll(() => saveBodies.some((item) => item.method === 'PUT')).toBe(true);
    const put = saveBodies.find((item) => item.method === 'PUT')!;
    expect(put.body.id).toBe(7);
    expect(put.body.name).toBe('占位插件A改');
    await expect(page.getByTestId('plugin-row-7')).toContainText('占位插件A改');
  });

  // 用例 5:删除两步(行内+编辑台两入口)
  test('删除两步确认', async ({ page }) => {
    await installPluginRoutes(page);
    await page.goto('/plugin');
    await page.getByTestId('plugin-row-8').getByRole('button', { name: '删除' }).click();
    const modal = page.getByTestId('plugin-delete-modal');
    await expect(modal).toBeVisible();
    // 取消不删除
    await page.getByTestId('plugin-delete-cancel').click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByTestId('plugin-row-8')).toBeVisible();
    // 确认删除 → 行消失+计数刷新
    await page.getByTestId('plugin-row-8').getByRole('button', { name: '删除' }).click();
    await page.getByTestId('plugin-delete-confirm').click();
    await expect(page.getByTestId('plugin-row-8')).toHaveCount(0);
    await expect(page.getByTestId('plugin-count')).toHaveText('共 2 个插件');
    // 编辑台头部删除入口走同一确认弹层
    await page.getByTestId('plugin-row-7').click();
    await page.getByTestId('plugin-editor-delete').click();
    await expect(modal).toBeVisible();
    await page.getByTestId('plugin-delete-cancel').click();
    await expect(page.getByTestId('plugin-row-7')).toBeVisible();
  });

  // 用例 6:列表空态
  test('列表空态', async ({ page }) => {
    await installPluginRoutes(page, []);
    await page.goto('/plugin');
    await expect(page.getByTestId('plugin-empty')).toHaveText('暂无插件,点击「新建插件」开始配置');
    await expect(page.getByTestId('plugin-count')).toHaveText('共 0 个插件');
    await expect(page.getByTestId('plugin-editor')).toContainText('点击左侧列表行');
  });

  // 用例 7:筛选无结果空态
  test('筛选无结果空态', async ({ page }) => {
    await installPluginRoutes(page);
    await page.goto('/plugin');
    await page.getByLabel('搜索插件名称、函数描述').fill('不匹配词');
    await expect(page.getByTestId('plugin-empty')).toHaveText('无匹配插件');
  });
});
