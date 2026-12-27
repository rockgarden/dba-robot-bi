// 语义建模·指标页签与编辑台 GWT 用例(p4b-2 任务包 §6 用例 1-10)。
// API 用 page.route 拦截(LIFO 单 handler 按方法+尾段分发;getDrillDownDimension 带
// 查询串按 pathname 尾段匹配)。红线:fixture 全占位串零真实业务内容;断言只查请求体
// 键集与结构;AI 真端点(mockMetricAlias/mockMetricDescription)mock 返回占位串不触真 LLM;
// 批量下载 blob 端点仅捕获请求体不落盘。
import { expect, type Page, test } from '@playwright/test';
import type { MetricRow } from '../src/features/metric/api';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

// 模型 11(表查询模式):measures 两行(勾选源)+fields 两行(字段勾选源);hasEditPermission
// 由详情行提供(metric 页签创建/批量组入口门控)。
const modelRowFixture = {
  id: 11,
  name: '占位模型甲',
  bizName: 'placeholder_model_a',
  status: 1,
  domainId: 1,
  databaseId: 9,
  hasEditPermission: true,
  modelDetail: {
    queryType: 'table_query',
    tableQuery: 'db_x.tbl_a',
    measures: [
      { bizName: 'field_price', name: '度量价格占位', agg: 'sum', orderNumber: 1 },
      { bizName: 'field_qty', name: '度量数量占位', agg: 'count', orderNumber: 2 },
    ],
    fields: [
      { fieldName: 'field_alpha', dataType: 'VARCHAR' },
      { fieldName: 'field_day', dataType: 'DATE' },
    ],
  },
};

const metricRowFixture: MetricRow = {
  id: 21,
  name: '占位指标甲',
  bizName: 'placeholder_metric_a',
  description: '占位口径甲',
  sensitiveLevel: 1,
  isPublish: 1,
  status: 1,
  alias: '别名甲,别名乙',
  classifications: ['分类甲'],
  modelId: 11,
  domainId: 1,
  metricDefineType: 'MEASURE',
  metricDefineByMeasureParams: {
    expr: 'field_price * 2',
    measures: [{ bizName: 'field_price', constraint: 'day >= "2026-01-01"' }],
  },
  dataFormatType: 'decimal',
  dataFormat: { decimalPlaces: 2, needMultiply100: false },
  relateDimension: { drillDownDimensions: [{ dimensionId: 5 }] },
  ext: { manualDescription: '占位锁定口径' },
  updatedBy: '占位人甲',
  updatedAt: '2026-12-20T10:00:00',
};

const metricRowPlain: MetricRow = {
  id: 22,
  name: '占位指标乙',
  bizName: 'placeholder_metric_b',
  sensitiveLevel: 0,
  isPublish: 0,
  status: 2,
  modelId: 11,
  metricDefineType: 'MEASURE',
  metricDefineByMeasureParams: { expr: 'field_qty', measures: [{ bizName: 'field_qty' }] },
  updatedBy: '占位人乙',
  updatedAt: '2026-12-21T11:30:00',
};

const metricRowThird: MetricRow = {
  id: 23,
  name: '占位指标丙',
  bizName: 'placeholder_metric_c',
  sensitiveLevel: 2,
  isPublish: 1,
  status: 1,
  modelId: 11,
  updatedBy: '占位人丙',
  updatedAt: '2026-12-22T09:00:00',
};

type Capture = {
  queryBodies: Record<string, unknown>[];
  createBodies: Record<string, unknown>[];
  updateBodies: Record<string, unknown>[];
  statusBodies: Record<string, unknown>[];
  publishBodies: Record<string, unknown>[];
  unpublishBodies: Record<string, unknown>[];
  sensitiveBodies: Record<string, unknown>[];
  downloadBodies: Record<string, unknown>[];
  deleteIds: number[];
  aliasBodies: Record<string, unknown>[];
  descBodies: Record<string, unknown>[];
  drillSaveBodies: Record<string, unknown>[];
};

/** 指标域有状态副本;queryMetric 服务端分页(key/敏感度筛选+current/pageSize 切片)。
 * 12 行占位撑两页(pageSize 10):i%3 轮转敏感度,末位插入编辑回填行。 */
