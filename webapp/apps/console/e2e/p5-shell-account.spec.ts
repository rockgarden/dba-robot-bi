// P5-2 应用壳+账户模态组 GWT 用例(任务包 §5 p5-shell-account.spec 规划 10 例)。
// API 用 page.route 拦截(auth/user 组+myDataList;红线:fixture 全占位串零真实业务名)。
// 写端点(register/updateUser/delete/resetPassword/generateToken/deleteUserToken)只捕获
// 请求体断言键集与形态,响应 200。401 呈现分流在 not-found-page.test.tsx(vitest)覆盖——
// e2e 无 loader 可抛 401,只验 404 分支。
import { expect, type Page, test } from '@playwright/test';
import type { MyDataItem, UserItem, UserTokenItem } from '../src/features/shell/api';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

const USERS: UserItem[] = [
  { id: 1, name: '占位管理员', displayName: '管理员占位', email: 'admin@x.example', isAdmin: 1, lastLogin: '2026-12-26 10:00:00' },
  { id: 2, name: '占位用户乙', isAdmin: 0 },
  { id: 3, name: '占位用户丙', email: '占位邮箱丙', isAdmin: 0 },
];

const TOKENS: UserTokenItem[] = [
  { id: 5, name: '占位令牌甲', token: 'aaaaabbbbbccccc', expireDate: '2027-12-31', createDate: '2026-12-01' },
];

const MY_DATA: MyDataItem[] = [
  {
    id: 11,
    name: '占位数据集甲',
    bizName: 'ds_placeholder_a',
    description: '占位描述甲',
    domainId: 1,
    domainName: '占位域甲',
    authorized: true,
    adminPermission: true,
  },
  {
    id: 12,
    name: '占位数据集乙',
    bizName: 'ds_placeholder_b',
    domainId: 1,
    domainName: '占位域甲',
    authorized: true,
    adminPermission: false,
  },
  {
    id: 13,
    name: '占位数据集丙',
    bizName: 'ds_placeholder_c',
    domainId: 2,
    domainName: '占位域乙',
    authorized: false,
    adminPermission: false,
  },
];

type ShellCapture = {
  getUserListNames: string[];
  registerBodies: Record<string, unknown>[];
  updateBodies: Record<string, unknown>[];
  deleteIds: number[];
  resetBodies: Record<string, unknown>[];
  generateBodies: Record<string, unknown>[];
  tokenDeleteIds: number[];
};

async function installShellRoutes(
  page: Page,
  opts: { superAdmin?: boolean; users?: UserItem[]; tokens?: UserTokenItem[]; myData?: MyDataItem[] } = {},
): Promise<ShellCapture> {
  const users = opts.users ?? USERS.map((row) => ({ ...row }));
  const tokens = opts.tokens ?? TOKENS.map((row) => ({ ...row }));
  const myData = opts.myData ?? MY_DATA.map((row) => ({ ...row }));
  const capture: ShellCapture = {
    getUserListNames: [],
    registerBodies: [],
    updateBodies: [],
    deleteIds: [],
    resetBodies: [],
    generateBodies: [],
    tokenDeleteIds: [],
  };

  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({
      json: envelope({ id: 1, name: '占位管理员', superAdmin: opts.superAdmin ?? true }),
    }),
  );

  await page.route('**/api/auth/user/getUserList*', (route) => {
    const name = new URL(route.request().url()).searchParams.get('name') ?? '';
    capture.getUserListNames.push(name);
    const filtered = name ? users.filter((row) => row.name.includes(name)) : users;
    return route.fulfill({ json: envelope(filtered) });
  });

  await page.route('**/api/auth/user/register', (route) => {
    capture.registerBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/auth/user/updateUser', (route) => {
    capture.updateBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/auth/user/delete/*', (route) => {
    capture.deleteIds.push(Number(route.request().url().split('/').pop()));
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/auth/user/resetPassword', (route) => {
    capture.resetBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/auth/user/getUserTokens', (route) =>
    route.fulfill({ json: envelope(tokens) }),
  );

  await page.route('**/api/auth/user/generateToken', (route) => {
    capture.generateBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/auth/user/deleteUserToken*', (route) => {
    capture.tokenDeleteIds.push(Number(new URL(route.request().url()).searchParams.get('tokenId')));
    return route.fulfill({ json: envelope(true) });
  });

  await page.route('**/api/semantic/dataSet/myDataList', (route) =>
    route.fulfill({ json: envelope(myData) }),
  );

  // 壳首屏当前用户之外的最小噪音抑制(/model 索引页会拉主题域目录)
  await page.route('**/api/semantic/domain/getDomainList', (route) =>
    route.fulfill({
      json: envelope([{ id: 1, name: '占位域甲', bizName: 'placeholder_a', parentId: 0 }]),
    }),
  );

  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

