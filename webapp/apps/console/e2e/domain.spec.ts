// 语义建模·主题域目录 GWT 用例(p4a-1 任务包 §6 用例 1-8)。
// API 用 page.route 拦截(LIFO 注册序:通配 fallback 先注册、精确路由后注册);
// 有状态副本按后端语义模拟(平铺列表客户端建树/term domainId 过滤+queryKey like/
// deleteBatch 取 ids/dataSet PUT 整对象生效)。红线:fixture 全占位串,零真实业务内容;
// 断言只查请求体键集与结构,不含密钥。
import { expect, type Page, test } from '@playwright/test';
import { orgTreeFixture, userListFixture } from '../src/mocks/agent-fixtures';
import type { DataSetRow, DomainRow, TermRow } from '../src/features/domain/api';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

// 四域:顶层甲(公开/可编辑/有数据集)/顶层乙(受限/可编辑)/顶层丙(只读)/子域甲(挂顶层甲)。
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
    id: 2,
    name: '占位域乙',
    bizName: 'placeholder_b',
    description: '占位描述乙',
    parentId: 0,
    isOpen: 0,
    admins: ['占位管理员乙'],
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
  {
    id: 4,
    name: '占位子域甲',
    bizName: 'placeholder_child_a',
    description: '占位子域描述',
    parentId: 1,
    isOpen: 1,
    admins: [],
    adminOrgs: [],
    viewers: [],
    viewOrgs: [],
    hasEditPermission: true,
    hasModel: false,
  },
];

// 三数据集覆盖 status 1|2|1(已启用/已停用/已启用)。
const dataSetRowsFixture: DataSetRow[] = [
  { id: 11, domainId: 1, name: '占位数据集甲', bizName: 'ds_a', alias: '占位别名甲', description: '占位口径甲', status: 1, createdBy: '占位人甲', updatedAt: '2026-12-20 10:00:00' },
  { id: 12, domainId: 1, name: '占位数据集乙', bizName: 'ds_b', alias: '', description: '占位口径乙', status: 2, createdBy: '占位人乙', updatedAt: '2026-12-21 11:30:00' },
  { id: 13, domainId: 1, name: '占位数据集丙', bizName: 'ds_c', alias: '', description: '', status: 1, createdBy: '占位人丙', updatedAt: '2026-12-22 09:00:00' },
];

// 三术语含 alias 数组(后端契约 alias: string[])。
const termRowsFixture: TermRow[] = [
  { id: 21, domainId: 1, name: '占位指标甲', description: '占位口径甲', alias: ['占位别名甲', '占位别名乙'], createdBy: '占位人甲', updatedAt: '2026-12-20 10:00:00' },
  { id: 22, domainId: 1, name: '占位指标乙', description: '占位口径乙', alias: [], createdBy: '占位人乙', updatedAt: '2026-12-21 11:30:00' },
  { id: 23, domainId: 1, name: '占位指标丙', description: '占位口径丙', alias: ['占位别名丙'], createdBy: '占位人丙', updatedAt: '2026-12-22 09:00:00' },
];

type Capture = {
  createBodies: Record<string, unknown>[];
  updateBodies: Record<string, unknown>[];
  deleteIds: number[];
  termSaves: Record<string, unknown>[];
  termBatchIds: number[][];
  dataSetToggles: Record<string, unknown>[];
  dataSetDeletes: number[];
};

