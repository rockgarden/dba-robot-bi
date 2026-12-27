// 语义建模·维度页签/编辑台/值设置/模型权限页签+数据集快照回填 GWT 用例(p4b-3 任务包 §6 用例 1-10)。
// API 用 page.route 拦截(单 handler 按方法+尾段分发;queryGroup 带查询串按 * 收尾)。
// 红线:fixture 全占位串零真实业务内容;断言只查请求体键集与结构;AI 真端点
// (mockDimensionAlias/mockDimensionDescription)mock 返回占位串,e2e 不触真 LLM。
import { expect, type Page, test } from '@playwright/test';
import { orgTreeFixture, userListFixture } from '../src/mocks/agent-fixtures';
import type { AuthGroupRow } from '../src/features/model/api';
import type { DataSetRow } from '../src/features/domain/api';
import type { DimensionRow } from '../src/features/dimension/api';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

// 维度池:51(常规)/52(编辑回填行:敏感度 2+时间型+ext 锁+值映射)/53(中间态);
// 101 为数据集编辑台字段池行(queryDimensionList ids 合并查询用)。52 也进权限列权限清单
// (sensitiveLevel===2 唯一命中)。
const dimRowsFixture: DimensionRow[] = [
  {
    id: 51,
    name: '占位维度甲',
    bizName: 'dim_placeholder_a',
    description: '占位描述甲',
    sensitiveLevel: 0,
    status: 1,
    alias: '',
    type: 'categorical',
    expr: 'field_alpha',
    modelId: 11,
    domainId: 1,
    ext: {},
    dimValueMaps: [],
  },
  {
    id: 52,
    name: '占位维度乙',
    bizName: 'dim_placeholder_b',
    description: '占位描述乙',
    sensitiveLevel: 2,
    status: 2,
    alias: '别名甲,别名乙',
    type: 'time',
    expr: 'field_day',
    modelId: 11,
    domainId: 1,
    ext: { time_format: 'yyyy-MM-dd', manualDescription: true },
    dimValueMaps: [{ value: 'v1', bizName: 'v1', alias: ['va'] }],
  },
  {
    id: 53,
    name: '占位维度丙',
    bizName: 'dim_placeholder_c',
    description: '占位描述丙',
    sensitiveLevel: 1,
    status: 1,
    alias: '',
    type: 'categorical',
    expr: 'field_qty',
    modelId: 11,
    domainId: 1,
    ext: {},
    dimValueMaps: [],
  },
  { id: 101, name: '占位字段维度', bizName: 'dim_a', modelId: 11 },
];

const modelRowFixture = {
  id: 11,
  name: '占位模型甲',
  bizName: 'placeholder_model_a',
  description: '占位描述甲',
  status: 1,
  domainId: 1,
  databaseId: 9,
  admins: ['jack'],
  adminOrgs: [],
  viewers: ['tom'],
  viewOrgs: [],
  isOpen: 1,
  modelDetail: { queryType: 'table_query', tableQuery: 'db_x.tbl_a', fields: [] },
};

// 权限授权组:行权限表达式+列权限 bizName 数组(与 saveGroup 保存体同构)。
const authGroupFixture: AuthGroupRow = {
  groupId: 7,
  modelId: 11,
  name: '占位授权组甲',
  authorizedUsers: ['jack'],
  authorizedDepartmentIds: ['1'],
  dimensionFilters: ['field_day >= "2026-01-01"'],
  dimensionFilterDescription: '占位过滤说明',
  authRules: [{ dimensions: ['dim_placeholder_b'], metrics: ['metric_price'] }],
};

// 权限列权限清单池:仅 sensitiveLevel===2 的行入列(52/21),其余被滤掉。
const metricPoolFixture = [
  { id: 21, name: '占位指标甲', bizName: 'metric_price', modelId: 11, sensitiveLevel: 2 },
  { id: 22, name: '占位指标乙', bizName: 'metric_qty', modelId: 11, sensitiveLevel: 0 },
];

const dictDataRowsFixture = [
  { value: 'v1', bizName: 'v1', alias: ['va1'] },
  { value: 'v2', bizName: 'v2', alias: [] },
];

const dictConfigFixture = {
  id: 3,
  status: 'ONLINE',
  config: { blackList: ['v1'], whiteList: ['v2'] },
};