/** 顶栏账户菜单打开+菜单项点击(每用例独立页上下文,菜单默认收起)。 */
async function openAccountMenu(page: Page) {
  await page.getByTestId('shell-account-trigger').click();
  await page.getByTestId('shell-account-menu').waitFor({ state: 'visible' });
}

test.describe('P5-2 应用壳与账户模态组', () => {
  // 用例 1:顶栏渲染——logo+导航七项(P5-3 起 system 可用)+主题钮+账户触发器
  test('顶栏渲染导航七项 system 可用', async ({ page }) => {
    await installShellRoutes(page);
    await page.goto('/model');

    await expect(page.getByTestId('shell-account-trigger')).toBeVisible();
    for (const key of ['agent', 'plugin', 'model', 'metric', 'database', 'llm', 'system']) {
      await expect(page.getByTestId(`shell-nav-${key}`)).toBeVisible();
    }
    await expect(page.getByTestId('shell-nav-system')).toHaveClass(/s2-shell-nav-item/);
    await expect(page.getByTestId('shell-theme-toggle')).toBeVisible();
    // 主导航文案照抄 i18n(全角口径)
    await expect(page.getByTestId('shell-nav-model')).toHaveText('语义建模');
  });

  // 用例 2:导航跳转+高亮随路径切换(activeNavKey 最长前缀段边界)
  test('导航跳转与高亮切换', async ({ page }) => {
    await installShellRoutes(page);
    await page.goto('/model');

    await expect(page.getByTestId('shell-nav-model')).toHaveClass(/s2-shell-nav-active/);
    await page.getByTestId('shell-nav-metric').click();
    await expect(page).toHaveURL(/\/metric$/);
    await expect(page.getByTestId('shell-nav-metric')).toHaveClass(/s2-shell-nav-active/);
    await expect(page.getByTestId('shell-nav-model')).not.toHaveClass(/s2-shell-nav-active/);
  });

  // 用例 3:主题切换持久化(localStorage s2-console-theme+首屏 script 防闪烁)
  test('主题切换持久化', async ({ page }) => {
    await installShellRoutes(page);
    await page.goto('/model');

    await page.getByTestId('shell-theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  // 用例 4:账户菜单五项显隐——superAdmin 才有用户管理
  test('账户菜单五项 superAdmin 显隐', async ({ page }) => {
    await installShellRoutes(page, { superAdmin: true });
    await page.goto('/model');

    await openAccountMenu(page);
    for (const key of ['userManagement', 'myData', 'accessToken', 'changePassword', 'logout']) {
      await expect(page.getByTestId(`shell-menu-${key}`)).toBeVisible();
    }

    // Escape 收起菜单(键盘关闭语义)
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('shell-account-menu')).toHaveCount(0);
  });

  // 用例 4b:非 superAdmin 无用户管理项,系统设置导航项隐藏(P5-3 legacy 菜单过滤语义)
  test('非 superAdmin 无用户管理项与系统设置导航', async ({ page }) => {
    await installShellRoutes(page, { superAdmin: false });
    await page.goto('/model');

    await openAccountMenu(page);
    await expect(page.getByTestId('shell-menu-userManagement')).toHaveCount(0);
    await expect(page.getByTestId('shell-menu-myData')).toBeVisible();
    await expect(page.getByTestId('shell-menu-logout')).toBeVisible();
    await expect(page.getByTestId('shell-nav-system')).toHaveCount(0);
  });

  // 用例 5:用户管理列表+后端搜索(name query)+新增表单 register 体形态
  test('用户管理搜索与新增体形态', async ({ page }) => {
    const capture = await installShellRoutes(page);
    await page.goto('/model');

    await openAccountMenu(page);
    await page.getByTestId('shell-menu-userManagement').click();
    await expect(page.getByTestId('shell-usermgmt-table')).toBeVisible();
    await expect(page.getByTestId('shell-usermgmt-row-1')).toContainText('占位管理员');

    await page.getByTestId('shell-usermgmt-search').fill('占位用户乙');
    // fill 的 focus 先于 input:React Query refetchOnWindowFocus 会把当时活跃的
    // key='' 查询调度重取,其无参请求可能落在 name 请求之后(尾部被冲成 '')
    // ——故断言「发过带 name 的请求」而非「尾部=最新」(2026-12-28 时序 flake 修复)
    await expect.poll(() => capture.getUserListNames).toContain('占位用户乙');
    await expect(page.getByTestId('shell-usermgmt-row-2')).toBeVisible();
    await expect(page.getByTestId('shell-usermgmt-row-1')).toHaveCount(0);

    await page.getByTestId('shell-usermgmt-search').fill('');
    await page.getByTestId('shell-usermgmt-create').click();
    await page.getByTestId('shell-usermgmt-name').fill('占位用户丁');
    await page.getByTestId('shell-usermgmt-password').fill('123456');
    await page.getByTestId('shell-usermgmt-displayname').fill('显示名占位');
    await page.getByTestId('shell-usermgmt-email').fill('d@x.example');
    await page.getByTestId('shell-usermgmt-confirm').click();
    await expect.poll(() => capture.registerBodies.length).toBe(1);
    const body = capture.registerBodies[0] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['displayName', 'email', 'name', 'password'].sort());
    // password 必须是 legacy ECB 密文形态(非明文)
    expect(body.password).not.toBe('123456');
    expect(String(body.password)).toMatch(/^[A-Za-z0-9+/=]+$/);
    await expect(page.getByTestId('shell-usermgmt-form')).toHaveCount(0);
  });

  // 用例 6:编辑表单(name disabled+isAdmin 下拉→updateUser 体)+删除两步+isSelf 禁删
  test('用户编辑删除两步与自身禁删', async ({ page }) => {
    const capture = await installShellRoutes(page);
    await page.goto('/model');

    await openAccountMenu(page);
    await page.getByTestId('shell-menu-userManagement').click();
    await expect(page.getByTestId('shell-usermgmt-table')).toBeVisible();

    // isSelf:id 精确命中 current 1 → 禁删+title
    await expect(page.getByTestId('shell-usermgmt-delete-1')).toBeDisabled();
    await expect(page.getByTestId('shell-usermgmt-delete-1')).toHaveAttribute('title', '当前登录用户不可删除');

    // 编辑:name disabled 仍传,isAdmin 下拉仅编辑态
    await page.getByTestId('shell-usermgmt-edit-2').click();
    await expect(page.getByTestId('shell-usermgmt-name')).toBeDisabled();
    await expect(page.getByTestId('shell-usermgmt-name')).toHaveValue('占位用户乙');
    await expect(page.getByTestId('shell-usermgmt-isadmin')).toBeVisible();
    await page.getByTestId('shell-usermgmt-isadmin').selectOption('1');
    await page.getByTestId('shell-usermgmt-confirm').click();
    await expect.poll(() => capture.updateBodies.length).toBe(1);
    expect(capture.updateBodies[0] as Record<string, unknown>).toMatchObject({ id: 2, name: '占位用户乙', isAdmin: 1 });
    expect('password' in (capture.updateBodies[0] as Record<string, unknown>)).toBe(false);

    // 删除两步:行内确认后才 DELETE
    await page.getByTestId('shell-usermgmt-delete-3').click();
    await expect(page.getByTestId('shell-usermgmt-delete-confirm-3')).toBeVisible();
    await expect.poll(() => capture.deleteIds.length).toBe(0);
    await page.getByTestId('shell-usermgmt-delete-confirm-3').click();
    await expect.poll(() => capture.deleteIds).toEqual([3]);
  });

  // 用例 7:访问令牌——脱敏渲染+生成体(expireTime 毫秒差)+删除两步
  test('令牌脱敏生成与删除体', async ({ page }) => {
    const capture = await installShellRoutes(page);
    await page.goto('/model');

    await openAccountMenu(page);
    await page.getByTestId('shell-menu-accessToken').click();
    await expect(page.getByTestId('shell-tokens-table')).toBeVisible();
    await expect(page.getByTestId('shell-tokens-table')).toContainText('aaaaa********ccccc');

    await page.getByTestId('shell-tokens-create').click();
    await page.getByTestId('shell-tokens-name').fill('占位新令牌');
    await page.getByTestId('shell-tokens-expire').fill('2027-12-31');
    await page.getByTestId('shell-tokens-confirm').click();
    await expect.poll(() => capture.generateBodies.length).toBe(1);
    const body = capture.generateBodies[0] as { name?: string; expireTime?: number };
    expect(body.name).toBe('占位新令牌');
    // expireTime=过期日零点-当前毫秒差(正数且超过 300 天)
    expect(body.expireTime).toBeGreaterThan(300 * 86_400_000);

    await page.getByTestId('shell-tokens-delete-5').click();
    await expect(page.getByTestId('shell-tokens-delete-confirm-5')).toBeVisible();
    await page.getByTestId('shell-tokens-delete-confirm-5').click();
    await expect.poll(() => capture.tokenDeleteIds).toEqual([5]);
  });

  // 用例 8:修改密码——两次不一致前端拦(零请求);一致则体两键全 ECB 非明文
  test('修改密码校验与 ECB 体形态', async ({ page }) => {
    const capture = await installShellRoutes(page);
    await page.goto('/model');

    await openAccountMenu(page);
    await page.getByTestId('shell-menu-changePassword').click();
    await page.getByTestId('shell-password-old').fill('123456');
    await page.getByTestId('shell-password-new').fill('abc123');
    await page.getByTestId('shell-password-confirm').fill('abc124');
    await page.getByTestId('shell-password-submit').click();
    await expect(page.getByTestId('shell-password-error')).toBeVisible();
    await expect.poll(() => capture.resetBodies.length).toBe(0);

    await page.getByTestId('shell-password-confirm').fill('abc123');
    await page.getByTestId('shell-password-submit').click();
    await expect.poll(() => capture.resetBodies.length).toBe(1);
    const body = capture.resetBodies[0] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['newPassword', 'password']);
    expect(body.password).not.toBe('123456');
    expect(body.newPassword).not.toBe('abc123');
    expect(String(body.password)).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(String(body.newPassword)).toMatch(/^[A-Za-z0-9+/=]+$/);
  });

  // 用例 9:我的数据——主题域分组+汇总口径(按当前筛选)+adminPermission 门控编辑深链
  test('我的数据分组汇总与编辑深链', async ({ page }) => {
    await installShellRoutes(page);
    await page.goto('/model');

    await openAccountMenu(page);
    await page.getByTestId('shell-menu-myData').click();
    await expect(page.getByTestId('shell-mydata-group-占位域甲')).toBeVisible();
    await expect(page.getByTestId('shell-mydata-modal')).toContainText('2 个数据集');
    // 汇总=筛选集口径:全部 3 个中已授权 2 个
    await expect(page.getByTestId('shell-mydata-summary')).toContainText('共 3 个数据集，其中已授权 2 个');

    // 授权筛选收窄:未授权仅 1 个(占位域乙)
    await page.getByTestId('shell-mydata-auth-filter').selectOption('unauthorized');
    await expect(page.getByTestId('shell-mydata-summary')).toContainText('共 1 个数据集，其中已授权 0 个');
    await expect(page.getByTestId('shell-mydata-group-占位域乙')).toBeVisible();

    // adminPermission=false 行无编辑入口,呈无权限灰字
    await page.getByTestId('shell-mydata-auth-filter').selectOption('all');
    await expect(page.getByTestId('shell-mydata-modal')).toContainText('无权限');

    // 编辑=adminPermission 行跳数据集编辑台深链(模态关闭+URL 归位)
    await page.getByTestId('shell-mydata-edit-11').click();
    await page.waitForURL(/\/model\/dataset\/1\/11$/);
  });

  // 用例 10:根重定向 /→/model+未知路径 404 呈现+返回按钮
  test('根重定向与 404 呈现', async ({ page }) => {
    await installShellRoutes(page);

    await page.goto('/');
    await page.waitForURL(/\/model$/);
    await expect(page.getByTestId('shell-nav-model')).toHaveClass(/s2-shell-nav-active/);

    await page.goto('/definitely-missing');
    await expect(page.getByTestId('shell-err404')).toBeVisible();
    await page.getByTestId('shell-err-back').click();
    await page.waitForURL(/\/model$/);
  });
});