/** 有状态副本;注册序 LIFO:通配 dispatch 先注册(fallback 兜底),精确路由后注册(优先命中)。 */
async function installDomainRoutes(
  page: Page,
  seedDomains: DomainRow[] = domainRowsFixture,
): Promise<Capture> {
  const domains = seedDomains.map((row) => ({ ...row }));
  const dataSets = dataSetRowsFixture.map((row) => ({ ...row }));
  const terms = termRowsFixture.map((row) => ({ ...row }));
  const capture: Capture = {
    createBodies: [],
    updateBodies: [],
    deleteIds: [],
    termSaves: [],
    termBatchIds: [],
    dataSetToggles: [],
    dataSetDeletes: [],
  };

  // ---- 域:DELETE deleteDomain/{id}(** 收双段尾 /deleteDomain/{id};非 DELETE fallback)----
  await page.route('**/api/semantic/domain/**', (route) => {
    if (route.request().method() !== 'DELETE') {
      return route.fallback();
    }
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    capture.deleteIds.push(id);
    const index = domains.findIndex((row) => row.id === id);
    if (index >= 0) {
      domains.splice(index, 1);
    }
    return route.fulfill({ json: envelope(true) });
  });

  // ---- 数据集:通配带尾段(GET 列表/DELETE /{id})先注册,精确根路径(PUT 整对象)后注册优先
  // (Playwright glob * 不跨 /:尾段 /getDataSetList 必须用 /* 形态,PUT 无尾段用精确根——P3-4 同坑)----
  await page.route('**/api/semantic/dataSet/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'GET' && url.pathname.endsWith('/getDataSetList')) {
      const domainId = Number(url.searchParams.get('domainId'));
      return route.fulfill({ json: envelope(dataSets.filter((row) => row.domainId === domainId)) });
    }
    if (method === 'DELETE') {
      const id = Number(url.pathname.split('/').pop());
      capture.dataSetDeletes.push(id);
      const index = dataSets.findIndex((row) => row.id === id);
      if (index >= 0) {
        dataSets.splice(index, 1);
      }
      return route.fulfill({ json: envelope(true) });
    }
    return route.fallback();
  });
  await page.route('**/api/semantic/dataSet', (route) => {
    if (route.request().method() !== 'PUT') {
      return route.fallback();
    }
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    capture.dataSetToggles.push(body);
    const index = dataSets.findIndex((row) => row.id === body.id);
    if (index >= 0) {
      dataSets[index] = body as unknown as DataSetRow;
    }
    return route.fulfill({ json: envelope(true) });
  });

  // ---- 术语:带尾段(POST saveOrUpdate/deleteBatch)先注册,根路径+查询串(GET)后注册优先 ----
  await page.route('**/api/semantic/term/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'POST') {
      return route.fallback();
    }
    if (url.pathname.endsWith('/saveOrUpdate')) {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.termSaves.push(body);
      if (body.id != null) {
        const index = terms.findIndex((row) => row.id === body.id);
        if (index >= 0) {
          terms[index] = { ...terms[index], ...body } as TermRow;
        }
      } else {
        const id = Math.max(0, ...terms.map((row) => row.id ?? 0)) + 1;
        terms.push({ ...body, id } as TermRow);
      }
      return route.fulfill({ json: envelope(true) });
    }
    if (url.pathname.endsWith('/deleteBatch')) {
      const body = (request.postDataJSON() ?? {}) as { ids?: number[] };
      const ids = body.ids ?? [];
      capture.termBatchIds.push(ids);
      for (const id of ids) {
        const index = terms.findIndex((row) => row.id === id);
        if (index >= 0) {
          terms.splice(index, 1);
        }
      }
      return route.fulfill({ json: envelope(true) });
    }
    return route.fallback();
  });
  await page.route('**/api/semantic/term*', (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      return route.fallback();
    }
    const url = new URL(request.url());
    const domainId = Number(url.searchParams.get('domainId'));
    const queryKey = url.searchParams.get('queryKey') ?? '';
    let list = terms.filter((row) => row.domainId === domainId);
    if (queryKey) {
      list = list.filter(
        (row) =>
          (row.name ?? '').includes(queryKey) ||
          (row.alias ?? []).join(',').includes(queryKey),
      );
    }
    return route.fulfill({ json: envelope(list) });
  });

  // ---- 域:精确三路由(后注册优先)----
  await page.route('**/api/semantic/domain/getDomainList', (route) =>
    route.fulfill({ json: envelope(domains) }),
  );
  await page.route('**/api/semantic/domain/createDomain', (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    capture.createBodies.push(body);
    const id = Math.max(0, ...domains.map((row) => row.id ?? 0)) + 1;
    const row = {
      isOpen: 0,
      admins: [],
      adminOrgs: [],
      viewers: [],
      viewOrgs: [],
      hasEditPermission: true,
      hasModel: false,
      ...body,
      id,
    } as DomainRow;
    domains.push(row);
    return route.fulfill({ json: envelope(row) });
  });
  await page.route('**/api/semantic/domain/updateDomain', (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    capture.updateBodies.push(body);
    const index = domains.findIndex((row) => row.id === body.id);
    if (index >= 0) {
      domains[index] = { ...domains[index], ...body } as DomainRow;
    }
    return route.fulfill({ json: envelope(true) });
  });

  // ---- 权限选择器数据源 + 遥测 ----
  await page.route('**/api/auth/user/getUserList', (route) =>
    route.fulfill({ json: envelope(userListFixture) }),
  );
  await page.route('**/api/auth/user/getOrganizationTree', (route) =>
    route.fulfill({ json: envelope(orgTreeFixture) }),
  );
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

