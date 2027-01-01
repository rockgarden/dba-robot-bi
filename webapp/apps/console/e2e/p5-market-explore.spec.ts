// P5-1 指标市场+指标探索 GWT 用例(任务包 §5 p5-market-explore.spec 规划 12 例)。
// API 用 page.route 拦截(LIFO 单 handler 按方法+尾段分发;**/api/semantic/metric/** 单星不跨 /,
// deleteMetric/{id} 深两级由 dispatcher 内尾段 regex 处理)。红线:fixture 全占位串零真实业务名;
// 断言只查请求体键集与结构;blob 下载端点仅捕获请求体不落盘;收藏/批量组是真写端点,mock 内消化。
import { expect, type Page, test } from '@playwright/test';
import type { MetricRow, MetricStructResp } from '../src/features/metric/api';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

/** 市场行工厂:isPublish 恒 1(市场只看已发布);hasAdminRes 按 id 奇偶门控行操作。 */
function marketRow(id: number, overrides: Partial<MetricRow> = {}): MetricRow {
  return {
    id,
    name: `占位指标批${id}`,
    bizName: `placeholder_market_${id}`,
    description: '占位描述',
    sensitiveLevel: id % 3,
    isPublish: 1,
    status: 1,
    createdBy: '占位人甲',
    domainId: 1,
    modelId: 11,
    hasAdminRes: id % 2 === 1,
    updatedAt: '2026-12-25T08:00:00',
    ...overrides,
  };
}

/** 探索页指标行:MEASURE 定义+下钻维度 5+所属模型 11。 */
const exploreMetric: MetricRow = {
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
  modelName: '占位模型甲',
  modelBizName: 'placeholder_model_a',
  metricDefineType: 'MEASURE',
  metricDefineByMeasureParams: {
    expr: 'field_price * 2',
    measures: [{ bizName: 'field_price', name: '度量价格占位', constraint: 'day >= "2026-01-01"', agg: 'sum' }],
  },
  relateDimension: { drillDownDimensions: [{ dimensionId: 5 }] },
  isCollect: 0,
  hasAdminRes: true,
  updatedBy: '占位人甲',
  updatedAt: '2026-12-20T10:00:00',
};

// 真机(H2)响应形态:日期列 showType='DATE' 而 type='CHARACTER VARYING',行键=nameEn(勘误 §10)
const structResp: MetricStructResp = {
  resultList: [
    { imp_date: '2026-12-26', placeholder_metric_a: 0.662 },
    { imp_date: '2026-12-25', placeholder_metric_a: 0.531 },
    { imp_date: '2026-12-27', placeholder_metric_a: 0.744 },
  ],
  columns: [
    { nameEn: 'imp_date', name: '数据日期', type: 'CHARACTER VARYING', showType: 'DATE' },
    {
      nameEn: 'placeholder_metric_a',
      name: '占位指标甲',
      type: 'BIGINT',
      showType: 'NUMBER',
      dataFormatType: 'percent',
      dataFormat: { needMultiply100: false, decimalPlaces: 2 },
    },
  ],
  queryAuthorization: {},
};

type Capture = {
  marketBodies: Record<string, unknown>[];
  publishBodies: Record<string, unknown>[];
  unpublishBodies: Record<string, unknown>[];
  statusBodies: Record<string, unknown>[];
  classBodies: Record<string, unknown>[];
  downloadBatchBodies: Record<string, unknown>[];
  structBodies: Record<string, unknown>[];
  structDownloadBodies: Record<string, unknown>[];
  dimValueBodies: Record<string, unknown>[];
  updateBodies: Record<string, unknown>[];
  collectBodies: Record<string, unknown>[];
  deleteIds: number[];
};

