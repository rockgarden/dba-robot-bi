// 数据集全页编辑台 GWT 用例(p4a-2 任务包 §6 用例 1-8;深链 /model/dataset/:domainId/:datasetId)。
// API 用 page.route 拦截(LIFO 注册序:通配/根路径先注册,精确 mockDataSetDescription 最后注册
// 防被 /dataSet/* 吞);保存体断言=整对象防覆盖关键用例(alias/sensitiveLevel/ext/detail limit
// 原样透传)。红线:fixture 全占位串,零真实业务内容;断言只查请求体键集与结构,不含密钥。
import { expect, type Page, test } from '@playwright/test';
import { userListFixture } from '../src/mocks/agent-fixtures';
import type { DataSetRow, DomainRow, FieldItem, ModelLite } from '../src/features/domain/api';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

// 两域:甲(可编辑)/丙(只读,签字点 6 权限门控)。
const domainRowsFixture: DomainRow[] = [
  {
    id: 1,
    name: '占位域甲',
    bizName: 'placeholder_a',
    description: '占位描述甲',
    parentId: 0,
    isOpen: 1,
    admins: ['占位管理员甲'],
    adminOrgs: [],
    viewers: [],
    viewOrgs: [],
    hasEditPermission: true,
    hasModel: false,
  },
  {
    id: 3,
    name: '占位域丙',
    bizName: 'placeholder_c',
    description: '占位描述丙',
    parentId: 0,
    isOpen: 0,
    admins: [],
    adminOrgs: [],
    viewers: [],
    viewOrgs: [],
    hasEditPermission: false,
    hasModel: false,
  },
];

// 编辑回填基线行:alias/sensitiveLevel/ext(descModelSnapshots+otherExt)/detail limit 6666
// 与 aggregate 四键(RECENT/7/DAY/2000)并存——防覆盖断言的对照基线。
const dataSetDetailFixture: DataSetRow = {
  id: 31,
  domainId: 1,
  name: '占位数据集甲',
  bizName: 'ds_a',
  alias: '占位别名甲',
  description: '占位口径甲',
  status: 1,
  sensitiveLevel: 2,
  admins: ['jack'],
  createdBy: '占位人甲',
  createdAt: '2026-12-18 09:00:00',
  updatedBy: '占位人乙',
  updatedAt: '2026-12-22 09:00:00',
  dataSetDetail: {
    dataSetModelConfigs: [{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }],
    ext: { descModelSnapshots: { '11': '占位快照' }, otherExt: '保留' },
  },
  queryConfig: {
    detailTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'LAST', unit: 1, period: 'DAY' }, limit: 6666 },
    aggregateTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'RECENT', unit: 7, period: 'DAY' }, limit: 2000 },
  },
};

const modelsFixture: ModelLite[] = [
  { id: 11, name: '占位模型甲', description: '' },
  { id: 12, name: '占位模型乙', description: '' },
];

// 字段池:维度/指标 id 空间独立;ids 合并查询按 id 命中,modelId 过滤按模型。
const dimensionPool: FieldItem[] = [
  { id: 101, name: '占位维度甲', bizName: 'dim_a', modelId: 11 },
  { id: 102, name: '占位维度乙', bizName: 'dim_b', modelId: 11 },
  { id: 103, name: '占位维度丙', bizName: 'dim_c', modelId: 12 },
];
const metricPool: FieldItem[] = [
  { id: 201, name: '占位指标甲', bizName: 'metric_a', modelId: 11 },
  { id: 202, name: '占位指标乙', bizName: 'metric_b', modelId: 12 },
];

type Capture = {
  /** PUT /dataSet 整对象保存体。 */
  updates: Record<string, unknown>[];
  /** POST /dataSet 新建保存体。 */
  creates: Record<string, unknown>[];
  /** POST mockDataSetDescription 智能填充请求体。 */
  mockDescBodies: Record<string, unknown>[];
};

