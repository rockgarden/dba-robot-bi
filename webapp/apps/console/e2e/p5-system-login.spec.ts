// P5-3 登录页+系统设置页 GWT 用例(任务包 §5 p5-system-login.spec 规划 8 例)。
// API 用 page.route 拦截;fixture 全占位串零真实业务名。
// 红线:POST /api/semantic/parameter 只捕获请求体断言键集与形态,响应 200;
// /system 页面本体真机只开不提交(保存 0 点击)。
import { expect, type Page, test } from '@playwright/test';

function envelope(data: unknown, code = 200, msg = 'success') {
  return { code, msg, data, timestamp: 0, traceId: 'e2e' };
}

const USERS = [
  { id: 1, name: '占位管理员', displayName: '管理员占位' },
  { id: 2, name: '占位用户乙', displayName: '用户乙占位' },
];

const SYSTEM_CONFIG = {
  id: 1,
  admin: '占位管理员',
  admins: ['占位管理员'],
  parameters: [
    {
      dataType: 'list',
      name: 's2.demo.mode',
      comment: '运行模式',
      value: 'simple',
      module: '占位模块甲',
      candidateValues: ['simple', 'advanced'],
      description: '运行模式说明占位',
      require: true,
    },
    {
      dataType: 'bool',
      name: 's2.demo.advanced.enable',
      comment: '高级模式开关',
      value: 'false',
      module: '占位模块甲',
      dependencies: [{ name: 's2.demo.mode', show: { includesValue: ['advanced'] } }],
    },
    { dataType: 'number', name: '占位阈值', comment: '占位阈值', value: '10', module: '占位模块甲' },
    {
      dataType: 'slider',
      name: 's2.demo.temperature',
      comment: '采样温度',
      value: '0.5',
      module: '占位模块乙',
      sliderConfig: { start: { text: '精确', value: 0 }, end: { text: '随机', value: 1 }, unit: 0.1 },
    },
    {
      dataType: 'password',
      name: 's2.demo.apiKey',
      comment: '占位密钥',
      value: '占位密钥原文',
      module: '占位模块乙',
    },
    {
      dataType: 'string',
      name: '占位必填',
      comment: '必填占位',
      value: '初始值',
      module: '占位模块乙',
      require: true,
    },
    {
      dataType: 'longText',
      name: 's2.demo.prompt',
      comment: '占位提示词',
      value: '占位提示词原文',
      module: '占位模块乙',
    },
  ],
};

type SystemCapture = {
  loginBodies: Record<string, unknown>[];
  saveBodies: Record<string, unknown>[];
  adminSaveBodies: Record<string, unknown>[];
  parameterGets: number;
};

async function installLoginRoutes(page: Page): Promise<SystemCapture> {
  const capture: SystemCapture = {
    loginBodies: [],
    saveBodies: [],
    adminSaveBodies: [],
    parameterGets: 0,
  };
  await page.route('**/api/auth/user/login', (route) => {
    capture.loginBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
    return route.fulfill({ json: envelope('token-占位') });
  });
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({
      json: envelope({ id: 1, name: '占位管理员', superAdmin: true }),
    }),
  );
  await page.route('**/api/semantic/domain/getDomainList', (route) =>
    route.fulfill({ json: envelope([{ id: 1, name: '占位域甲', bizName: 'placeholder_a', parentId: 0 }]) }),
  );
  await page.route('**/api/telemetry/events', (route) => route.fulfill({ json: envelope(null) }));
  return capture;
}

