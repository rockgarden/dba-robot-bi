// 语义建模·模型目录与向导 GWT 用例(p4b-1 任务包 §6 用例 1-10)。
// API 用 page.route 拦截(LIFO:grouped handler 内按方法/尾段分发;glob ** 段跨 /,
// 覆盖 getModelList/{domainId} 两段尾)。红线:fixture 全占位串零真实业务内容;
// 断言只查请求体键集与结构;AI 真端点(smartFillFields/mockModelDescription)mock 返回
// 占位串,e2e 不触真 LLM;画布为 canvas 渲染,节点级断言不可行——只断言容器与入口。
import { expect, type Page, test } from '@playwright/test';
import type { ModelRelaRow, ModelRow } from '../src/features/model/api';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

const modelRowsFixture: ModelRow[] = [
  {
    id: 11,
    name: '占位模型甲',
    bizName: 'placeholder_model_a',
    description: '占位描述甲',
    status: 1,
    domainId: 1,
    databaseId: 9,
    createdBy: '占位人甲',
    updatedAt: '2026-12-20T10:00:00',
    modelDetail: {
      queryType: 'table_query',
      tableQuery: 'db_x.tbl_a',
      fields: [
        { fieldName: 'field_alpha', dataType: 'VARCHAR', type: 'categorical', isCreateDimension: 1, isCreateMetric: 0 },
        { fieldName: 'field_price', dataType: 'DECIMAL', type: 'measures', agg: 'sum', isCreateDimension: 0, isCreateMetric: 1 },
        { fieldName: 'field_day', dataType: 'DATE', type: 'time', dateFormat: 'yyyy-MM-dd', timeGranularity: 'day', isCreateDimension: 1, isCreateMetric: 0 },
      ],
      identifiers: [{ bizName: 'uid_key', name: '占位标识甲', type: 'primary' }],
    },
  },
  {
    id: 12,
    name: '占位模型乙',
    bizName: 'placeholder_model_b',
    description: '',
    status: 2,
    domainId: 1,
    databaseId: 9,
    createdBy: '占位人乙',
    updatedAt: '2026-12-21T11:30:00',
    modelDetail: {
      queryType: 'sql_query',
      sqlQuery: 'select 1 as col_one',
      fields: [
        { fieldName: 'field_alpha', dataType: 'VARCHAR', type: 'categorical', isCreateDimension: 1, isCreateMetric: 0 },
        { fieldName: 'field_beta', dataType: 'INT', type: 'measures', agg: 'sum', isCreateDimension: 0, isCreateMetric: 1 },
      ],
      identifiers: [{ bizName: 'user_key', name: '占位标识乙', type: 'primary' }],
    },
  },
];

// 只读域(域丙)的模型行:可见但无操作入口(hasEditPermission=false 由域列表提供)。
const readonlyModelRow: ModelRow = {
  id: 31,
  name: '占位模型丙',
  bizName: 'placeholder_model_c',
  status: 1,
  domainId: 3,
  databaseId: 9,
  createdBy: '占位人丙',
  updatedAt: '2026-12-22T09:00:00',
  modelDetail: { queryType: 'table_query', tableQuery: 'db_x.tbl_c', fields: [], identifiers: [] },
};

const relaRowsFixture: ModelRelaRow[] = [
  {
    id: 8,
    domainId: 1,
    fromModelId: 11,
    toModelId: 12,
    joinType: 'left join',
    joinConditions: [{ leftField: 'uid_key', rightField: 'user_key', operator: '=' }],
  },
];

const tableColumnsFixture = [
  { nameEn: 'field_alpha', type: 'VARCHAR' },
  { nameEn: 'field_price', type: 'DECIMAL' },
  { nameEn: 'field_day', type: 'DATE' },
];

type Capture = {
  createBodies: Record<string, unknown>[];
  updateBodies: Record<string, unknown>[];
  statusBodies: Record<string, unknown>[];
  deleteIds: number[];
  smartFillBodies: Record<string, unknown>[];
  preflightBodies: Record<string, unknown>[];
  runSqlBodies: Record<string, unknown>[];
  relaSaves: Record<string, unknown>[];
  relaSaveMethods: string[];
  relaDeleteIds: number[];
};