/** 有状态副本;注册序 LIFO:通配/根路径先注册(fallback 兜底),精确 mock 路由最后注册(优先命中)。 */
async function installDatasetEditorRoutes(page: Page): Promise<Capture> {
  const detail = JSON.parse(JSON.stringify(dataSetDetailFixture)) as DataSetRow;
  const created: DataSetRow[] = [];
  const domains = domainRowsFixture.map((row) => ({ ...row }));
  const capture: Capture = { updates: [], creates: [], mockDescBodies: [] };

  // ---- 数据集通配带尾段:GET /getDataSetList 列表(workspace 回跳用)、GET /{id} 详情 ----
  await page.route('**/api/semantic/dataSet/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fallback();
    }
    if (url.pathname.endsWith('/getDataSetList')) {
      const domainId = Number(url.searchParams.get('domainId'));
      return route.fulfill({ json: envelope([detail, ...created].filter((row) => row.domainId === domainId)) });
    }
    const id = Number(url.pathname.split('/').pop());
    const row = created.find((item) => item.id === id) ?? (detail.id === id ? detail : undefined);
    return route.fulfill({ json: envelope(row ?? null) });
  });

  // ---- 数据集根路径:PUT 整对象更新 / POST 新建(后注册优先于通配)----
  await page.route('**/api/semantic/dataSet', (route) => {
    const request = route.request();
    const method = request.method();
    if (method !== 'PUT' && method !== 'POST') {
      return route.fallback();
    }
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
    if (method === 'PUT') {
      capture.updates.push(body);
      if (body.id === detail.id) {
        Object.assign(detail, body);
      }
      return route.fulfill({ json: envelope(true) });
    }
    capture.creates.push(body);
    const row = { ...body, id: 32, createdBy: '占位人甲', updatedAt: '2026-12-27 10:00:00' } as DataSetRow;
    created.push(row);
    return route.fulfill({ json: envelope(row) });
  });

  // ---- 精确 mockDataSetDescription(最后注册;LIFO 最先命中,防被 /dataSet/* 通配吞)----
  await page.route('**/api/semantic/dataSet/mockDataSetDescription', (route) => {
    capture.mockDescBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({ json: envelope('占位智能描述') });
  });

  // ---- 关联模型与字段源 ----
  await page.route('**/api/semantic/model/getAllModelByDomainId*', (route) =>
    route.fulfill({ json: envelope(modelsFixture) }));
  const fieldList = (pool: FieldItem[], payload: unknown) => {
    const body = (payload ?? {}) as { modelId?: number; ids?: number[] };
    if (body.ids && body.ids.length > 0) {
      const ids = body.ids;
      return { list: pool.filter((item) => ids.includes(item.id ?? -1)) };
    }
    if (body.modelId != null) {
      return { list: pool.filter((item) => item.modelId === body.modelId) };
    }
    return { list: pool };
  };
  await page.route('**/api/semantic/dimension/queryDimension', (route) =>
    route.fulfill({ json: envelope(fieldList(dimensionPool, route.request().postDataJSON())) }));
  await page.route('**/api/semantic/metric/queryMetric', (route) =>
    route.fulfill({ json: envelope(fieldList(metricPool, route.request().postDataJSON())) }));

  // ---- 域权限解析 + 人员选择器 + 遥测 ----
  await page.route('**/api/semantic/domain/getDomainList', (route) =>
    route.fulfill({ json: envelope(domains) }));
  await page.route('**/api/auth/user/getUserList', (route) =>
    route.fulfill({ json: envelope(userListFixture) }));
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

