// 编辑台状态机测试(切片 p2-2 §6 用例 2/3/4/5 的单测部分;用例 2 的 DOM 脱敏红线同时由 e2e 承接)。
// 密码语义见任务包 §0.b:留空回传旧密文;新密码经后端兼容 ECB 加密(锚点密文独立于本 util 计算)。
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ToastProvider } from '../../shared/ui/toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { databaseHandlers } from '../../mocks/handlers';
import { DETAIL_PASSWORD_CIPHERTEXT } from '../../mocks/database-fixtures';
import { PASSWORD_MASK } from './constants';
import DatabaseEditorPanel from './database-editor-panel';
import type { EditorTarget } from './database-editor-panel';

const server = setupServer(...databaseHandlers);
beforeAll(() => server.listen());
afterEach(() => {
  // vitest 未开 globals:显式清理,防跨测试 DOM 残留
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function renderPanel(target: EditorTarget) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <ToastProvider>
      <QueryClientProvider client={queryClient}>
        <DatabaseEditorPanel target={target} onSaved={() => {}} onClose={() => {}} />
      </QueryClientProvider>
    </ToastProvider>,
  );
}

/** 捕获 createOrUpdateDatabase 请求体。 */
function captureSaveBody(): { bodies: Record<string, unknown>[] } {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.post('/api/semantic/database/createOrUpdateDatabase', async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ code: 200, msg: 'success', data: bodies[0] });
    }),
  );
  return { bodies };
}