// 数据集行:快照 '旧占位快照' 与模型最新描述 '新占位描述' 不同→stale 提醒条(快照 diff)。
const dataSetRowFixture: DataSetRow = {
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
    ext: { descModelSnapshots: { '11': '旧占位快照' }, otherExt: '保留' },
  },
  queryConfig: {
    detailTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'LAST', unit: 1, period: 'DAY' }, limit: 6666 },
    aggregateTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'RECENT', unit: 7, period: 'DAY' }, limit: 2000 },
  },
};

type Capture = {
  queryBodies: Record<string, unknown>[];
  updateBodies: Record<string, unknown>[];
  statusBodies: Record<string, unknown>[];
  sensitiveBodies: Record<string, unknown>[];
  deleteIds: number[];
  aliasValueBodies: Record<string, unknown>[];
  dictBodies: Record<string, unknown>[];
  confSaves: Record<string, unknown>[];
  confCreates: Record<string, unknown>[];
  modelUpdates: Record<string, unknown>[];
  groupCreates: Record<string, unknown>[];
  groupUpdates: Record<string, unknown>[];
  groupRemoves: Record<string, unknown>[];
  datasetUpdates: Record<string, unknown>[];
};

/** 有状态副本;queryDimension 单 handler 按 ids/pageSize 分发(详情回填/全量清单/分页列表)。 */
async function installRoutes(page: Page): Promise<Capture> {
  const dims = dimRowsFixture.map((row) => structuredClone(row)) as DimensionRow[];
  const groups: AuthGroupRow[] = [structuredClone(authGroupFixture)];
  const detail = JSON.parse(JSON.stringify(dataSetRowFixture)) as DataSetRow;
  let dictConfig: (typeof dictConfigFixture) | null = structuredClone(dictConfigFixture);
  const capture: Capture = {
    queryBodies: [],
    updateBodies: [],
    statusBodies: [],
    sensitiveBodies: [],
    deleteIds: [],
    aliasValueBodies: [],
    dictBodies: [],
    confSaves: [],
    confCreates: [],
    modelUpdates: [],
    groupCreates: [],
    groupUpdates: [],
    groupRemoves: [],
    datasetUpdates: [],
  };

  await page.route('**/api/semantic/dimension/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();

    if (method === 'POST' && pathname.endsWith('/queryDimension')) {
      const body = (request.postDataJSON() ?? {}) as {
        current?: number;
        pageSize?: number;
        key?: string;
        sensitiveLevel?: number;
        modelId?: number;
        ids?: number[];
      };
      capture.queryBodies.push(body);
      if (Array.isArray(body.ids) && body.ids.length > 0) {
        const ids = body.ids;
        return route.fulfill({
          json: envelope({ list: dims.filter((row) => ids.includes(row.id as number)) }),
        });
      }
      if (body.pageSize === 999999) {
        const filtered = dims.filter((row) => body.modelId == null || row.modelId === body.modelId);
        return route.fulfill({ json: envelope({ list: filtered, total: filtered.length }) });
      }
      const filtered = dims.filter(
        (row) =>
          row.modelId === 11 &&
          (!body.key || (row.name ?? '').includes(body.key) || (row.bizName ?? '').includes(body.key)) &&
          (body.sensitiveLevel == null || row.sensitiveLevel === body.sensitiveLevel),
      );
      const start = ((body.current ?? 1) - 1) * (body.pageSize ?? 20);
      return route.fulfill({
        json: envelope({
          list: filtered.slice(start, start + (body.pageSize ?? 20)),
          pageSize: body.pageSize ?? 20,
          pageNum: body.current ?? 1,
          total: filtered.length,
        }),
      });
    }
    if (method === 'POST' && pathname.endsWith('/batchUpdateStatus')) {
      const body = (request.postDataJSON() ?? {}) as { ids?: number[]; status?: number };
      capture.statusBodies.push(body);
      for (const id of body.ids ?? []) {
        const index = dims.findIndex((row) => row.id === id);
        if (index >= 0 && body.status !== 3) {
          dims[index] = { ...dims[index], status: body.status };
        }
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchUpdateSensitiveLevel')) {
      const body = (request.postDataJSON() ?? {}) as { ids?: number[]; sensitiveLevel?: number };
      capture.sensitiveBodies.push(body);
      for (const id of body.ids ?? []) {
        const index = dims.findIndex((row) => row.id === id);
        if (index >= 0) {
          dims[index] = { ...dims[index], sensitiveLevel: body.sensitiveLevel };
        }
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'DELETE' && /\/deleteDimension\/\d+$/.test(pathname)) {
      const id = Number(pathname.split('/').pop());
      capture.deleteIds.push(id);
      const index = dims.findIndex((row) => row.id === id);
      if (index >= 0) {
        dims.splice(index, 1);
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/updateDimension/alias/value')) {
      capture.aliasValueBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/updateDimension')) {
      capture.updateBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/mockDimensionAlias')) {
      return route.fulfill({ json: envelope('占位别名生成') });
    }
    if (method === 'POST' && pathname.endsWith('/mockDimensionDescription')) {
      return route.fulfill({ json: envelope('占位生成描述') });
    }
    return route.fallback();
  });

  await page.route('**/api/semantic/knowledge/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    if (method === 'POST' && pathname.endsWith('/dict/data')) {
      const body = (request.postDataJSON() ?? {}) as {
        modelId?: number;
        itemId?: number;
        keyValue?: string;
        current?: number;
        pageSize?: number;
      };
      capture.dictBodies.push(body);
      const filtered = dictDataRowsFixture.filter(
        (row) => !body.keyValue || row.value.includes(body.keyValue) || row.bizName.includes(body.keyValue),
      );
      const start = ((body.current ?? 1) - 1) * (body.pageSize ?? 10);
      return route.fulfill({
        json: envelope({
          list: filtered.slice(start, start + (body.pageSize ?? 10)),
          total: filtered.length,
        }),
      });
    }
    if (method === 'POST' && pathname.endsWith('/conf/query')) {
      return route.fulfill({ json: envelope(dictConfig ? [dictConfig] : []) });
    }
    if (method === 'POST' && pathname.endsWith('/conf')) {
      capture.confCreates.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      dictConfig = { ...(request.postDataJSON() ?? {}), id: 3 } as typeof dictConfigFixture;
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'PUT' && pathname.endsWith('/conf')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.confSaves.push(body);
      dictConfig = { ...dictConfig, ...body } as typeof dictConfigFixture;
      return route.fulfill({ json: envelope(true) });
    }
    return route.fallback();
  });

  await page.route('**/api/semantic/metric/queryMetric', (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    return route.fulfill({ json: envelope({ list: metricPoolFixture, total: metricPoolFixture.length }) });
  });

  await page.route('**/api/semantic/model/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    if (method === 'GET' && /\/getModel\/\d+$/.test(pathname)) {
      return route.fulfill({ json: envelope(structuredClone(modelRowFixture)) });
    }
    if (method === 'GET' && pathname.endsWith('/getAllModelByDomainId')) {
      return route.fulfill({
        json: envelope([{ id: 11, name: '占位模型甲', description: '新占位描述' }]),
      });
    }
    if (method === 'POST' && pathname.endsWith('/updateModel')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.modelUpdates.push(body);
      return route.fulfill({ json: envelope(true) });
    }
    return route.fallback();
  });

  await page.route('**/api/auth/queryGroup*', (route) => {
    if (route.request().method() !== 'GET') {
      return route.fallback();
    }
    return route.fulfill({ json: envelope(groups.filter((row) => row.modelId === 11)) });
  });
  await page.route('**/api/auth/createGroup', (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    capture.groupCreates.push(body);
    const nextId = Math.max(0, ...groups.map((row) => row.groupId ?? 0)) + 1;
    groups.push({ ...body, groupId: nextId } as unknown as AuthGroupRow);
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/api/auth/updateGroup', (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    capture.groupUpdates.push(body);
    const index = groups.findIndex((row) => row.groupId === body.groupId);
    if (index >= 0) {
      groups[index] = { ...groups[index], ...body } as AuthGroupRow;
    }
    return route.fulfill({ json: envelope(true) });
  });
  await page.route('**/api/auth/removeGroup', (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    capture.groupRemoves.push(body);
    const index = groups.findIndex((row) => row.groupId === body.groupId);
    if (index >= 0) {
      groups.splice(index, 1);
    }
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/auth/user/getUserList', (route) =>
    route.fulfill({ json: envelope(userListFixture) }),
  );
  await page.route('**/api/auth/user/getOrganizationTree', (route) =>
    route.fulfill({ json: envelope(orgTreeFixture) }),
  );

  await page.route('**/api/semantic/domain/getDomainList', (route) =>
    route.fulfill({
      json: envelope([
        { id: 1, name: '占位域甲', bizName: 'placeholder_a', parentId: 0, hasEditPermission: true },
      ]),
    }),
  );

  await page.route('**/api/semantic/dataSet/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fallback();
    }
    if (url.pathname.endsWith('/getDataSetList')) {
      const domainId = Number(url.searchParams.get('domainId'));
      return route.fulfill({ json: envelope([detail].filter((row) => row.domainId === domainId)) });
    }
    const id = Number(url.pathname.split('/').pop());
    return route.fulfill({ json: envelope(detail.id === id ? detail : null) });
  });
  await page.route('**/api/semantic/dataSet', (route) => {
    if (route.request().method() !== 'PUT') {
      return route.fallback();
    }
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    capture.datasetUpdates.push(body);
    if (body.id === detail.id) {
      Object.assign(detail, body);
    }
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

async function openDimensionTab(page: Page) {
  await page.goto('/model/model/1/11?tab=dimension');
  await expect(page.getByTestId('dimension-tab')).toBeVisible();
}

async function openPermissionTab(page: Page) {
  await page.goto('/model/model/1/11?tab=permission');
  await expect(page.getByTestId('permission-tab')).toBeVisible();
}

test.describe('语义建模 维度页签与编辑台与权限页签', () => {
  // 用例 1:页签转正(soon 占位消失)+服务端分页(key 搜索/敏感度筛选进请求体)
  test('维度页签渲染与筛选', async ({ page }) => {
    const capture = await installRoutes(page);
    await openDimensionTab(page);

    await expect(page.getByTestId('dimension-row-51')).toContainText('占位维度甲');
    await expect(page.getByTestId('dimension-row-52')).toContainText('占位维度乙');
    await expect(page.getByTestId('model-detail-soon-dimension')).toHaveCount(0);

    await page.getByTestId('dimension-search').fill('dim_placeholder_b');
    await page.getByTestId('dimension-search-btn').click();
    await expect
      .poll(() => capture.queryBodies.at(-1))
      .toMatchObject({ key: 'dim_placeholder_b', current: 1, pageSize: 20, modelId: 11 });
    await expect(page.getByTestId('dimension-row-51')).toHaveCount(0);
    await expect(page.getByTestId('dimension-row-52')).toBeVisible();

    await page.getByTestId('dimension-sensitive-filter').selectOption('2');
    await expect.poll(() => capture.queryBodies.at(-1)).toMatchObject({ sensitiveLevel: 2 });
    await expect(page.getByTestId('dimension-row-52')).toBeVisible();
  });

  // 用例 2:行启停(POST batchUpdateStatus {ids,status}+invalidate 翻转)+删除两步
  test('行启停与删除两步', async ({ page }) => {
    const capture = await installRoutes(page);
    await openDimensionTab(page);

    await expect(page.getByTestId('dimension-toggle-52')).toHaveText('启用');
    await page.getByTestId('dimension-toggle-52').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [52], status: 1 });
    await expect(page.getByTestId('dimension-row-52')).toContainText('已启用');

    await page.getByTestId('dimension-delete-51').click();
    await expect(page.getByTestId('dimension-delete-modal')).toBeVisible();
    await page.getByTestId('dimension-delete-confirm').click();
    await expect.poll(() => capture.deleteIds).toEqual([51]);
    await expect(page.getByTestId('dimension-row-51')).toHaveCount(0);
  });

  // 用例 3:批量组(启停/敏感度/删除=status 3;请求体 ids 为勾选行)
  test('批量组', async ({ page }) => {
    const capture = await installRoutes(page);
    await openDimensionTab(page);

    await page.getByTestId('dimension-select-51').check();
    await page.getByTestId('dimension-select-52').check();
    await expect(page.getByTestId('dimension-batch-bar')).toBeVisible();

    await page.getByTestId('dimension-batch-enable').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [51, 52], status: 1 });

    await page.getByTestId('dimension-batch-disable').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [51, 52], status: 2 });

    await page.getByTestId('dimension-batch-sensitive-1').click();
    await expect
      .poll(() => capture.sensitiveBodies.at(-1))
      .toEqual({ ids: [51, 52], sensitiveLevel: 1 });

    await page.getByTestId('dimension-batch-delete').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [51, 52], status: 3 });
  });

  // 用例 4:编辑台深链回填+保存体基线 spread(未编辑键原样+alias 串+type normalize+dimValueMaps 基线)
  test('编辑台回填与保存基线 spread', async ({ page }) => {
    const capture = await installRoutes(page);
    await page.goto('/model/dimension/1/11/52');
    await expect(page.getByTestId('dimension-editor-page')).toBeVisible();
    await expect(page.getByTestId('dimension-editor-name')).toHaveValue('占位维度乙');
    await expect(page.getByTestId('dimension-editor-bizname')).toHaveValue('dim_placeholder_b');
    await expect(page.getByTestId('dimension-editor-alias')).toHaveValue('别名甲,别名乙');
    await expect(page.getByTestId('dimension-editor-timeformat')).toHaveValue('yyyy-MM-dd');
    await expect(page.getByTestId('dimension-editor-dirty')).toHaveCount(0);
    await expect(page.getByTestId('dimension-editor-save')).toBeDisabled();

    await page.getByTestId('dimension-editor-alias').fill('新别名甲');
    await expect(page.getByTestId('dimension-editor-dirty')).toBeVisible();
    // 类型切 categorical:时间格式选择消失(ext.time_format 保留基线)
    await page.getByTestId('dimension-editor-type-categorical').click();
    await expect(page.getByTestId('dimension-editor-timeformat')).toHaveCount(0);

    await page.getByTestId('dimension-editor-save').click();
    await expect.poll(() => capture.updateBodies.at(-1)).toEqual({
      id: 52,
      name: '占位维度乙',
      bizName: 'dim_placeholder_b',
      description: '占位描述乙',
      sensitiveLevel: 2,
      status: 2,
      alias: '新别名甲',
      type: 'categorical',
      expr: 'field_day',
      modelId: 11,
      domainId: 1,
      ext: { time_format: 'yyyy-MM-dd', manualDescription: true },
      dimValueMaps: [{ value: 'v1', bizName: 'v1', alias: ['va'] }],
    });
  });

  // 用例 5:AI 描述锁(ext.manualDescription→desc 按钮 disabled)+空名校验 0 请求+dirty 离开守卫
  test('AI 锁与校验与离开守卫', async ({ page }) => {
    const capture = await installRoutes(page);
    await page.goto('/model/dimension/1/11/52');
    await expect(page.getByTestId('dimension-editor-page')).toBeVisible();
    await expect(page.getByTestId('dimension-editor-ai-desc')).toBeDisabled();
    await expect(page.getByTestId('dimension-editor-ai-alias')).toBeEnabled();

    // 空 name 保存:校验拦截,不发 update 请求
    await page.getByTestId('dimension-editor-name').fill('');
    await expect(page.getByTestId('dimension-editor-dirty')).toBeVisible();
    await page.getByTestId('dimension-editor-save').click();
    await expect(page.getByTestId('dimension-editor-page')).toBeVisible();
    expect(capture.updateBodies).toHaveLength(0);

    // dirty 离开守卫:stay 留在编辑台,discard 放弃并回列表
    await page.getByTestId('dimension-editor-back').click();
    await expect(page.getByTestId('dimension-editor-leave-modal')).toBeVisible();
    await page.getByTestId('dimension-editor-leave-stay').click();
    await expect(page.getByTestId('dimension-editor-leave-modal')).toHaveCount(0);
    await page.getByTestId('dimension-editor-back').click();
    await page.getByTestId('dimension-editor-leave-discard').click();
    await expect.poll(() => page.url()).toContain('tab=dimension');
    await expect(page.getByTestId('dimension-tab')).toBeVisible();
  });

  // 用例 6:维度值设置(值列表分页+keyValue 搜索+行内别名保存恰键)
  test('值列表与行内别名', async ({ page }) => {
    const capture = await installRoutes(page);
    await openDimensionTab(page);

    await page.getByTestId('dimension-value-52').click();
    await expect(page.getByTestId('dimension-value-modal')).toBeVisible();
    await expect(page.getByTestId('dimension-value-row-v1')).toContainText('v1');
    await expect(page.getByTestId('dimension-value-row-v2')).toContainText('v2');
    await expect
      .poll(() => capture.dictBodies.at(-1))
      .toMatchObject({ modelId: 11, itemId: 52 });

    await page.getByTestId('dimension-value-search').fill('v2');
    await page.getByTestId('dimension-value-search-btn').click();
    await expect.poll(() => capture.dictBodies.at(-1)).toMatchObject({ keyValue: 'v2' });
    await expect(page.getByTestId('dimension-value-row-v1')).toHaveCount(0);
    await expect(page.getByTestId('dimension-value-row-v2')).toBeVisible();

    await page.getByTestId('dimension-value-search').fill('');
    await page.getByTestId('dimension-value-search-btn').click();
    await expect(page.getByTestId('dimension-value-row-v1')).toBeVisible();
    await page.getByTestId('dimension-value-alias-edit-v1').click();
    await page.getByTestId('dimension-value-alias-input-v1').fill('新别名一,新别名乙');
    await page.getByTestId('dimension-value-alias-save-v1').click();
    await expect.poll(() => capture.aliasValueBodies.at(-1)).toEqual({
      id: 52,
      dimValueMaps: [{ value: 'v1', bizName: 'v1', alias: ['新别名一', '新别名乙'] }],
    });
  });

  // 用例 7:黑白名单(选中→conf PUT 并集/移除)+导入开关(状态切换)
  test('黑白名单与导入开关', async ({ page }) => {
    const capture = await installRoutes(page);
    await openDimensionTab(page);

    await page.getByTestId('dimension-value-52').click();
    await expect(page.getByTestId('dimension-value-modal')).toBeVisible();
    // 导入开关 testid 挂在包裹 label 上,checkbox 需作用域内取
    const importToggle = page.getByTestId('dimension-value-import').getByRole('checkbox');
    await expect(importToggle).toBeChecked();

    // 选中 v2 加入黑名单:PUT conf blackList 并集,白名单原样
    await page.getByTestId('dimension-value-select-v2').check();
    await page.getByTestId('dimension-value-add-black').click();
    await expect
      .poll(() => capture.confSaves.at(-1))
      .toEqual({
        id: 3,
        status: 'ONLINE',
        config: { blackList: ['v1', 'v2'], whiteList: ['v2'] },
      });

    // 导入开关关闭:status 切 OFFLINE(名单配置保留)。checked 由 invalidate→refetch
    // 异步回写,用 click(不做即时状态校验)+轮询断言
    await expect(importToggle).toBeEnabled();
    await importToggle.click();
    await expect(importToggle).not.toBeChecked();
    await expect
      .poll(() => capture.confSaves.at(-1))
      .toMatchObject({ id: 3, status: 'OFFLINE', config: { blackList: ['v1', 'v2'] } });
    await expect(page.getByTestId('dimension-value-off')).toBeVisible();

    // 重新开启:status 切回 ONLINE,值列表恢复
    await expect(importToggle).toBeEnabled();
    await importToggle.click();
    await expect(importToggle).toBeChecked();
    await expect
      .poll(() => capture.confSaves.at(-1))
      .toMatchObject({ id: 3, status: 'ONLINE' });
    await expect(page.getByTestId('dimension-value-row-v1')).toBeVisible();
  });

  // 用例 8:邀请成员显式保存(改选择 0 请求;点保存→updateModel spread 体含权限五字段)
  test('邀请成员显式保存', async ({ page }) => {
    const capture = await installRoutes(page);
    await openPermissionTab(page);

    await expect(page.getByTestId('permission-invite-card')).toBeVisible();
    await expect(
      page.getByTestId('permission-invite-admins').getByRole('checkbox', { name: 'Jack' }),
    ).toBeChecked();

    // 改选择仅进草稿:dirty 徽标亮起且不发请求(legacy onValuesChange 即存不迁)
    await page
      .getByTestId('permission-invite-admins')
      .getByRole('checkbox', { name: 'Tom' })
      .check();
    await expect(page.getByTestId('permission-invite-dirty')).toBeVisible();
    expect(capture.modelUpdates).toHaveLength(0);

    await page.getByTestId('permission-invite-save').click();
    await expect
      .poll(() => capture.modelUpdates.at(-1))
      .toMatchObject({
        id: 11,
        name: '占位模型甲',
        admins: ['jack', 'tom'],
        adminOrgs: [],
        viewers: ['tom'],
        viewOrgs: [],
        isOpen: 1,
      });
    await expect(page.getByTestId('permission-invite-dirty')).toHaveCount(0);
  });

  // 用例 9:授权模态列权限恰键(双清单仅 sensitiveLevel=2 入列;create|update 按 groupId 分流)
  test('授权模态列权限恰键', async ({ page }) => {
    const capture = await installRoutes(page);
    await openPermissionTab(page);

    await expect(page.getByTestId('permission-group-row-7')).toContainText('占位授权组甲');
    await page.getByTestId('permission-group-create').click();
    await expect(page.getByTestId('permission-group-modal')).toBeVisible();
    // 双清单仅敏感度 2 的行:维度乙/指标甲在列,维度甲/丙与指标乙不出现
    await expect(page.getByTestId('permission-group-dims')).toContainText('占位维度乙');
    await expect(page.getByTestId('permission-group-dims')).not.toContainText('占位维度甲');
    await expect(page.getByTestId('permission-group-dims')).not.toContainText('占位维度丙');
    await expect(page.getByTestId('permission-group-mets')).toContainText('占位指标甲');
    await expect(page.getByTestId('permission-group-mets')).not.toContainText('占位指标乙');

    await page.getByTestId('permission-group-name').fill('占位授权组新');
    await page
      .getByTestId('permission-group-users')
      .getByRole('checkbox', { name: 'Tom' })
      .check();
    await page.getByTestId('permission-group-dims-opt-52').check();
    await page.getByTestId('permission-group-mets-opt-21').check();
    await page.getByTestId('permission-group-save').click();
    await expect
      .poll(() => capture.groupCreates.at(-1))
      .toEqual({
        modelId: 11,
        name: '占位授权组新',
        authorizedUsers: ['tom'],
        authorizedDepartmentIds: [],
        dimensionFilters: [],
        dimensionFilterDescription: '',
        authRules: [{ dimensions: ['dim_placeholder_b'], metrics: ['metric_price'] }],
      });
    await expect(page.getByTestId('permission-group-row-8')).toContainText('占位授权组新');

    // 编辑已有组:回填 name+行权限表达式;保存体带 groupId 走 updateGroup
    await page.getByTestId('permission-group-edit-7').click();
    await expect(page.getByTestId('permission-group-name')).toHaveValue('占位授权组甲');
    await expect(page.getByTestId('permission-group-expr')).toHaveValue(
      'field_day >= "2026-01-01"',
    );
    await page.getByTestId('permission-group-save').click();
    await expect
      .poll(() => capture.groupUpdates.at(-1))
      .toMatchObject({ groupId: 7, modelId: 11, name: '占位授权组甲' });
  });

  // 用例 10:授权删除(removeGroup 恰键)+快照回填(数据集编辑台 stale 提醒显隐+保留未确认差异)
  test('授权删除与快照回填', async ({ page }) => {
    const capture = await installRoutes(page);
    await openPermissionTab(page);

    await page.getByTestId('permission-group-delete-7').click();
    await expect(page.getByTestId('permission-group-delete-modal')).toBeVisible();
    await page.getByTestId('permission-group-delete-confirm').click();
    await expect.poll(() => capture.groupRemoves.at(-1)).toEqual({ modelId: 11, groupId: 7 });
    await expect(page.getByTestId('permission-group-row-7')).toHaveCount(0);

    // 数据集编辑台:快照 '旧占位快照' 与模型最新描述 '新占位描述' diff→stale 提醒条
    await page.goto('/model/dataset/1/31');
    await expect(page.getByTestId('dse-page')).toBeVisible();
    await expect(page.getByTestId('dse-stale-alert')).toContainText('占位模型甲');

    // 未碰描述直接保存:保留未确认差异(不静默吞提醒,快照原样)
    await page.getByTestId('dse-name').fill('占位数据集甲改');
    await page.getByTestId('dse-save').click();
    await expect
      .poll(() => capture.datasetUpdates.at(-1))
      .toMatchObject({
        name: '占位数据集甲改',
        dataSetDetail: {
          ext: { descModelSnapshots: { '11': '旧占位快照' }, otherExt: '保留' },
        },
      });

    // 忽略提醒:当前模型描述写入快照,提醒消失;再保存写最新快照
    await page.getByTestId('dse-stale-ack').click();
    await expect(page.getByTestId('dse-stale-alert')).toHaveCount(0);
    await page.getByTestId('dse-name').fill('占位数据集甲再改');
    await page.getByTestId('dse-save').click();
    await expect
      .poll(() => capture.datasetUpdates.at(-1))
      .toMatchObject({
        name: '占位数据集甲再改',
        dataSetDetail: {
          ext: { descModelSnapshots: { '11': '新占位描述' } },
        },
      });
  });
});