async function installMarketRoutes(page: Page): Promise<Capture> {
  const metrics: MetricRow[] = [
    marketRow(101),
    marketRow(102),
    marketRow(103),
    marketRow(104),
    marketRow(105),
  ];
  const capture: Capture = {
    marketBodies: [],
    publishBodies: [],
    unpublishBodies: [],
    statusBodies: [],
    classBodies: [],
    downloadBatchBodies: [],
    structBodies: [],
    structDownloadBodies: [],
    dimValueBodies: [],
    updateBodies: [],
    collectBodies: [],
    deleteIds: [],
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
        domainIds?: number[];
        createdBy?: string;
        hasCollect?: boolean;
        isPublish?: number;
      };
      capture.marketBodies.push(body);
      const filtered = metrics.filter(
        (row) =>
          (!body.key ||
            (row.name ?? '').includes(body.key) ||
            (row.bizName ?? '').includes(body.key)) &&
          (body.sensitiveLevel == null || row.sensitiveLevel === body.sensitiveLevel) &&
          (!body.domainIds || body.domainIds.includes(row.domainId ?? 0)) &&
          (!body.createdBy || row.createdBy === body.createdBy),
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
    if (method === 'POST' && pathname.endsWith('/batchPublish')) {
      capture.publishBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchUnPublish')) {
      capture.unpublishBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchUpdateStatus')) {
      capture.statusBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'POST' && pathname.endsWith('/batchUpdateClassifications')) {
      capture.classBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    if (method === 'GET' && pathname.endsWith('/getMetricClassifications')) {
      return route.fulfill({ json: envelope(['分类甲', '分类乙']) });
    }
    if (method === 'GET' && pathname.includes('/getMetricsToCreateNewMetric/')) {
      return route.fulfill({ json: envelope([]) });
    }
    if (method === 'GET' && /\/getMetric\/\d+$/.test(pathname)) {
      const id = Number(pathname.split('/').pop());
      return route.fulfill({ json: envelope(id === 21 ? structuredClone(exploreMetric) : metrics.find((row) => row.id === id) ?? null) });
    }
    if (method === 'GET' && pathname.endsWith('/getDrillDownDimension')) {
      return route.fulfill({ json: envelope([{ dimensionId: 5, inheritedFromModel: false }]) });
    }
    if (method === 'POST' && pathname.endsWith('/updateMetric')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.updateBodies.push(body);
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
    return route.fallback();
  });

  await page.route('**/api/semantic/query/**', (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() !== 'POST') {
      return route.fallback();
    }
    if (pathname.endsWith('/downloadBatch/metric')) {
      capture.downloadBatchBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(null) });
    }
    if (pathname.endsWith('/download/metric')) {
      capture.structDownloadBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(null) });
    }
    if (pathname.endsWith('/query/metric') || pathname.endsWith('/query/metric/') || pathname === '/api/semantic/query/metric') {
      capture.structBodies.push((request.postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(structuredClone(structResp)) });
    }
    return route.fallback();
  });

  await page.route('**/api/semantic/dimension/queryDimension', (route) => {
    const body = (route.request().postDataJSON() ?? {}) as { ids?: number[] };
    const list =
      body.ids && body.ids.length > 0
        ? [{ id: 5, name: '维度日期占位', bizName: 'dim_date_placeholder', modelId: 11 }]
        : [
            { id: 5, name: '维度日期占位', bizName: 'dim_date_placeholder', modelId: 11 },
            { id: 6, name: '维度类别占位', bizName: 'dim_kind_placeholder', modelId: 11 },
          ];
    return route.fulfill({ json: envelope({ list }) });
  });

  await page.route('**/api/semantic/dimension/queryDimValue', (route) => {
    const body = (route.request().postDataJSON() ?? {}) as { dimensionBizName?: string };
    const key = body.dimensionBizName ?? 'dim_date_placeholder';
    capture.dimValueBodies.push(body);
    return route.fulfill({
      json: envelope({ resultList: [{ [key]: '占位值甲' }, { [key]: '占位值乙' }] }),
    });
  });

  await page.route('**/api/semantic/collect/**', (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'POST' && pathname.endsWith('/createCollectionIndicators')) {
      capture.collectBodies.push({
        ...(request.postDataJSON() ?? {}),
        endpoint: 'create',
      });
      return route.fulfill({ json: envelope(true) });
    }
    if (request.method() === 'POST' && pathname.endsWith('/deleteCollectionIndicators')) {
      capture.collectBodies.push({
        ...(request.postDataJSON() ?? {}),
        endpoint: 'delete',
      });
      return route.fulfill({ json: envelope(true) });
    }
    return route.fallback();
  });

  await page.route('**/api/semantic/domain/getDomainList', (route) =>
    route.fulfill({
      json: envelope([{ id: 1, name: '占位域甲', bizName: 'placeholder_a', parentId: 0 }]),
    }),
  );
  await page.route('**/api/semantic/model/getModel/*', (route) =>
    route.fulfill({
      json: envelope(
        structuredClone({
          id: 11,
          name: '占位模型甲',
          bizName: 'placeholder_model_a',
          domainId: 1,
          modelDetail: {
            queryType: 'table_query',
            measures: [{ bizName: 'field_price', name: '度量价格占位', agg: 'sum' }],
            fields: [{ fieldName: 'field_price', dataType: 'DECIMAL' }],
          },
        }),
      ),
    }),
  );
  await page.route('**/api/semantic/model/getAllModelByDomainId*', (route) =>
    route.fulfill({ json: envelope([]) }),
  );
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({ json: envelope({ name: '占位人甲', superAdmin: 1 }) }),
  );
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