test.describe('语义建模 /model', () => {
  // 用例 1:树渲染与域切换(平铺建树+默认选中+search params+树搜索)
  test('树渲染与域切换', async ({ page }) => {
    await installDomainRoutes(page);
    await page.goto('/model');
    await expect(page.getByTestId('domain-count')).toHaveText('共 4 个主题域');
    // 默认选中第一棵顶层树节点(域甲),域头/数据集计数刷新
    await expect(page.getByTestId('domain-node-1')).toBeVisible();
    await expect(page.getByTestId('domain-node-4')).toBeVisible();
    await expect(page.getByTestId('domain-head')).toContainText('占位域甲');
    await expect(page.getByTestId('domain-head-count')).toHaveText('3 数据集');
    await expect.poll(() => page.url()).toContain('domainId=1');

    // 切换到域乙:search params 更新+域头/计数刷新(域乙无数据集)
    await page.getByTestId('domain-node-2').click();
    await expect.poll(() => page.url()).toContain('domainId=2');
    await expect(page.getByTestId('domain-head')).toContainText('占位域乙');
    await expect(page.getByTestId('domain-head-count')).toHaveText('0 数据集');

    // 树搜索:命中子域时保留父域,其余顶层隐藏
    await page.getByTestId('domain-tree-search').fill('占位子域');
    await expect(page.getByTestId('domain-node-1')).toBeVisible();
    await expect(page.getByTestId('domain-node-4')).toBeVisible();
    await expect(page.getByTestId('domain-node-2')).toHaveCount(0);
    await expect(page.getByTestId('domain-node-3')).toHaveCount(0);
  });

  // 用例 2:主题域 CRUD(新建恰四键/编辑整对象十键防覆盖/删除两步)
  test('主题域新建编辑与两步删除', async ({ page }) => {
    const capture = await installDomainRoutes(page);
    await page.goto('/model');

    // 新建:保存体恰四键,创建后选中新域
    await page.getByTestId('domain-create').click();
    await expect(page.getByTestId('domain-modal')).toBeVisible();
    await page.getByTestId('domain-field-name').fill('占位域新');
    await page.getByTestId('domain-field-bizname').fill('placeholder_new');
    await page.getByTestId('domain-field-description').fill('占位描述新');
    await page.getByTestId('domain-modal-submit').click();
    await expect.poll(() => capture.createBodies.at(-1)).toEqual({
      name: '占位域新',
      bizName: 'placeholder_new',
      description: '占位描述新',
      parentId: 0,
    });
    await expect.poll(() => page.url()).toContain('domainId=5');
    await expect(page.getByTestId('domain-node-5')).toBeVisible();
    await expect(page.getByTestId('domain-count')).toHaveText('共 5 个主题域');

    // 编辑:回填+改名;保存体恰十键,权限字段保留行基线(整对象覆盖防清空)
    await page.goto('/model?domainId=1');
    await page.getByTestId('domain-node-1').hover();
    await page.getByTestId('domain-node-edit-1').click();
    await expect(page.getByTestId('domain-modal')).toContainText('编辑主题域');
    await expect(page.getByTestId('domain-field-name')).toHaveValue('占位域甲');
    await expect(page.getByTestId('domain-field-bizname')).toHaveValue('placeholder_a');
    await page.getByTestId('domain-field-name').fill('占位域甲改');
    await page.getByTestId('domain-modal-submit').click();
    await expect.poll(() => capture.updateBodies.at(-1)).toEqual({
      id: 1,
      name: '占位域甲改',
      bizName: 'placeholder_a',
      description: '占位描述甲',
      parentId: 0,
      isOpen: 1,
      viewers: [],
      viewOrgs: [],
      admins: ['占位管理员甲'],
      adminOrgs: [],
    });
    await expect(page.getByTestId('domain-head')).toContainText('占位域甲改');

    // 删除两步:取消无变化;确认行消失+计数刷新
    await page.getByTestId('domain-node-2').hover();
    await page.getByTestId('domain-node-delete-2').click();
    await expect(page.getByTestId('domain-delete-modal')).toContainText('占位域乙');
    await page.getByTestId('domain-delete-cancel').click();
    await expect(page.getByTestId('domain-node-2')).toBeVisible();
    await page.getByTestId('domain-node-2').hover();
    await page.getByTestId('domain-node-delete-2').click();
    await page.getByTestId('domain-delete-confirm').click();
    await expect(page.getByTestId('domain-node-2')).toHaveCount(0);
    await expect(page.getByTestId('domain-count')).toHaveText('共 4 个主题域');
    expect(capture.deleteIds).toEqual([2]);
  });

  // 用例 3:数据集列表与筛选(渲染/搜索 name+bizName/状态三档/双视图)
  test('数据集列表与筛选', async ({ page }) => {
    await installDomainRoutes(page);
    await page.goto('/model?domainId=1');
    // 默认卡片视图
    await expect(page.getByTestId('dataset-card-11')).toBeVisible();
    await expect(page.getByTestId('dataset-card-12')).toBeVisible();
    await expect(page.getByTestId('dataset-card-13')).toBeVisible();

    // 搜索命中 name
    await page.getByTestId('dataset-search').fill('占位数据集乙');
    await expect(page.getByTestId('dataset-card-12')).toBeVisible();
    await expect(page.getByTestId('dataset-card-11')).toHaveCount(0);
    // 搜索命中 bizName
    await page.getByTestId('dataset-search').fill('ds_a');
    await expect(page.getByTestId('dataset-card-11')).toBeVisible();
    await expect(page.getByTestId('dataset-card-12')).toHaveCount(0);
    await page.getByTestId('dataset-search').fill('');

    // 状态筛选:已停用
    await page.getByTestId('dataset-status').selectOption('2');
    await expect(page.getByTestId('dataset-card-12')).toBeVisible();
    await expect(page.getByTestId('dataset-card-11')).toHaveCount(0);
    await page.getByTestId('dataset-status').selectOption('');

    // 切列表视图:行渲染,卡片消失
    await page.getByTestId('dataset-view-table').click();
    await expect(page.getByTestId('dataset-row-11')).toBeVisible();
    await expect(page.getByTestId('dataset-row-13')).toBeVisible();
    await expect(page.getByTestId('dataset-card-11')).toHaveCount(0);
    await page.getByTestId('dataset-view-card').click();
    await expect(page.getByTestId('dataset-card-11')).toBeVisible();
  });

  // 用例 4:数据集启停与删除(PUT 整对象 status 翻转/删除两步+计数刷新)
  test('数据集启停与删除', async ({ page }) => {
    const capture = await installDomainRoutes(page);
    await page.goto('/model?domainId=1');

    // 启用→停用:PUT body 整对象+status 翻转
    const dsSwitch = page.getByTestId('dataset-card-11').getByRole('switch');
    await expect(dsSwitch).toBeChecked();
    await dsSwitch.click();
    await expect.poll(() => capture.dataSetToggles.at(-1)).toMatchObject({ id: 11, name: '占位数据集甲', bizName: 'ds_a', status: 2 });
    await expect(dsSwitch).not.toBeChecked();
    await dsSwitch.click();
    await expect.poll(() => capture.dataSetToggles.at(-1)).toMatchObject({ id: 11, status: 1 });
    await expect(dsSwitch).toBeChecked();

    // 删除两步:取消无变化;确认行消失+域头计数刷新
    await page.getByTestId('dataset-more-12').click();
    await page.getByTestId('dataset-delete-12').click();
    await expect(page.getByTestId('dataset-delete-modal')).toContainText('占位数据集乙');
    await page.getByTestId('dataset-delete-cancel').click();
    await expect(page.getByTestId('dataset-card-12')).toBeVisible();
    await page.getByTestId('dataset-more-12').click();
    await page.getByTestId('dataset-delete-12').click();
    await page.getByTestId('dataset-delete-confirm').click();
    await expect(page.getByTestId('dataset-card-12')).toHaveCount(0);
    await expect(page.getByTestId('domain-head-count')).toHaveText('2 数据集');
    expect(capture.dataSetDeletes).toEqual([12]);
  });

  // 用例 5:术语管理(快速添加恰五键+全角逗号/编辑回填/queryKey 搜索/批量删除两步)
  test('术语快速添加编辑与批量删除', async ({ page }) => {
    const capture = await installDomainRoutes(page);
    await page.goto('/model?domainId=1&tab=termManage');
    await expect(page.getByTestId('term-row-21')).toBeVisible();
    await expect(page.getByTestId('term-row-22')).toBeVisible();
    await expect(page.getByTestId('term-row-23')).toBeVisible();

    // 快速添加:alias 全/半角逗号拆分+去重,保存体恰五键(新建无 id)
    await page.getByTestId('term-quick-name').fill('占位指标新');
    await page.getByTestId('term-quick-alias').fill('占位别名新, 占位别名新二，占位别名新');
    await page.getByTestId('term-quick-desc').fill('占位口径新');
    await page.getByTestId('term-quick-add').click();
    await expect.poll(() => capture.termSaves.at(-1)).toEqual({
      domainId: 1,
      name: '占位指标新',
      description: '占位口径新',
      alias: ['占位别名新', '占位别名新二'],
    });
    await expect(page.getByTestId('term-row-24')).toBeVisible();

    // 编辑模态:alias 数组拼回逗号回填;保存带 id
    await page.getByTestId('term-edit-21').click();
    await expect(page.getByTestId('term-modal')).toBeVisible();
    await expect(page.getByTestId('term-modal-name')).toHaveValue('占位指标甲');
    await expect(page.getByTestId('term-modal-alias')).toHaveValue('占位别名甲,占位别名乙');
    await page.getByTestId('term-modal-name').fill('占位指标甲改');
    await page.getByTestId('term-modal-save').click();
    await expect.poll(() => capture.termSaves.at(-1)).toEqual({
      id: 21,
      domainId: 1,
      name: '占位指标甲改',
      description: '占位口径甲',
      alias: ['占位别名甲', '占位别名乙'],
    });
    await expect(page.getByTestId('term-modal')).toHaveCount(0);

    // 搜索走后端 queryKey(命中别名)
    await page.getByTestId('term-search').fill('占位别名丙');
    await expect(page.getByTestId('term-row-23')).toBeVisible();
    await expect(page.getByTestId('term-row-21')).toHaveCount(0);
    await page.getByTestId('term-search').fill('');

    // 批量删除两步:勾选 22/23→确认→deleteBatch body {ids}
    await page.getByTestId('term-check-22').check();
    await page.getByTestId('term-check-23').check();
    await expect(page.getByTestId('term-batch-bar')).toContainText('已选 2 项');
    await page.getByTestId('term-batch-delete').click();
    await expect(page.getByTestId('term-delete-modal')).toBeVisible();
    await page.getByTestId('term-delete-cancel').click();
    await expect(page.getByTestId('term-row-22')).toBeVisible();
    await page.getByTestId('term-batch-delete').click();
    await page.getByTestId('term-delete-confirm').click();
    await expect(page.getByTestId('term-row-22')).toHaveCount(0);
    await expect(page.getByTestId('term-row-23')).toHaveCount(0);
    await expect(page.getByTestId('term-batch-bar')).toHaveCount(0);
    expect(capture.termBatchIds.at(-1)).toEqual([22, 23]);
  });

  // 用例 6:权限页签(只读域隐藏/显式保存恰十键/dirty 离开守卫)
  test('权限页签显式保存与离开守卫', async ({ page }) => {
    const capture = await installDomainRoutes(page);

    // 只读域(域丙):权限页签不渲染
    await page.goto('/model?domainId=3');
    await expect(page.getByTestId('domain-tab-permissonSetting')).toHaveCount(0);
    await expect(page.getByTestId('domain-tab-overview')).toBeVisible();

    // 受限域(域乙):双卡+viewers 可见;改公开→viewers 隐藏+dirty 徽标;显式保存恰十键
    await page.goto('/model?domainId=2&tab=permissonSetting');
    await expect(page.getByTestId('domain-perm-card-admin')).toBeVisible();
    await expect(page.getByTestId('domain-perm-viewers')).toBeVisible();
    await page.getByTestId('domain-perm-open').locator('input').check();
    await expect(page.getByTestId('domain-perm-viewers')).toHaveCount(0);
    await expect(page.getByTestId('domain-perm-dirty')).toBeVisible();
    await page.getByTestId('domain-perm-save').click();
    await expect.poll(() => capture.updateBodies.at(-1)).toEqual({
      id: 2,
      name: '占位域乙',
      bizName: 'placeholder_b',
      description: '占位描述乙',
      parentId: 0,
      isOpen: 1,
      viewers: [],
      viewOrgs: [],
      admins: ['占位管理员乙'],
      adminOrgs: [],
    });
    // 保存后 refetch,草稿=基线,dirty 徽标消失
    await expect(page.getByTestId('domain-perm-dirty')).toHaveCount(0);

    // 离开守卫:改回受限→切页签弹层;留下留在原页签;离开丢弃修改且不发保存
    await page.getByTestId('domain-perm-open').locator('input').uncheck();
    await expect(page.getByTestId('domain-perm-dirty')).toBeVisible();
    await page.getByTestId('domain-tab-overview').click();
    await expect(page.getByTestId('domain-leave-modal')).toBeVisible();
    await page.getByTestId('domain-leave-stay').click();
    await expect(page.getByTestId('domain-perm-save')).toBeVisible();
    await page.getByTestId('domain-tab-overview').click();
    await page.getByTestId('domain-leave-discard').click();
    await expect(page.getByTestId('dataset-tab')).toBeVisible();
    expect(capture.updateBodies).toHaveLength(1);
  });

  // 用例 7:子域工作台(p4b-1 变更:modelManage 页签无 parentId hidden 条件,子域可见
  // 并渲染模型页签;其余页签仍 hidden——legacy DomainManagerTab 同语义)
  test('子域工作台仅模型页签', async ({ page }) => {
    await installDomainRoutes(page);
    await page.route('**/api/semantic/model/**', (route) => {
      if (route.request().method() === 'GET' && new URL(route.request().url()).pathname.endsWith('/getModelList/4')) {
        return route.fulfill({ json: envelope([]) });
      }
      return route.fallback();
    });
    await page.goto('/model?domainId=4');
    await expect(page.getByTestId('domain-head')).toContainText('占位子域甲');
    await expect(page.getByTestId('domain-tab-modelManage')).toBeVisible();
    await expect(page.getByTestId('domain-tab-overview')).toHaveCount(0);
    await expect(page.getByTestId('domain-tab-termManage')).toHaveCount(0);
    await expect(page.getByTestId('domain-tab-permissonSetting')).toHaveCount(0);
    await expect(page.getByTestId('model-tab')).toBeVisible();
    await expect(page.getByTestId('model-empty')).toBeVisible();
  });

  // 用例 8:深链直落页签
  test('深链 domainId+tab', async ({ page }) => {
    await installDomainRoutes(page);
    await page.goto('/model?domainId=1&tab=termManage');
    await expect(page.getByTestId('term-tab')).toBeVisible();
    await expect(page.getByTestId('term-row-21')).toBeVisible();
    await expect.poll(() => page.url()).toContain('tab=termManage');
  });
});