async function installMetricRoutes(page: Page): Promise<Capture> {
  const metrics: MetricRow[] = Array.from({ length: 12 }, (_, index) => ({
    id: 100 + index,
    name: `占位指标批${index + 1}`,
    bizName: `placeholder_metric_batch_${index + 1}`,
    sensitiveLevel: index % 3,
    isPublish: index % 2,
    status: index % 2 === 0 ? 1 : 2,
    modelId: 11,
    updatedBy: '占位人批',
    updatedAt: '2026-12-25T08:00:00',
  }));
  metrics.unshift(structuredClone(metricRowPlain));
  metrics.push(structuredClone(metricRowThird));
  metrics.push(structuredClone(metricRowFixture));
  const capture: Capture = {
    queryBodies: [],
    createBodies: [],
    updateBodies: [],
    statusBodies: [],
    publishBodies: [],
    unpublishBodies: [],
    sensitiveBodies: [],
    downloadBodies: [],
    deleteIds: [],
    aliasBodies: [],
    descBodies: [],
    drillSaveBodies: [],
  };

  await page.route('**/api/semantic/metric/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();

    if (method === 'POST' && pathname.endsWith('/queryMetric')) {
      const body = (request.postDataJSON() ?? {}) as {
        current?: number;
        pageSize?: number;
        key?: string;
        sensitiveLevel?: number;
      };
      capture.queryBodies.push(body);
      const filtered = metrics.filter(
        (row) =>
          (!body.key || (row.name ?? '').includes(body.key) || (row.bizName ?? '').includes(body.key)) &&
          (body.sensitiveLevel == null || row.sensitiveLevel === body.sensitiveLevel),
      );
      const start = ((body.current ?? 1) - 1) * (body.pageSize ?? 10);
      return route.fulfill({
        json: envelope({
          list: filtered.slice(start, start + (body.pageSize ?? 10)),
          pageSize: body.pageSize ?? 10,
          pageNum: body.current ?? 1,
          total: filtered.length,
        }),
      });
    }
    if (method === 'GET' && /\/getMetric\/\d+$/.test(pathname)) {
      const id = Number(pathname.split('/').pop());
      const row = metrics.find((item) => item.id === id);
      return row
        ? route.fulfill({ json: envelope(row) })
        : route.fulfill({ json: envelope(null, 404, 'not found') });
    }
    if (method === 'GET' && pathname.endsWith('/getDrillDownDimension')) {
      return route.fulfill({ json: envelope([{ dimensionId: 5, inheritedFromModel: false }]) });
    }
    if (method === 'POST' && pathname.endsWith('/createMetric')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.createBodies.push(body);
      const id = Math.max(0, ...metrics.map((row) => row.id ?? 0)) + 1;
      metrics.unshift({ ...(body as object), id } as unknown as MetricRow);
      return route.fulfill({ json: envelope({ id }) });
    }
    if (method === 'POST' && pathname.endsWith('/updateMetric')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.updateBodies.push(body);
      const index = metrics.findIndex((row) => row.id === body.id);
      if (index >= 0) {
        metrics[index] = { ...metrics[index], ...body } as unknown as MetricRow;
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'DELETE' && /\/deleteMetric\/\d+$/.test(pathname)) {
      const id = Number(pathname.split('/').pop());
      capture.deleteIds.push(id);
      const index = metrics.findIndex((row) => row.id === id);
      if (index >= 0) {
        metrics.splice(index, 1);
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchUpdateStatus')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.statusBodies.push(body);
      for (const id of (body.ids ?? []) as number[]) {
        const index = metrics.findIndex((row) => row.id === id);
        if (index >= 0) {
          metrics[index] = { ...metrics[index], status: body.status } as unknown as MetricRow;
        }
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchPublish')) {
      capture.publishBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchUnPublish')) {
      capture.unpublishBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchUpdateSensitiveLevel')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.sensitiveBodies.push(body);
      for (const id of (body.ids ?? []) as number[]) {
        const index = metrics.findIndex((row) => row.id === id);
        if (index >= 0) {
          metrics[index] = {
            ...metrics[index],
            sensitiveLevel: body.sensitiveLevel,
          } as unknown as MetricRow;
        }
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'GET' && /\/getMetricsToCreateNewMetric\/\d+$/.test(pathname)) {
      return route.fulfill({
        json: envelope([
          { id: 21, bizName: 'placeholder_metric_a', name: '占位指标甲' },
          { id: 22, bizName: 'placeholder_metric_b', name: '占位指标乙' },
        ]),
      });
    }
    if (method === 'POST' && pathname.endsWith('/mockMetricAlias')) {
      capture.aliasBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope('占位别名生成') });
    }
    if (method === 'POST' && pathname.endsWith('/mockMetricDescription')) {
      capture.descBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope('占位口径生成') });
    }
    return route.fallback();
  });

  await page.route('**/api/semantic/query/downloadBatch/metric', (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      capture.downloadBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(null) });
    }
    return route.fallback();
  });

  await page.route('**/api/semantic/model/getModel/*', (route) =>
    route.fulfill({ json: envelope(structuredClone(modelRowFixture)) }),
  );
  // 操作门控真源=域行 hasEditPermission(与生产 getModel 无该字段的真实形态对齐)
  await page.route('**/api/semantic/domain/getDomainList', (route) =>
    route.fulfill({
      json: envelope([
        { id: 1, name: '占位域甲', bizName: 'placeholder_a', parentId: 0, hasEditPermission: true },
      ]),
    }),
  );
  await page.route('**/api/semantic/dimension/queryDimension', (route) =>
    route.fulfill({
      json: envelope({
        list: [
          { id: 5, name: '维度日期占位', bizName: 'field_day', modelId: 11 },
          { id: 6, name: '维度类别占位', bizName: 'field_alpha', modelId: 11 },
        ],
      }),
    }),
  );
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