async function installSystemRoutes(
  page: Page,
  opts: { superAdmin?: boolean; config?: typeof SYSTEM_CONFIG } = {},
): Promise<SystemCapture> {
  const capture = await installLoginRoutes(page);
  const config = opts.config ?? SYSTEM_CONFIG;
  await page.route('**/api/auth/user/getCurrentUser', (route) =>
    route.fulfill({
      json: envelope({ id: 1, name: '占位管理员', superAdmin: opts.superAdmin ?? true }),
    }),
  );
  await page.route('**/api/auth/user/getUserList*', (route) =>
    route.fulfill({ json: envelope(USERS) }),
  );
  await page.route('**/api/semantic/parameter/admins', (route) => {
    if (route.request().method() === 'POST') {
      capture.adminSaveBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    return route.fallback();
  });
  await page.route('**/api/semantic/parameter', (route) => {
    if (route.request().method() === 'POST') {
      capture.saveBodies.push((route.request().postDataJSON() ?? {}) as Record<string, unknown>);
      return route.fulfill({ json: envelope(true) });
    }
    capture.parameterGets += 1;
    return route.fulfill({ json: envelope(config) });
  });
  return capture;
}

test.describe('P5-3 登录页', () => {
  test('空值拦截不发请求并呈现必填红字', async ({ page }) => {
    const capture = await installLoginRoutes(page);
    await page.goto('/login');

    await expect(page.getByTestId('login-title')).toBeVisible();
    await page.getByTestId('login-submit').click();
    await expect(page.getByText('请输入用户名')).toBeVisible();
    await expect(page.getByText('请输入密码')).toBeVisible();
    expect(capture.loginBodies).toHaveLength(0);
  });

  test('登录失败呈现后端消息不跳转', async ({ page }) => {
    await installLoginRoutes(page);
    await page.route('**/api/auth/user/login', (route) =>
      route.fulfill({ json: envelope(null, 500, '用户名或密码错误占位') }),
    );
    await page.goto('/login');

    await page.getByTestId('login-name').fill('占位管理员');
    await page.getByTestId('login-password').fill('wrong-pwd');
    await page.getByTestId('login-submit').click();

    await expect(page.getByText('用户名或密码错误占位')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('登录成功写 token 并按缺省跳 /model,体为 ECB 密文', async ({ page }) => {
    const capture = await installLoginRoutes(page);
    await page.goto('/login');

    await page.getByTestId('login-name').fill('占位管理员');
    await page.getByTestId('login-password').fill('secret-占位');
    await page.getByTestId('login-submit').click();

    await expect(page).toHaveURL(/\/model$/);
    const token = await page.evaluate(() => localStorage.getItem('SUPERSONIC_TOKEN'));
    expect(token).toBe('token-占位');
    expect(capture.loginBodies).toHaveLength(1);
    const body = capture.loginBodies[0] as Record<string, unknown>;
    expect(body.name).toBe('占位管理员');
    // 密码为 legacy ECB 密文(Base64 形态),非明文
    expect(String(body.password)).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(body.password).not.toBe('secret-占位');
  });

  test('redirect 参数登录后直达目标页', async ({ page }) => {
    await installLoginRoutes(page);
    await page.goto('/login?redirect=%2Fdatabase');

    await page.getByTestId('login-name').fill('占位管理员');
    await page.getByTestId('login-password').fill('secret-占位');
    await page.getByTestId('login-submit').click();

    await expect(page).toHaveURL(/\/database$/);
  });
});

test.describe('P5-3 系统设置页', () => {
  test('超管深链渲染分组与字段,依赖隐藏项初始不可见', async ({ page }) => {
    await installSystemRoutes(page);
    await page.goto('/system');

    await expect(page.getByTestId('system-save')).toHaveCount(0);
    await expect(page.getByTestId('system-anchor')).toBeVisible();
    const groups = page.getByTestId('system-group');
    await expect(groups).toHaveCount(2);
    // 运行模式(list)/阈值(number)/温度(slider)/密钥(password)/必填(string)/提示词(textarea)
    await expect(page.getByTestId('system-field-s2.demo.mode')).toBeVisible();
    await expect(page.getByTestId('system-field-占位阈值')).toBeVisible();
    await expect(page.getByTestId('system-field-s2.demo.temperature')).toBeVisible();
    await expect(page.getByTestId('system-field-s2.demo.apiKey')).toBeVisible();
    await expect(page.getByTestId('system-field-占位必填')).toBeVisible();
    // 依赖 mode=advanced 的 bool 项初始隐藏
    await expect(page.getByTestId('system-field-s2.demo.advanced.enable')).toHaveCount(0);
  });

  test('依赖联动:运行模式切 advanced 后 bool 项出现,级联可回切', async ({ page }) => {
    await installSystemRoutes(page);
    await page.goto('/system');

    await page.getByTestId('system-field-s2.demo.mode').selectOption('advanced');
    await expect(page.getByTestId('system-field-s2.demo.advanced.enable')).toBeVisible();

    await page.getByTestId('system-field-s2.demo.mode').selectOption('simple');
    await expect(page.getByTestId('system-field-s2.demo.advanced.enable')).toHaveCount(0);
  });

  test('必填空值拦截保存:红字呈现且零 POST', async ({ page }) => {
    const capture = await installSystemRoutes(page);
    await page.goto('/system');

    await page.getByTestId('system-field-占位必填').fill('');
    await page.getByTestId('system-save').click();

    await expect(page.getByText('请补全必填项')).toBeVisible();
    await expect(page.getByText('请输入必填占位')).toBeVisible();
    expect(capture.saveBodies).toHaveLength(0);
  });

  test('保存体:改动项覆盖值,未动项原样,admins 含新选成员', async ({ page }) => {
    const capture = await installSystemRoutes(page);
    await page.goto('/system');

    await page.getByTestId('system-field-占位阈值').fill('12');
    // admins 多选:打开面板勾选占位用户乙
    await page.getByTestId('system-admins-trigger').click();
    await page.getByTestId('system-admins-panel').getByText('占位用户乙').click();
    await page.getByTestId('system-save').click();

    await expect(page.getByText('保存成功')).toBeVisible();
    expect(capture.saveBodies).toHaveLength(1);
    const body = capture.saveBodies[0] as {
      id: number;
      admins: string[];
      parameters: Array<{ name: string; value: string }>;
    };
    expect(body.id).toBe(1);
    expect(body.admins).toEqual(['占位管理员', '占位用户乙']);
    const byName = new Map(body.parameters.map((item) => [item.name, item.value]));
    expect(byName.get('占位阈值')).toBe('12');
    // 未动项原样写回(legacy 整包保存语义)
    expect(byName.get('s2.demo.mode')).toBe('simple');
    expect(byName.get('s2.demo.temperature')).toBe('0.5');
    expect(byName.get('s2.demo.apiKey')).toBe('占位密钥原文');
    expect(capture.adminSaveBodies).toEqual([{ admins: ['占位管理员', '占位用户乙'] }]);
  });

  test('非 superAdmin 深链落 401 分流页', async ({ page }) => {
    await installSystemRoutes(page, { superAdmin: false });
    await page.goto('/system');

    await expect(page.getByTestId('shell-err401')).toBeVisible();
    await expect(page.getByTestId('system-save')).toHaveCount(0);
  });
});