describe('数源编辑台', () => {
  it('用例 2:编辑态回填除密码外字段;密码框为空且 DOM 不含密文', async () => {
    renderPanel({ mode: 'edit', id: 1 });
    const nameInput = await screen.findByLabelText('连接名称');
    expect(nameInput).toHaveValue('demo-mysql');
    expect(screen.getByLabelText('用户名')).toHaveValue('fixture-user');
    // 红线:密码框空 + 占位文案;假密文不得出现在任何 DOM 文本/属性值里
    const passwordInput = screen.getByLabelText('密码') as HTMLInputElement;
    expect(passwordInput).toHaveValue('');
    expect(passwordInput).toHaveAttribute('placeholder', '留空保持原密码');
    expect(document.body.innerHTML).not.toContain(DETAIL_PASSWORD_CIPHERTEXT);
  });

  it('用例 3:留空密码保存 → 请求体回传 "******" 占位(后端沿用库内密文,p2-fix-secrets-masking)', async () => {
    const user = userEvent.setup();
    const { bodies } = captureSaveBody();
    renderPanel({ mode: 'edit', id: 1 });
    await screen.findByLabelText('连接名称');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]?.id).toBe(1);
    expect(bodies[0]?.password).toBe(PASSWORD_MASK);
    // 红线回归:即使详情响应携带密文,请求体也绝不含密文(前端不持有旧密文)
    expect(bodies[0]?.password).not.toBe(DETAIL_PASSWORD_CIPHERTEXT);
  });

  it('输入新密码保存 → 请求体携带后端兼容 ECB 密文(锚点独立计算)', async () => {
    const user = userEvent.setup();
    const { bodies } = captureSaveBody();
    renderPanel({ mode: 'edit', id: 1 });
    await screen.findByLabelText('连接名称');
    await user.type(screen.getByLabelText('密码'), 's3cret');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    // 's3cret' 的 AES-256-ECB(hex KEY) 期望值,由 Node crypto 独立算出,防 util 实现漂移
    expect(bodies[0]?.password).toBe('sCa7QySJPhruvU4ck+QJRw==');
  });

  it('用例 4:测试连接成功提示通过', async () => {
    const user = userEvent.setup();
    renderPanel({ mode: 'edit', id: 1 });
    await screen.findByLabelText('连接名称');
    await user.click(screen.getByRole('button', { name: '测试连接' }));
    expect(await screen.findByText('连接测试通过')).toBeInTheDocument();
  });

  it('用例 4(失败):fixture 约定名触发失败提示', async () => {
    const user = userEvent.setup();
    renderPanel({ mode: 'create' });
    await user.type(screen.getByLabelText('连接名称'), 'bad-connection');
    await user.selectOptions(screen.getByLabelText('类型'), 'mysql');
    await user.type(screen.getByLabelText('JDBC URL'), 'jdbc:mysql://fixture-host:3306/db');
    await user.type(screen.getByLabelText('用户名'), 'fixture-user');
    // 新建态密码必填(p2-fix-secrets-masking),测试连接同样过校验
    await user.type(screen.getByLabelText('密码'), 's3cret');
    await user.click(screen.getByRole('button', { name: '测试连接' }));
    expect(await screen.findByText('连接失败(fixture 模拟)')).toBeInTheDocument();
  });

  it('用例 5:必填校验拦截——名称为空不发保存请求', async () => {
    const user = userEvent.setup();
    const { bodies } = captureSaveBody();
    renderPanel({ mode: 'create' });
    await screen.findByText('新建连接');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByText('请填写连接名称')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
  });

  it('新建态:未输入密码 → 必填校验拦截,不发保存请求(后端新建拒空)', async () => {
    const user = userEvent.setup();
    const { bodies } = captureSaveBody();
    renderPanel({ mode: 'create' });
    await screen.findByText('新建连接');
    await user.type(screen.getByLabelText('连接名称'), 'new-conn');
    await user.selectOptions(screen.getByLabelText('类型'), 'mysql');
    await user.type(screen.getByLabelText('JDBC URL'), 'jdbc:mysql://fixture-host:3306/db');
    await user.type(screen.getByLabelText('用户名'), 'fixture-user');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByText('请填写密码')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
  });

  it('新建态:输入密码保存 → 请求体携带 ECB 密文', async () => {
    const user = userEvent.setup();
    const { bodies } = captureSaveBody();
    renderPanel({ mode: 'create' });
    await screen.findByText('新建连接');
    await user.type(screen.getByLabelText('连接名称'), 'new-conn');
    await user.selectOptions(screen.getByLabelText('类型'), 'mysql');
    await user.type(screen.getByLabelText('JDBC URL'), 'jdbc:mysql://fixture-host:3306/db');
    await user.type(screen.getByLabelText('用户名'), 'fixture-user');
    await user.type(screen.getByLabelText('密码'), 's3cret');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]?.id).toBeUndefined();
    expect(bodies[0]?.password).toBe('sCa7QySJPhruvU4ck+QJRw==');
  });

  it('fixture 自检:详情假密文为占位串(非真实密钥产物)', () => {
    expect(DETAIL_PASSWORD_CIPHERTEXT).toBe('c2FsdC1jaXBoZXI9');
  });

  it('编辑态切换到新建态时重置全部表单字段', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    });
    const { rerender } = render(
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <DatabaseEditorPanel target={{ mode: 'edit', id: 1 }} onSaved={() => {}} onClose={() => {}} />
        </QueryClientProvider>
      </ToastProvider>,
    );
    expect(await screen.findByLabelText('连接名称')).toHaveValue('demo-mysql');
    rerender(
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <DatabaseEditorPanel target={{ mode: 'create' }} onSaved={() => {}} onClose={() => {}} />
        </QueryClientProvider>
      </ToastProvider>,
    );
    expect(screen.getByLabelText('连接名称')).toHaveValue('');
    expect(screen.getByLabelText('用户名')).toHaveValue('');
  });

  it('编辑 A 库直接切换到编辑 B 库时立即重置旧字段且加载失败不残留 A 库数据', async () => {
    server.use(
      http.get('/api/semantic/database/2', () =>
        HttpResponse.json({ code: 500, msg: '加载失败', data: null }),
      ),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    });
    const { rerender } = render(
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <DatabaseEditorPanel target={{ mode: 'edit', id: 1 }} onSaved={() => {}} onClose={() => {}} />
        </QueryClientProvider>
      </ToastProvider>,
    );
    expect(await screen.findByLabelText('连接名称')).toHaveValue('demo-mysql');

    rerender(
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <DatabaseEditorPanel target={{ mode: 'edit', id: 2 }} onSaved={() => {}} onClose={() => {}} />
        </QueryClientProvider>
      </ToastProvider>,
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('demo-mysql')).not.toBeInTheDocument();
  });
});