async function openMetricTab(page: Page) {
  await page.goto('/model/model/1/11?tab=metric');
  await expect(page.getByTestId('metric-tab')).toBeVisible();
}

test.describe('语义建模 指标页签与编辑台', () => {
  // 用例 1:列表服务端分页(12 行两页切片+敏感度筛选请求体)
  test('列表服务端分页与敏感度筛选', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await openMetricTab(page);

    await expect(page.getByTestId('metric-row-22')).toContainText('占位指标乙');
    await expect(page.getByTestId('metric-page-info')).toContainText('共 15 项');

    await page.getByTestId('metric-page-next').click();
    await expect.poll(() => capture.queryBodies.at(-1)).toMatchObject({ current: 2, pageSize: 10 });
    await expect(page.getByTestId('metric-row-21')).toContainText('占位指标甲');

    await page.getByTestId('metric-sensitive-filter').selectOption('1');
    await expect.poll(() => capture.queryBodies.at(-1)).toMatchObject({ sensitiveLevel: 1 });
    await expect(page.getByTestId('metric-row-21')).toBeVisible();
    await expect(page.getByTestId('metric-row-22')).toHaveCount(0);
  });

  // 用例 2:key 搜索提交进请求体
  test('key 搜索', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await openMetricTab(page);

    await page.getByTestId('metric-search').fill('placeholder_metric_c');
    await page.getByTestId('metric-search-btn').click();
    await expect
      .poll(() => capture.queryBodies.at(-1))
      .toMatchObject({ key: 'placeholder_metric_c' });
    await expect(page.getByTestId('metric-row-23')).toBeVisible();
    await expect(page.getByTestId('metric-row-22')).toHaveCount(0);
  });

  // 用例 3:行启停 POST batchUpdateStatus {ids,status},invalidate 翻转
  test('指标启停', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await openMetricTab(page);

    await expect(page.getByTestId('metric-toggle-22')).toHaveText('启用');
    await page.getByTestId('metric-toggle-22').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [22], status: 1 });
    await expect(page.getByTestId('metric-row-22')).toContainText('已启用');

    await page.getByTestId('metric-toggle-22').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [22], status: 2 });
    await expect(page.getByTestId('metric-row-22')).toContainText('已停用');
  });

  // 用例 4:删除两步
  test('指标删除两步', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await openMetricTab(page);

    await page.getByTestId('metric-delete-22').click();
    await expect(page.getByTestId('metric-delete-modal')).toBeVisible();
    await page.getByTestId('metric-delete-confirm').click();
    await expect.poll(() => capture.deleteIds).toEqual([22]);
    await expect(page.getByTestId('metric-row-22')).toHaveCount(0);
  });

  // 用例 5:批量组(发布/取消发布/敏感度/下载/启停;请求体 ids 为勾选行)
  test('批量组', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await openMetricTab(page);

    await page.getByTestId('metric-select-22').check();
    await page.getByTestId('metric-select-100').check();
    await expect(page.getByTestId('metric-batch-bar')).toBeVisible();

    await page.getByTestId('metric-batch-publish').click();
    await expect.poll(() => capture.publishBodies.at(-1)).toEqual({ ids: [22, 100] });

    await page.getByTestId('metric-batch-unpublish').click();
    await expect.poll(() => capture.unpublishBodies.at(-1)).toEqual({ ids: [22, 100] });

    await page.getByTestId('metric-batch-sensitive-0').click();
    await expect
      .poll(() => capture.sensitiveBodies.at(-1))
      .toEqual({ ids: [22, 100], sensitiveLevel: 0 });

    await page.getByTestId('metric-batch-download').click();
    await expect.poll(() => capture.downloadBodies.at(-1)).toMatchObject({ metricIds: [22, 100] });
    await expect
      .poll(() => (capture.downloadBodies.at(-1)?.dateInfo as Record<string, unknown>)?.dateMode)
      .toBe('BETWEEN');

    await page.getByTestId('metric-batch-disable').click();
    await expect
      .poll(() => capture.statusBodies.at(-1))
      .toEqual({ ids: [22, 100], status: 2 });
  });

  // 用例 6:编辑深链回填(bizName disabled/expr/勾选行 constraint/dataFormat/下钻计数/AI 锁)
  test('编辑深链回填与 AI 锁', async ({ page }) => {
    await installMetricRoutes(page);
    await page.goto('/model/metric/1/11/21');
    await expect(page.getByTestId('metric-editor-page')).toBeVisible();

    await expect(page.getByTestId('metric-editor-name')).toHaveValue('占位指标甲');
    await expect(page.getByTestId('metric-editor-bizname')).toHaveValue('placeholder_metric_a');
    await expect(page.getByTestId('metric-editor-bizname')).toBeDisabled();
    await expect(page.getByTestId('metric-editor-alias')).toHaveValue('别名甲,别名乙');
    await expect(page.getByTestId('metric-editor-sensitive')).toHaveValue('1');

    await page.getByTestId('metric-editor-tab-expr').click();
    await expect(page.getByTestId('metric-editor-expr')).toHaveValue('field_price * 2');
    await expect(page.getByTestId('metric-measure-check-field_price')).toBeChecked();
    await expect(page.getByTestId('metric-measure-check-field_qty')).not.toBeChecked();
    await expect(page.getByTestId('metric-measure-constraint-field_price')).toHaveValue(
      'day >= "2026-01-01"',
    );
    await expect(page.getByTestId('metric-measure-constraint-field_qty')).toBeDisabled();
    // 已选置顶:勾选行排清单首行(行文本显示 name,置顶与否以行 testid 断言)
    await expect
      .poll(() =>
        page.getByTestId('metric-measure-table').locator('tbody tr').first().getAttribute('data-testid'),
      )
      .toBe('metric-measure-row-field_price');
    await expect(page.getByTestId('metric-editor-drill-count')).toContainText('已配置 1');

    // ext.manualDescription 锁定:desc AI disabled;alias 未锁可用
    await expect(page.getByTestId('metric-editor-ai-desc')).toBeDisabled();
    await expect(page.getByTestId('metric-editor-ai-alias')).toBeEnabled();
  });

  // 用例 7:新建保存恰键(MEASURE 类型;percent 格式;跳回列表页签)
  test('新建保存恰键', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await page.goto('/model/metric/1/11/new');
    await expect(page.getByTestId('metric-editor-name')).toBeVisible();

    await page.getByTestId('metric-editor-name').fill('占位指标丁');
    await page.getByTestId('metric-editor-bizname').fill('placeholder_metric_d');
    await page.getByTestId('metric-editor-tab-expr').click();
    await page.getByTestId('metric-measure-check-field_price').check();
    await page.getByTestId('metric-editor-expr').fill('field_price + field_qty');
    await page.getByTestId('metric-editor-format-percent').click();
    await page.getByTestId('metric-editor-decimals').fill('1');
    await page.getByTestId('metric-editor-save').click();

    await expect.poll(() => capture.createBodies.length).toBe(1);
    const body = capture.createBodies.at(-1) as Record<string, unknown>;
    expect(body.modelId).toBe(11);
    expect(body.name).toBe('占位指标丁');
    expect(body.bizName).toBe('placeholder_metric_d');
    expect(body.metricDefineType).toBe('MEASURE');
    expect(body.metricDefineByMeasureParams).toEqual({
      expr: 'field_price + field_qty',
      measures: [{ bizName: 'field_price', name: '度量价格占位', agg: 'sum', orderNumber: 1 }],
    });
    expect(body.metricDefineByMetricParams).toBeUndefined();
    expect(body.dataFormatType).toBe('percent');
    expect(body.dataFormat).toEqual({ decimalPlaces: 1, needMultiply100: false });
    expect(body.relateDimension).toEqual({ drillDownDimensions: [] });
    expect(body.id).toBeUndefined();
    // legacy 语义:保存成功跳回模型详情指标页签
    await expect(page.getByTestId('metric-tab')).toBeVisible();
    expect(page.url()).toContain('/model/model/1/11?tab=metric');
  });

  // 用例 8:编辑保存基线 spread(ext/isTag 等基线键防覆盖)+id 在体
  test('编辑保存基线 spread', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await page.goto('/model/metric/1/11/21');
    await expect(page.getByTestId('metric-editor-name')).toHaveValue('占位指标甲');

    await page.getByTestId('metric-editor-name').fill('占位指标甲改');
    await page.getByTestId('metric-editor-save').click();

    await expect.poll(() => capture.updateBodies.length).toBe(1);
    const body = capture.updateBodies.at(-1) as Record<string, unknown>;
    expect(body.id).toBe(21);
    expect(body.modelId).toBe(11);
    expect(body.name).toBe('占位指标甲改');
    expect(body.ext).toEqual({ manualDescription: '占位锁定口径' });
    expect(body.alias).toBe('别名甲,别名乙');
    expect(body.relateDimension).toEqual({
      drillDownDimensions: [{ dimensionId: 5, inheritedFromModel: false }],
    });
    expect(body.dataFormatType).toBe('decimal');
    await expect(page.getByTestId('metric-tab')).toBeVisible();
  });

  // 用例 9:expr 校验(零请求)+离开守卫(丢弃);保存按钮带 dirty 门禁(P4a-2 同款),
  // 空表单不可点,校验路径从「已 dirty 但缺 expr」进入。
  test('校验与离开守卫', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await page.goto('/model/metric/1/11/new');
    await expect(page.getByTestId('metric-editor-name')).toBeVisible();

    // 填 name/bizName(变 dirty)后保存:缺 expr 校验拦截,createMetric 零调用
    await page.getByTestId('metric-editor-name').fill('占位指标戊');
    await page.getByTestId('metric-editor-bizname').fill('placeholder_metric_e');
    await page.getByTestId('metric-editor-save').click();
    await page.waitForTimeout(300);
    expect(capture.createBodies).toHaveLength(0);
    await expect(page.getByTestId('metric-leave-modal')).toHaveCount(0);

    // dirty 后返回挂起守卫:留下→丢弃→回列表
    await page.getByTestId('metric-editor-back').click();
    await expect(page.getByTestId('metric-leave-modal')).toBeVisible();
    await page.getByTestId('metric-leave-stay').click();
    await expect(page.getByTestId('metric-leave-modal')).toHaveCount(0);
    await page.getByTestId('metric-editor-back').click();
    await page.getByTestId('metric-leave-discard').click();
    await expect(page.getByTestId('metric-tab')).toBeVisible();
  });

  // 用例 10:下钻模态(编辑态直落 updateMetric 整行 spread)+alias AI 调用体
  test('下钻模态与 alias AI', async ({ page }) => {
    const capture = await installMetricRoutes(page);
    await page.goto('/model/metric/1/11/21');
    await expect(page.getByTestId('metric-editor-name')).toHaveValue('占位指标甲');

    // alias AI:请求体=基线整行,返回回填输入框
    await page.getByTestId('metric-editor-ai-alias').click();
    await expect.poll(() => capture.aliasBodies.length).toBe(1);
    expect((capture.aliasBodies.at(-1) as Record<string, unknown>).id).toBe(21);
    await expect(page.getByTestId('metric-editor-alias')).toHaveValue('占位别名生成');

    // 下钻模态:勾第二个维度→编辑态直落 updateMetric(与普通保存同端点,取末条断言)
    await page.getByTestId('metric-editor-tab-expr').click();
    await page.getByTestId('metric-editor-drill-open').click();
    await expect(page.getByTestId('metric-drill-modal')).toBeVisible();
    await page.getByTestId('metric-drill-dim-6').check();
    await page.getByTestId('metric-drill-confirm').click();
    await expect.poll(() => capture.updateBodies.length).toBe(1);
    const drillBody = capture.updateBodies.at(-1) as Record<string, unknown>;
    expect(drillBody.id).toBe(21);
    expect((drillBody.relateDimension as Record<string, unknown>).drillDownDimensions).toEqual([
      { dimensionId: 5, inheritedFromModel: false },
      { dimensionId: 6 },
    ]);
    await expect(page.getByTestId('metric-editor-drill-count')).toContainText('已配置 2');
  });
});