/** 模型域有状态副本;单 handler 按方法+尾段分发(** 跨段),modelRela 根路径另注册。 */
async function installModelRoutes(page: Page): Promise<Capture> {
  const models = modelRowsFixture.map((row) => structuredClone(row)) as ModelRow[];
  models.push(structuredClone(readonlyModelRow));
  const relas = relaRowsFixture.map((row) => ({ ...row }));
  const capture: Capture = {
    createBodies: [],
    updateBodies: [],
    statusBodies: [],
    deleteIds: [],
    smartFillBodies: [],
    preflightBodies: [],
    runSqlBodies: [],
    relaSaves: [],
    relaSaveMethods: [],
    relaDeleteIds: [],
  };

  await page.route('**/api/semantic/model/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();

    if (method === 'GET' && /\/getModelList\/\d+$/.test(pathname)) {
      const domainId = Number(pathname.split('/').pop());
      return route.fulfill({ json: envelope(models.filter((row) => row.domainId === domainId)) });
    }
    if (method === 'GET' && /\/getModel\/\d+$/.test(pathname)) {
      const id = Number(pathname.split('/').pop());
      const row = models.find((item) => item.id === id);
      return row
        ? route.fulfill({ json: envelope(row) })
        : route.fulfill({ json: envelope(null, 404, 'not found') });
    }
    if (method === 'POST' && pathname.endsWith('/createModel')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.createBodies.push(body);
      const id = Math.max(0, ...models.map((row) => row.id ?? 0)) + 1;
      models.push({ ...body, id, status: 1, domainId: body.domainId ?? 1 } as unknown as ModelRow);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/updateModel')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.updateBodies.push(body);
      const index = models.findIndex((row) => row.id === body.id);
      if (index >= 0) {
        models[index] = { ...models[index], ...body } as unknown as ModelRow;
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchUpdateStatus')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.statusBodies.push(body);
      for (const id of (body.ids ?? []) as number[]) {
        const index = models.findIndex((row) => row.id === id);
        if (index >= 0) {
          models[index] = { ...models[index], status: body.status } as unknown as ModelRow;
        }
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'DELETE' && /\/deleteModel\/\d+$/.test(pathname)) {
      const id = Number(pathname.split('/').pop());
      capture.deleteIds.push(id);
      const index = models.findIndex((row) => row.id === id);
      if (index >= 0) {
        models.splice(index, 1);
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/smartFillFields')) {
      capture.smartFillBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({
        json: envelope({ fields: [{ bizName: 'field_alpha', name: '占位字段名甲', rawComment: '占位注释' }] }),
      });
    }
    if (method === 'POST' && pathname.endsWith('/mockModelDescription')) {
      return route.fulfill({ json: envelope('占位生成描述') });
    }
    if (method === 'POST' && pathname.endsWith('/getUnAvailableItem')) {
      capture.preflightBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({
        json: envelope({ metricResps: [{ id: 5, name: '指标占位甲' }], dimensionResps: [] }),
      });
    }
    return route.fallback();
  });

  await page.route('**/api/semantic/modelRela/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname.endsWith('/list')) {
      const domainId = Number(url.searchParams.get('domainId'));
      return route.fulfill({ json: envelope(relas.filter((row) => row.domainId === domainId)) });
    }
    if (request.method() === 'DELETE') {
      const id = Number(url.pathname.split('/').pop());
      capture.relaDeleteIds.push(id);
      const index = relas.findIndex((row) => row.id === id);
      if (index >= 0) {
        relas.splice(index, 1);
      }
      return route.fulfill({ json: envelope(true) });
    }
    return route.fallback();
  });
  await page.route('**/api/semantic/modelRela', (route) => {
    const request = route.request();
    const method = request.method();
    if (method !== 'POST' && method !== 'PUT') {
      return route.fallback();
    }
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
    capture.relaSaves.push(body);
    capture.relaSaveMethods.push(method);
    if (body.id != null) {
      const index = relas.findIndex((row) => row.id === body.id);
      if (index >= 0) {
        relas[index] = body as unknown as ModelRelaRow;
      }
    } else {
      relas.push({ ...body, id: Math.max(0, ...relas.map((row) => row.id ?? 0)) + 1 } as unknown as ModelRelaRow);
    }
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/semantic/viewInfo/**', (route) => {
    const url = new URL(route.request().url());
    if (/\/getDomainSchemaRela\/\d+$/.test(url.pathname)) {
      const domainId = Number(url.pathname.split('/').pop());
      const items = models
        .filter((row) => row.domainId === domainId && row.id !== 31)
        .map((row, index) => ({
          model: { id: row.id, name: row.name },
          dimensions: [{ id: index + 1, name: `维度占位${index + 1}` }],
          metrics: [{ id: index + 21, name: `指标占位${index + 1}` }],
        }));
      return route.fulfill({ json: envelope(items) });
    }
    return route.fulfill({ json: envelope([]) });
  });

  await page.route('**/api/semantic/database/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    if (request.method() === 'POST' && pathname.endsWith('/executeSql')) {
      capture.runSqlBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({
        json: envelope({
          columns: [
            { nameEn: 'col_one', type: 'INT', name: '列占位一' },
            { nameEn: 'col_two', type: 'VARCHAR', name: '列占位二' },
          ],
          resultList: [],
          sql: 'select 1',
        }),
      });
    }
    if (request.method() === 'GET' && pathname.endsWith('/getDatabaseList')) {
      return route.fulfill({ json: envelope([{ id: 9, name: '占位库甲' }]) });
    }
    if (request.method() === 'GET' && pathname.endsWith('/getCatalogs')) {
      return route.fulfill({ json: envelope(['cat_x']) });
    }
    if (request.method() === 'GET' && pathname.endsWith('/getDbNames')) {
      return route.fulfill({ json: envelope(['db_x']) });
    }
    if (request.method() === 'GET' && pathname.endsWith('/getTables')) {
      return route.fulfill({ json: envelope(['tbl_a']) });
    }
    if (request.method() === 'GET' && pathname.endsWith('/getColumnsByName')) {
      return route.fulfill({ json: envelope(tableColumnsFixture) });
    }
    return route.fallback();
  });

  // p4b-3:维度页签已转正——详情页切 dimension 页签会真实挂载 DimensionListTab,
  // 补一条分页 mock(占位串 fixture),供用例 9 断言真实页签渲染。
  await page.route('**/api/semantic/dimension/queryDimension', (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    return route.fulfill({
      json: envelope({
        list: [
          {
            id: 51,
            name: '占位维度甲',
            bizName: 'dim_placeholder_a',
            description: '占位描述',
            sensitiveLevel: 0,
            status: 1,
            alias: '',
            type: 'categorical',
            expr: 'field_alpha',
            modelId: 11,
            domainId: 1,
          },
        ],
        pageSize: 20,
        pageNum: 1,
        total: 1,
      }),
    });
  });

  await page.route('**/api/semantic/domain/getDomainList', (route) =>
    route.fulfill({
      json: envelope([
        { id: 1, name: '占位域甲', bizName: 'placeholder_a', parentId: 0, hasEditPermission: true },
        { id: 3, name: '占位域丙', bizName: 'placeholder_c', parentId: 0, hasEditPermission: false },
      ]),
    }),
  );
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

async function openModelTab(page: Page, domainId: number) {
  await page.goto(`/model?domainId=${domainId}&tab=modelManage`);
  await expect(page.getByTestId('model-tab')).toBeVisible();
  await expect(page.getByTestId('model-row-11')).toBeVisible();
}

test.describe('语义建模 /model 模型管理', () => {
  // 用例 1:列表渲染与搜索;只读域无操作入口
  test('列表渲染与搜索与只读域', async ({ page }) => {
    await installModelRoutes(page);
    await openModelTab(page, 1);
    await expect(page.getByTestId('model-row-11')).toContainText('占位模型甲');
    await expect(page.getByTestId('model-row-12')).toContainText('占位模型乙');
    await expect(page.getByTestId('model-row-11')).toContainText('已启用');
    await expect(page.getByTestId('model-row-12')).toContainText('已停用');

    await page.getByTestId('model-search').fill('占位模型甲');
    await expect(page.getByTestId('model-row-11')).toBeVisible();
    await expect(page.getByTestId('model-row-12')).toHaveCount(0);
    await page.getByTestId('model-search').fill('');

    // 只读域:行可见,创建/编辑/启停/删除入口全隐藏(hasEditPermission 门控)
    await page.goto('/model?domainId=3&tab=modelManage');
    await expect(page.getByTestId('model-row-31')).toContainText('占位模型丙');
    await expect(page.getByTestId('model-create')).toHaveCount(0);
    await expect(page.getByTestId('model-edit-31')).toHaveCount(0);
    await expect(page.getByTestId('model-toggle-31')).toHaveCount(0);
    await expect(page.getByTestId('model-delete-31')).toHaveCount(0);
  });

  // 用例 2:启停 POST batchUpdateStatus {ids,status};invalidate 后状态翻转(无硬刷)
  test('模型启停', async ({ page }) => {
    const capture = await installModelRoutes(page);
    await openModelTab(page, 1);

    await expect(page.getByTestId('model-toggle-11')).toHaveText('停用');
    await page.getByTestId('model-toggle-11').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [11], status: 2 });
    await expect(page.getByTestId('model-row-11')).toContainText('已停用');
    await expect(page.getByTestId('model-toggle-11')).toHaveText('启用');

    await page.getByTestId('model-toggle-11').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [11], status: 1 });
    await expect(page.getByTestId('model-row-11')).toContainText('已启用');
  });

  // 用例 3:删除两步(invalidate 替代 legacy 硬刷)
  test('模型删除两步', async ({ page }) => {
    const capture = await installModelRoutes(page);
    await openModelTab(page, 1);

    await page.getByTestId('model-delete-12').click();
    await expect(page.getByTestId('model-delete-modal')).toContainText('占位模型乙');
    await page.getByTestId('model-delete-cancel').click();
    await expect(page.getByTestId('model-row-12')).toBeVisible();

    await page.getByTestId('model-delete-12').click();
    await page.getByTestId('model-delete-confirm').click();
    await expect(page.getByTestId('model-row-12')).toHaveCount(0);
    expect(capture.deleteIds).toEqual([12]);
  });

  // 用例 4:创建向导快速模式(类型卡→级联选表→列渲染+语义推断→保存体恰键)
  test('创建向导快速模式', async ({ page }) => {
    const capture = await installModelRoutes(page);
    await openModelTab(page, 1);

    await page.getByTestId('model-create').click();
    await expect(page.getByTestId('model-wizard')).toBeVisible();
    await page.getByTestId('model-wizard-type-fast').click();

    await page.getByTestId('model-wizard-name').fill('占位模型新');
    await page.getByTestId('model-wizard-bizname').fill('placeholder_model_new');
    await page.getByTestId('model-wizard-database').selectOption('9');
    await page.getByTestId('model-wizard-catalog').selectOption('cat_x');
    await page.getByTestId('model-wizard-db').selectOption('db_x');
    await page.getByTestId('model-wizard-table').selectOption('tbl_a');
    await expect(page.getByTestId('model-wizard-table-hint')).toContainText('tbl_a');

    await page.getByTestId('model-wizard-next').click();
    await expect(page.getByTestId('model-wizard-field-0')).toBeVisible();
    await expect(page.getByTestId('model-wizard-field-1')).toBeVisible();
    await expect(page.getByTestId('model-wizard-field-2')).toBeVisible();
    // 语义类型推断:数值列→度量(sum)/时间列→时间(yyyy-MM-dd)
    await expect(page.getByTestId('model-wizard-field-agg-1')).toHaveValue('sum');
    await expect(page.getByTestId('model-wizard-field-date-2')).toHaveValue('yyyy-MM-dd');

    await page.getByTestId('model-wizard-finish').click();
    await expect.poll(() => capture.createBodies.at(-1)).toMatchObject({
      name: '占位模型新',
      bizName: 'placeholder_model_new',
      domainId: 1,
      databaseId: 9,
      modelDetail: { queryType: 'table_query', tableQuery: 'cat_x.db_x.tbl_a', sqlQuery: '' },
      fields: [
        { fieldName: 'field_alpha', dataType: 'VARCHAR' },
        { fieldName: 'field_price', dataType: 'DECIMAL' },
        { fieldName: 'field_day', dataType: 'DATE' },
      ],
    });
    const body = capture.createBodies.at(-1) as Record<string, unknown> & {
      measures: Record<string, unknown>[];
      dimensions: Record<string, unknown>[];
      identifiers: Record<string, unknown>[];
    };
    expect(body.measures).toHaveLength(1);
    expect(body.measures[0]).toMatchObject({ bizName: 'field_price', agg: 'sum', isCreateMetric: 1 });
    expect(body.dimensions).toHaveLength(2);
    expect(body.identifiers).toHaveLength(0);
    // 保存后列表刷新含新模型(mock 有状态副本追加;id 取现有 max+1,断言按行名不猜 id)
    await expect(page.getByTestId('model-tab')).toContainText('占位模型新');
  });

  // 用例 5:创建向导 SQL 模式(执行取列→保存体 queryType/sqlQuery)
  test('创建向导 SQL 模式', async ({ page }) => {
    const capture = await installModelRoutes(page);
    await openModelTab(page, 1);

    await page.getByTestId('model-create').click();
    await page.getByTestId('model-wizard-type-sql').click();
    await page.getByTestId('model-wizard-name').fill('占位模型新二');
    await page.getByTestId('model-wizard-bizname').fill('placeholder_model_new2');
    await page.getByTestId('model-wizard-database').selectOption('9');
    await page.getByTestId('model-wizard-sql').fill('select col_one as col_one, col_two as col_two from tbl_a');
    await page.getByTestId('model-wizard-run-sql').click();
    await expect.poll(() => capture.runSqlBodies).toHaveLength(1);
    await page.getByTestId('model-wizard-next').click();
    await expect(page.getByTestId('model-wizard-field-0')).toBeVisible();
    await expect(page.getByTestId('model-wizard-field-1')).toBeVisible();

    await page.getByTestId('model-wizard-finish').click();
    await expect.poll(() => capture.createBodies.at(-1)).toMatchObject({
      name: '占位模型新二',
      domainId: 1,
      modelDetail: {
        queryType: 'sql_query',
        sqlQuery: 'select col_one as col_one, col_two as col_two from tbl_a',
        tableQuery: '',
      },
    });
    await expect(page.getByTestId('model-tab')).toContainText('占位模型新二');
  });

  // 用例 6:AI 智能填充(smartFillFields body+回填)与 AI 描述(mockModelDescription);
  // e2e mock 返回占位串,不触真 LLM。
  test('AI 智能填充与 AI 描述', async ({ page }) => {
    const capture = await installModelRoutes(page);
    await openModelTab(page, 1);

    await page.getByTestId('model-edit-11').click();
    await expect(page.getByTestId('model-wizard')).toBeVisible();
    await expect(page.getByTestId('model-wizard-aidesc')).toBeEnabled();
    await page.getByTestId('model-wizard-aidesc').click();
    await expect(page.getByTestId('model-wizard-desc')).toHaveValue('占位生成描述');

    await page.getByTestId('model-wizard-next').click();
    await expect(page.getByTestId('model-wizard-field-0')).toBeVisible();
    await expect(page.getByTestId('model-wizard-field-display-0')).toContainText('-');
    await page.getByTestId('model-wizard-smartfill').click();
    await expect.poll(() => capture.smartFillBodies.at(-1)).toMatchObject({
      modelId: 11,
      fillNames: true,
      includeSampleData: true,
      overwriteExisting: false,
    });
    await expect(page.getByTestId('model-wizard-field-display-0')).toContainText('占位字段名甲');
  });

  // 用例 7:编辑分流(编辑 sql_query 跳过类型卡直达)与删字段预检(getUnAvailableItem 非空→确认)
  test('编辑分流与删字段预检', async ({ page }) => {
    const capture = await installModelRoutes(page);
    await openModelTab(page, 1);

    await page.getByTestId('model-edit-12').click();
    await expect(page.getByTestId('model-wizard')).toBeVisible();
    await expect(page.getByTestId('model-wizard-type')).toHaveCount(0);
    await expect(page.getByTestId('model-wizard-sql')).toHaveValue('select 1 as col_one');

    await page.getByTestId('model-wizard-next').click();
    await expect(page.getByTestId('model-wizard-field-0')).toBeVisible();

    // 删 field_alpha:预检返回非空(metricResps 1 条)→预检模态→确认后行消失
    await page.getByTestId('model-wizard-field-remove-0').click();
    await expect(page.getByTestId('model-wizard-preflight')).toBeVisible();
    await expect.poll(() => capture.preflightBodies.at(-1)).toEqual({ modelId: 12, fields: ['field_alpha'] });
    await page.getByTestId('model-wizard-preflight-cancel').click();
    await expect(page.getByTestId('model-wizard-field-0')).toBeVisible();
    await page.getByTestId('model-wizard-field-remove-0').click();
    await page.getByTestId('model-wizard-preflight-confirm').click();
    await expect(page.getByTestId('model-wizard-field-0')).toContainText('field_beta');

    await page.getByTestId('model-wizard-finish').click();
    await expect.poll(() => capture.updateBodies.at(-1)).toMatchObject({ id: 12 });
    const body = capture.updateBodies.at(-1) as Record<string, unknown> & {
      fields: { fieldName: string }[];
    };
    expect(body.fields.map((field) => field.fieldName)).toEqual(['field_beta']);
  });

  // 用例 8:画布只读+关系抽屉(新建 POST 恰键;join 字段选项=两端 identifiers);
  // canvas 内节点/边坐标不可稳定点击——PUT 编辑分流与删除边由组件态覆盖,e2e 不点 canvas。
  test('画布与关系抽屉新建', async ({ page }) => {
    const capture = await installModelRoutes(page);
    await openModelTab(page, 1);

    await page.getByTestId('model-view-canvas').click();
    await expect(page.getByTestId('model-canvas')).toBeVisible();
    await expect(page.locator('[data-testid^="model-canvas-card-"]').first()).toBeVisible();

    await page.getByTestId('model-relation-create').click();
    await expect(page.getByTestId('model-relation-drawer')).toBeVisible();
    await page.getByTestId('model-rela-source').selectOption('11');
    await page.getByTestId('model-rela-target').selectOption('12');
    await page.getByTestId('model-rela-left').selectOption('uid_key');
    await page.getByTestId('model-rela-right').selectOption('user_key');
    await page.getByTestId('model-rela-operator').selectOption('>');
    await page.getByTestId('model-rela-join').getByRole('button', { name: 'inner join' }).click();
    await page.getByTestId('model-relation-save').click();
    await expect.poll(() => capture.relaSaves.at(-1)).toEqual({
      id: undefined,
      domainId: 1,
      fromModelId: 11,
      toModelId: 12,
      joinType: 'inner join',
      joinConditions: [{ leftField: 'uid_key', rightField: 'user_key', operator: '>' }],
    });
    await expect(page.getByTestId('model-relation-drawer')).toHaveCount(0);
  });

  // 用例 9:详情骨架深链(头部回填+三页签壳+tab search params;metric 随 p4b-2、
  // dimension 随 p4b-3 转正为真实页签——列表细节各自 spec 细测,此处只断言占位已移除)
  test('详情骨架深链', async ({ page }) => {
    await installModelRoutes(page);
    await openModelTab(page, 1);

    await page.getByTestId('model-detail-11').click();
    await expect.poll(() => page.url()).toContain('/model/model/1/11');
    await expect(page.getByTestId('model-detail-page')).toContainText('占位模型甲');
    await expect(page.getByTestId('model-detail-page')).toContainText('已启用');
    await expect(page.getByTestId('model-detail-tab-metric')).toBeVisible();
    await expect(page.getByTestId('model-detail-tab-dimension')).toBeVisible();
    await expect(page.getByTestId('model-detail-tab-permission')).toBeVisible();
    await expect(page.getByTestId('metric-tab')).toBeVisible();
    await expect(page.getByTestId('model-detail-soon-metric')).toHaveCount(0);

    await page.getByTestId('model-detail-tab-dimension').click();
    await expect.poll(() => page.url()).toContain('tab=dimension');
    await expect(page.getByTestId('dimension-tab')).toBeVisible();
    await expect(page.getByTestId('dimension-row-51')).toContainText('占位维度甲');
    await expect(page.getByTestId('model-detail-soon-dimension')).toHaveCount(0);

    await page.getByTestId('model-detail-back').click();
    await expect.poll(() => page.url()).toContain('tab=modelManage');
  });

  // 用例 10:向导 dirty 取消守卫
  test('向导离开守卫', async ({ page }) => {
    await installModelRoutes(page);
    await openModelTab(page, 1);

    await page.getByTestId('model-edit-11').click();
    await expect(page.getByTestId('model-wizard')).toBeVisible();
    // 未修改:直接关闭
    await page.getByTestId('model-wizard-cancel').click();
    await expect(page.getByTestId('model-wizard')).toHaveCount(0);

    // dirty:确认弹层→继续编辑留在向导;放弃后关闭
    await page.getByTestId('model-edit-11').click();
    await expect(page.getByTestId('model-wizard-name')).toHaveValue('占位模型甲');
    await page.getByTestId('model-wizard-name').fill('占位模型甲改');
    await page.getByTestId('model-wizard-cancel').click();
    await expect(page.getByTestId('model-wizard-cancel-modal')).toBeVisible();
    await page.getByTestId('model-wizard-cancel-stay').click();
    await expect(page.getByTestId('model-wizard-cancel-modal')).toHaveCount(0);
    await page.getByTestId('model-wizard-cancel').click();
    await page.getByTestId('model-wizard-cancel-discard').click();
    await expect(page.getByTestId('model-wizard')).toHaveCount(0);
  });
});