test.describe('数据集编辑台 /model/dataset', () => {
  // 用例 1:编辑回填(基本信息/责任人/查询设置四键/已选字段 chips/meta)
  test('编辑回填', async ({ page }) => {
    await installDatasetEditorRoutes(page);
    await page.goto('/model/dataset/1/31');
    await expect(page.getByTestId('dse-title')).toHaveText('占位数据集甲');
    await expect(page.getByTestId('dse-name')).toHaveValue('占位数据集甲');
    await expect(page.getByTestId('dse-bizname')).toHaveValue('ds_a');
    await expect(page.getByTestId('dse-description')).toHaveValue('占位口径甲');
    // 责任人=admins 回填(共享 userListFixture 的占位账号)
    await expect(page.getByTestId('dse-owner').getByRole('checkbox', { name: 'Jack' })).toBeChecked();
    // 查询设置四键
    await expect(page.getByTestId('dse-time-mode')).toHaveValue('RECENT');
    await expect(page.getByTestId('dse-unit')).toHaveValue('7');
    await expect(page.getByTestId('dse-period')).toHaveValue('DAY');
    await expect(page.getByTestId('dse-limit')).toHaveValue('2000');
    // 已选字段:模型徽标+双栏右侧 chips 按名称回填
    await expect(page.getByTestId('dse-models')).toContainText('占位模型甲');
    await expect(page.getByTestId('dse-selected-list')).toContainText('占位维度甲');
    await expect(page.getByTestId('dse-selected-list')).toContainText('占位指标甲');
    // 基线未动:无 dirty 徽标、保存禁用;meta 创建人
    await expect(page.getByTestId('dse-dirty')).toHaveCount(0);
    await expect(page.getByTestId('dse-save')).toBeDisabled();
    await expect(page.getByTestId('dse-meta')).toContainText('创建人:占位人甲');
  });

  // 用例 2:保存恰键防覆盖(PUT 整对象=行基线 spread+可编辑键;alias/sensitiveLevel/ext/detail limit 原样)
  test('保存恰键防覆盖', async ({ page }) => {
    const capture = await installDatasetEditorRoutes(page);
    await page.goto('/model/dataset/1/31');
    await page.getByTestId('dse-name').fill('占位数据集甲改');
    await expect(page.getByTestId('dse-dirty')).toBeVisible();
    await page.getByTestId('dse-save').click();
    await expect.poll(() => capture.updates.at(-1)).toEqual({
      id: 31,
      domainId: 1,
      name: '占位数据集甲改',
      bizName: 'ds_a',
      alias: '占位别名甲',
      description: '占位口径甲',
      status: 1,
      sensitiveLevel: 2,
      admins: ['jack'],
      createdBy: '占位人甲',
      createdAt: '2026-12-18 09:00:00',
      updatedBy: '占位人乙',
      updatedAt: '2026-12-22 09:00:00',
      dataSetDetail: {
        dataSetModelConfigs: [{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }],
        ext: { descModelSnapshots: { '11': '占位快照' }, otherExt: '保留', manualDescription: false },
      },
      queryConfig: {
        detailTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'LAST', unit: 1, period: 'DAY' }, limit: 6666 },
        aggregateTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'RECENT', unit: 7, period: 'DAY' }, limit: 2000 },
      },
    });
    // 保存后 refetch:草稿=新基线,dirty 消失、标题刷新
    await expect(page.getByTestId('dse-title')).toHaveText('占位数据集甲改');
    await expect(page.getByTestId('dse-dirty')).toHaveCount(0);
  });

  // 用例 3:新建 create 模式(保存体恰键无 id;成功 replace 跳 /:newId 转编辑回填)
  test('新建保存后 replace 跳转', async ({ page }) => {
    const capture = await installDatasetEditorRoutes(page);
    await page.goto('/model/dataset/1/new');
    await expect(page.getByTestId('dse-title')).toHaveText('创建数据集');
    // 空草稿=基线:无 dirty、保存禁用
    await expect(page.getByTestId('dse-save')).toBeDisabled();
    await page.getByTestId('dse-name').fill('占位数据集新');
    await page.getByTestId('dse-bizname').fill('ds_new');
    await expect(page.getByTestId('dse-save')).toBeEnabled();
    await page.getByTestId('dse-save').click();
    await expect.poll(() => capture.creates.at(-1)).toEqual({
      domainId: 1,
      name: '占位数据集新',
      bizName: 'ds_new',
      description: '',
      admins: [],
      dataSetDetail: { ext: { manualDescription: false }, dataSetModelConfigs: [] },
      queryConfig: {
        aggregateTypeDefaultConfig: {
          timeDefaultConfig: { timeMode: 'RECENT', unit: 7, period: 'DAY' },
          limit: 2000,
        },
      },
    });
    // replace 跳 /:newId 转编辑模式,详情回填新行
    await expect.poll(() => page.url()).toContain('/model/dataset/1/32');
    await expect(page.getByTestId('dse-title')).toHaveText('占位数据集新');
    await expect(page.getByTestId('dse-save')).toBeDisabled();
  });

  // 用例 4:智能填充(请求体恰四键;回填描述)+描述锁定(禁用智能填充)
  test('智能填充与描述锁定', async ({ page }) => {
    const capture = await installDatasetEditorRoutes(page);
    await page.goto('/model/dataset/1/31');
    await expect(page.getByTestId('dse-ai-fill')).toBeEnabled();
    await page.getByTestId('dse-ai-fill').click();
    // 生成文本回填描述
    await expect(page.getByTestId('dse-description')).toHaveValue('占位智能描述');
    await expect.poll(() => capture.mockDescBodies.at(-1)).toEqual({
      name: '占位数据集甲',
      bizName: 'ds_a',
      description: '占位口径甲',
      dataSetDetail: { dataSetModelConfigs: [{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }] },
    });
    expect(capture.updates).toHaveLength(0);
    // 锁定:提示出现+智能填充禁用+描述不被清空
    await page.getByTestId('dse-lock').click();
    await expect(page.getByTestId('dse-page')).toContainText('已锁定,智能填充不会覆盖当前描述');
    await expect(page.getByTestId('dse-ai-fill')).toBeDisabled();
    await expect(page.getByTestId('dse-description')).toHaveValue('占位智能描述');
  });

  // 用例 5:查询设置 CURRENT 联动(隐藏跨度+单位仅月/年)与保存体四键
  test('查询设置 CURRENT 联动', async ({ page }) => {
    const capture = await installDatasetEditorRoutes(page);
    await page.goto('/model/dataset/1/31');
    await expect(page.getByTestId('dse-unit')).toBeVisible();
    await page.getByTestId('dse-time-mode').selectOption('CURRENT');
    // CURRENT(本):跨度输入隐藏,单位仅月/年
    await expect(page.getByTestId('dse-unit')).toHaveCount(0);
    const period = page.getByTestId('dse-period');
    await expect(period.locator('option')).toHaveCount(2);
    await expect(period.locator('option')).toHaveText(['月', '年']);
    await period.selectOption('MONTH');
    await page.getByTestId('dse-limit').fill('500');
    await page.getByTestId('dse-save').click();
    // 四键写入 aggregateTypeDefaultConfig;隐藏的 unit 保留基线 7;detail limit 6666 不受影响
    await expect.poll(() => capture.updates.at(-1)).toMatchObject({
      queryConfig: {
        detailTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'LAST', unit: 1, period: 'DAY' }, limit: 6666 },
        aggregateTypeDefaultConfig: {
          timeDefaultConfig: { timeMode: 'CURRENT', unit: 7, period: 'MONTH' },
          limit: 500,
        },
      },
    });
  });

  // 用例 6:字段选择(按模型切换双栏勾选/搜索过滤/chip 移除/跨模型建组)
  test('字段选择双栏与跨模型', async ({ page }) => {
    await installDatasetEditorRoutes(page);
    await page.goto('/model/dataset/1/31');
    // 默认首模型 11:列表仅该模型字段;已选 chips 回填
    await expect(page.getByTestId('dse-model-select')).toHaveValue('11');
    await expect(page.getByTestId('dse-field-check-dimension-101')).toBeChecked();
    await expect(page.getByTestId('dse-field-check-dimension-102')).not.toBeChecked();
    await expect(page.getByTestId('dse-field-check-metric-201')).toBeChecked();

    // 勾选 102 → chip 入选;取消 101 → chip 移除(组仍留:metrics 非空)
    await page.getByTestId('dse-field-check-dimension-102').check();
    await expect(page.getByTestId('dse-selected-list')).toContainText('占位维度乙');
    await page.getByTestId('dse-field-check-dimension-101').uncheck();
    await expect(page.getByTestId('dse-selected-list')).not.toContainText('占位维度甲');
    await expect(page.getByTestId('dse-models')).toContainText('占位模型甲');

    // 字段搜索:name 命中过滤,未命中指标分组空
    await page.getByTestId('dse-field-search').fill('占位维度乙');
    await expect(page.getByTestId('dse-field-check-dimension-102')).toBeVisible();
    await expect(page.getByTestId('dse-field-check-dimension-101')).toHaveCount(0);
    await expect(page.getByTestId('dse-field-check-metric-201')).toHaveCount(0);
    await page.getByTestId('dse-field-search').fill('');

    // 切换模型 12:列表换源;勾选指标 202 → 新模型组徽标+chip
    await page.getByTestId('dse-model-select').selectOption('12');
    await expect(page.getByTestId('dse-field-check-dimension-101')).toHaveCount(0);
    await expect(page.getByTestId('dse-field-check-dimension-103')).toBeVisible();
    await page.getByTestId('dse-field-check-metric-202').check();
    await expect(page.getByTestId('dse-models')).toContainText('占位模型乙');
    await expect(page.getByTestId('dse-selected-list')).toContainText('占位指标乙');

    // chip × 移除跨模型字段
    await page.getByTestId('dse-selected-remove-metric-201').click();
    await expect(page.getByTestId('dse-selected-list')).not.toContainText('占位指标甲');
    await expect(page.getByTestId('dse-selected-list')).toContainText('占位指标乙');
  });

  // 用例 7:权限门控(只读域全表单禁用/保存不渲染/chip 移除隐藏)+坏链守卫
  test('权限门控与坏链', async ({ page }) => {
    await installDatasetEditorRoutes(page);
    await page.goto('/model/dataset/3/31');
    await expect(page.getByTestId('dse-title')).toHaveText('占位数据集甲');
    await expect(page.getByTestId('dse-page')).toContainText('当前主题域无编辑权限,仅可查看');
    await expect(page.getByTestId('dse-save')).toHaveCount(0);
    await expect(page.getByTestId('dse-name')).toBeDisabled();
    await expect(page.getByTestId('dse-ai-fill')).toBeDisabled();
    await expect(page.getByTestId('dse-field-check-dimension-101')).toBeDisabled();
    await expect(page.getByTestId('dse-selected-remove-metric-201')).toHaveCount(0);

    // 坏链:非数 datasetId → 链接无效
    await page.goto('/model/dataset/abc/xyz');
    await expect(page.getByTestId('dse-page')).toContainText('链接无效');
  });

  // 用例 8:离开守卫(未改直达/改后弹层:留下留原页、离开丢弃且不发保存)
  test('离开守卫', async ({ page }) => {
    const capture = await installDatasetEditorRoutes(page);
    await page.goto('/model/dataset/1/31');
    await expect(page.getByTestId('dse-name')).toHaveValue('占位数据集甲');
    // 未修改:返回直达工作台,无弹层
    await page.getByTestId('dse-back').click();
    await expect.poll(() => page.url()).toContain('/model?domainId=1&tab=overview');

    await page.goto('/model/dataset/1/31');
    await page.getByTestId('dse-name').fill('占位数据集甲改');
    await expect(page.getByTestId('dse-dirty')).toBeVisible();
    // 返回→弹层;留下不离开
    await page.getByTestId('dse-back').click();
    await expect(page.getByTestId('dse-leave-modal')).toBeVisible();
    await page.getByTestId('dse-leave-stay').click();
    await expect(page.getByTestId('dse-leave-modal')).toHaveCount(0);
    await expect(page.getByTestId('dse-name')).toHaveValue('占位数据集甲改');
    // 再返回→离开丢弃:回工作台且零保存请求
    await page.getByTestId('dse-back').click();
    await page.getByTestId('dse-leave-discard').click();
    await expect.poll(() => page.url()).toContain('/model?domainId=1&tab=overview');
    await expect(page.getByTestId('dataset-tab')).toBeVisible();
    expect(capture.updates).toHaveLength(0);
  });
});