test.describe('P5-1 指标市场与指标探索', () => {
  // 用例 1:市场渲染+筛选 body 断言(isPublish:1 恒在+sensitiveLevel/domainIds/createdBy/hasCollect 映射)
  test('市场筛选请求体映射', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric');

    await expect(page.getByTestId('metric-market-row-101')).toContainText('占位指标批101');
    await expect(page.getByTestId('metric-market-total')).toContainText('共 5 个指标');
    await expect
      .poll(() => capture.marketBodies.at(-1))
      .toMatchObject({ current: 1, pageSize: 20, isPublish: 1 });

    await page.getByTestId('metric-market-sensitive-filter').selectOption('1');
    await expect.poll(() => capture.marketBodies.at(-1)).toMatchObject({ sensitiveLevel: 1, isPublish: 1 });

    await page.getByTestId('metric-market-domain-filter').selectOption('1');
    await expect.poll(() => capture.marketBodies.at(-1)).toMatchObject({ domainIds: [1] });

    await page.getByTestId('metric-market-show-filter').selectOption('onlyShowMe');
    await expect.poll(() => capture.marketBodies.at(-1)).toMatchObject({ createdBy: '占位人甲' });

    await page.getByTestId('metric-market-show-filter').selectOption('hasCollect');
    await expect.poll(() => capture.marketBodies.at(-1)).toMatchObject({ hasCollect: true });

    await page.getByTestId('metric-market-search').fill('placeholder_market_103');
    await page.getByTestId('metric-market-search-btn').click();
    await expect.poll(() => capture.marketBodies.at(-1)).toMatchObject({ key: 'placeholder_market_103' });
    await expect(page.getByTestId('metric-market-row-103')).toBeVisible();
  });

  // 用例 2:行发布/下架/删除两步(batchPublish|UnPublish {ids:[id]}+DELETE deleteMetric/{id})
  test('行发布下架与删除两步', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric');

    await page.getByTestId('metric-market-more-101').click();
    await expect(page.getByTestId('metric-market-publish-101')).toHaveText('下架');
    await page.getByTestId('metric-market-publish-101').click();
    await expect.poll(() => capture.unpublishBodies.at(-1)).toEqual({ ids: [101] });

    await page.getByTestId('metric-market-more-103').click();
    await expect(page.getByTestId('metric-market-publish-103')).toHaveText('下架');
    await page.getByTestId('metric-market-publish-103').click();
    await expect.poll(() => capture.unpublishBodies.at(-1)).toEqual({ ids: [103] });

    await page.getByTestId('metric-market-more-101').click();
    await page.getByTestId('metric-market-delete-101').click();
    await expect(page.getByTestId('metric-market-delete-modal')).toBeVisible();
    await page.getByTestId('metric-market-delete-cancel').click();
    await expect(page.getByTestId('metric-market-delete-modal')).toHaveCount(0);
    expect(capture.deleteIds).toEqual([]);

    await page.getByTestId('metric-market-more-101').click();
    await page.getByTestId('metric-market-delete-101').click();
    await page.getByTestId('metric-market-delete-confirm').click();
    await expect.poll(() => capture.deleteIds).toEqual([101]);
  });

  // 用例 3:批量条(勾选含非 hasAdminRes 行→启停/删除禁用;发布/取消发布/分类可用)
  test('批量条权限门控与动作体', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric');

    // 全选含 102(hasAdminRes=false)→启停/删除禁用
    await page.getByTestId('metric-market-select-all').check();
    await expect(page.getByTestId('metric-market-batch-enable')).toBeDisabled();
    await expect(page.getByTestId('metric-market-batch-delete')).toBeDisabled();
    await expect(page.getByTestId('metric-market-batch-publish')).toBeEnabled();

    // 只选有权行→动作放行
    await page.getByTestId('metric-market-select-102').uncheck();
    await page.getByTestId('metric-market-select-104').uncheck();
    await page.getByTestId('metric-market-select-105').uncheck();
    await page.getByTestId('metric-market-batch-enable').click();
    await expect.poll(() => capture.statusBodies.at(-1)).toEqual({ ids: [101, 103], status: 1 });

    await page.getByTestId('metric-market-batch-unpublish').click();
    await expect.poll(() => capture.unpublishBodies.at(-1)).toEqual({ ids: [101, 103] });
  });

  // 用例 4:批量分类模态(GET 候选+POST {ids,classifications})
  test('批量分类', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric');

    await page.getByTestId('metric-market-select-101').check();
    await page.getByTestId('metric-market-select-103').check();
    await page.getByTestId('metric-market-batch-addClass').click();
    await expect(page.getByTestId('metric-market-class-modal')).toBeVisible();
    await expect(page.getByTestId('metric-market-class-existing')).toContainText('分类甲');

    await page.getByTestId('metric-market-class-input').fill('分类占位新');
    await page.getByTestId('metric-market-class-confirm').click();
    await expect
      .poll(() => capture.classBodies.at(-1))
      .toEqual({ ids: [101, 103], classifications: ['分类占位新'] });
  });

  // 用例 5:批量下载区间模态(DAY|MONTH period 大写进 dateInfo)
  test('批量下载日期区间与周期', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric');

    await page.getByTestId('metric-market-select-101').check();
    await page.getByTestId('metric-market-batch-download').click();
    await page.getByTestId('metric-market-download-start').fill('2026-12-01');
    await page.getByTestId('metric-market-download-end').fill('2026-12-27');
    await page.getByTestId('metric-market-download-period').selectOption('MONTH');
    await page.getByTestId('metric-market-download-confirm').click();
    await expect
      .poll(() => capture.downloadBatchBodies.at(-1))
      .toEqual({
        metricIds: [101],
        dateInfo: { dateMode: 'BETWEEN', startDate: '2026-12-01', endDate: '2026-12-27', period: 'MONTH' },
      });
  });

  // 用例 6:卡片视图(URL search params 持久化+卡片点击跳探索+卡片编辑跳编辑)
  test('卡片视图切换与跳转', async ({ page }) => {
    await installMarketRoutes(page);
    await page.goto('/metric');

    await page.getByTestId('metric-market-view-card').click();
    await expect(page).toHaveURL(/\/metric\?view=card$/);
    await expect(page.getByTestId('metric-market-card-101')).toBeVisible();

    await page.getByTestId('metric-market-card-101').click();
    await expect(page).toHaveURL(/\/metric\/detail\/101$/);
    await expect(page.getByTestId('metric-explore-page')).toBeVisible();
  });

  // 用例 7:编辑深链别名 /model/metric/edit/{id}(getMetric 归位 domainId/modelId→保存回列表拼跳转)
  test('无 domainId 段编辑深链归位', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/model/metric/edit/21');

    await expect(page.getByTestId('metric-editor-page')).toBeVisible();
    await expect(page.getByTestId('metric-editor-name')).toHaveValue('占位指标甲');
    await page.getByTestId('metric-editor-alias').fill('别名甲,别名乙,占位新增');
    await page.getByTestId('metric-editor-save').click();
    await expect
      .poll(() => capture.updateBodies.at(-1))
      .toMatchObject({ id: 21, modelId: 11, domainId: 1 });
    await expect(page).toHaveURL(/\/model\/model\/1\/11\?tab=metric$/);
  });

  // 用例 8:探索页 hydrate 三查询链 settle+自动首查 struct body(dateInfo/orders/limit 2000)
  test('探索页 hydrate 与首查体', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric/detail/21');

    await expect(page.getByTestId('metric-explore-title')).toContainText('占位指标甲');
    // 定义信息(MetricBasicInfo 等价):表达式行+MEASURE 度量清单(bizName/constraint/agg 列)
    await expect(page.getByTestId('metric-explore-define-type')).toHaveText('按度量');
    await expect(page.getByTestId('metric-explore-page')).toContainText('field_price * 2');
    await expect(page.getByTestId('metric-explore-define-table')).toContainText('field_price');
    await expect(page.getByTestId('metric-explore-define-table')).toContainText('day >= "2026-01-01"');
    // 自动首查体逐键
    await expect
      .poll(() => capture.structBodies.at(-1))
      .toMatchObject({
        domainId: 1,
        metricIds: [21],
        dimensionIds: [],
        filters: [],
        orders: [{ column: 'sys_imp_date', direction: 'desc' }],
        limit: 2000,
        nativeQuery: false,
        isTransform: false,
        dateInfo: {
          dateMode: 'BETWEEN',
          dateList: [],
          unit: 7,
          groupByDate: true,
          period: 'DAY',
          text: 'null',
        },
      });
    // 趋势图(SVG)+明细表(3 行)
    await expect(page.getByTestId('metric-explore-chart')).toBeVisible();
    await expect(page.getByTestId('metric-explore-series-0')).toBeVisible();
    await expect(page.getByTestId('metric-explore-table')).toContainText('2026-12-27');
  });

  // 用例 9:日期区间 select+维度下钻勾选→查询体 dateInfo/dimensionIds
  test('日期区间与维度下钻进查询体', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric/detail/21');
    await expect(page.getByTestId('metric-explore-chart')).toBeVisible();

    await page.getByTestId('metric-explore-range').selectOption('30');
    await page.getByTestId('metric-explore-drill-opt-dim_date_placeholder').click();
    await page.getByTestId('metric-explore-query').click();
    await expect
      .poll(() => capture.structBodies.at(-1))
      .toMatchObject({ dimensionIds: [5], dateInfo: { period: 'DAY' } });
    const last = capture.structBodies.at(-1) as
      | { dateInfo?: { startDate?: string; endDate?: string } }
      | undefined;
    expect(last?.dateInfo?.startDate).toBeTruthy();
    expect(last?.dateInfo?.endDate).toBeTruthy();
  });

  // 用例 10:维度筛选增删行+queryDimValue 远程搜索+filters AND 组进查询体
  test('维度筛选行与值候选', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric/detail/21');
    await expect(page.getByTestId('metric-explore-chart')).toBeVisible();

    await page.getByTestId('metric-explore-filter-add').click();
    await page.getByTestId('metric-explore-filter-dim-0').selectOption('dim_date_placeholder');
    await expect(page.getByTestId('metric-explore-filter-pick-0')).toBeEnabled();
    await page.getByTestId('metric-explore-filter-value-0').fill('占位值');
    await page.getByTestId('metric-explore-filter-pick-0').click();
    await expect
      .poll(() => capture.dimValueBodies.at(-1))
      .toMatchObject({ dimensionBizName: 'dim_date_placeholder', value: '占位值', modelId: 11, limit: 50 });
    // datalist 候选两条(远程搜索结果)
    await expect(page.locator('#metric-explore-dimvalues-0 option')).toHaveCount(2);
    await page.getByTestId('metric-explore-filter-value-0').fill('占位值甲');

    // 第二行(AND 组)+删行
    await page.getByTestId('metric-explore-filter-add').click();
    await page.getByTestId('metric-explore-filter-dim-1').selectOption('dim_date_placeholder');
    await page.getByTestId('metric-explore-filter-value-1').fill('占位值乙');
    await page.getByTestId('metric-explore-filter-remove-0').click();
    await expect(page.getByTestId('metric-explore-filter-value-0')).toHaveValue('占位值乙');

    await page.getByTestId('metric-explore-query').click();
    // IN 操作符值=逗号拆分进数组(runQuery 语义);单值拆后即单元素数组
    await expect
      .poll(() => capture.structBodies.at(-1))
      .toMatchObject({
        filters: [{ bizName: 'dim_date_placeholder', value: ['占位值乙'], operator: 'IN' }],
      });
  });

  // 用例 11:下载按钮(struct 同体 blob)+权限提示条(queryAuthorization.message)+转置重查
  test('探索下载与权限提示条', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    // LIFO:后注册的精确路由覆盖默认 struct 响应,携带权限提示(覆盖路由同样入 capture)
    await page.route('**/api/semantic/query/metric', (route) => {
      capture.structBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({
        json: envelope({
          ...structuredClone(structResp),
          queryAuthorization: { message: '占位权限提示' },
        }),
      });
    });
    await page.goto('/metric/detail/21');

    await expect(page.getByTestId('metric-explore-auth')).toHaveText('占位权限提示');
    await expect(page.getByTestId('metric-explore-download')).toBeEnabled();
    await page.getByTestId('metric-explore-download').click();
    await expect
      .poll(() => capture.structDownloadBodies.at(-1))
      .toMatchObject({ metricIds: [21], limit: 2000 });

    await page.getByTestId('metric-explore-transform').click();
    await expect
      .poll(() => capture.structBodies.at(-1))
      .toMatchObject({ isTransform: true });
  });

  // 用例 12:下钻关系模态直落 updateMetric+收藏星 collect create/delete
  test('下钻关系模态与收藏星', async ({ page }) => {
    const capture = await installMarketRoutes(page);
    await page.goto('/metric/detail/21');
    await expect(page.getByTestId('metric-explore-chart')).toBeVisible();

    // 收藏星:initState=isCollect=0→☆;点击→create;再点→delete
    await page.getByTestId('metric-explore-star').click();
    await expect
      .poll(() => capture.collectBodies.at(-1))
      .toMatchObject({ collectId: 21, type: 'metric', endpoint: 'create' });
    await page.getByTestId('metric-explore-star').click();
    await expect
      .poll(() => capture.collectBodies.at(-1))
      .toMatchObject({ collectId: 21, type: 'metric', endpoint: 'delete' });

    // 下钻模态:候选项=模型全量维度(id 5/6),直落 updateMetric 整行 spread
    await page.getByTestId('metric-explore-drill-open').click();
    await expect(page.getByTestId('metric-explore-drill-modal')).toBeVisible();
    await expect(page.getByTestId('metric-explore-drill-dim-5')).toBeChecked();
    await page.getByTestId('metric-explore-drill-dim-6').check();
    await page.getByTestId('metric-explore-drill-confirm').click();
    await expect
      .poll(() => capture.updateBodies.at(-1))
      .toMatchObject({
        id: 21,
        relateDimension: { drillDownDimensions: [{ dimensionId: 5 }, { dimensionId: 6 }] },
      });
  });
});
