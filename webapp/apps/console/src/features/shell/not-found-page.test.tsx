// 根错误呈现页分流测试(切片 p5-2 #19):401/404 两态经真 errorElement 驱动——
// loader 抛 Response 由 React Router 转 ErrorResponse(isRouteErrorResponse 真路径)。
// e2e 只能验 404 分支(无 loader 可抛 401),401 分支在此覆盖。
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import NotFoundPage from './not-found-page';

afterEach(cleanup);

function renderErrorPage(status: number) {
  const router = createMemoryRouter(
    [
      {
        path: '/guarded',
        loader: () => {
          throw new Response('', { status });
        },
        errorElement: <NotFoundPage />,
      },
    ],
    { initialEntries: ['/guarded'] },
  );
  render(<RouterProvider router={router} />);
}

describe('NotFoundPage 401/404 分流', () => {
  it('loader 抛 401 → 无权限标题与 401 码', async () => {
    renderErrorPage(401);
    expect(await screen.findByTestId('shell-err401')).toBeInTheDocument();
    expect(screen.getByText('无权限访问该页')).toBeInTheDocument();
    expect(screen.getByText('当前账号没有访问该页面的权限。')).toBeInTheDocument();
  });

  it('loader 抛 403 → 无权限标题与 403 码', async () => {
    renderErrorPage(403);
    expect(await screen.findByTestId('shell-err401')).toBeInTheDocument();
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(screen.getByText('无权限访问该页')).toBeInTheDocument();
  });

  it('loader 抛 404 → 页面不存在标题与 404 码', async () => {
    renderErrorPage(404);
    expect(await screen.findByTestId('shell-err404')).toBeInTheDocument();
    expect(screen.getByText('页面不存在')).toBeInTheDocument();
  });

  it('非 ErrorResponse(普通 Error)按 404 兜底呈现', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/boom',
          loader: () => {
            throw new Error('占位异常');
          },
          errorElement: <NotFoundPage />,
        },
      ],
      { initialEntries: ['/boom'] },
    );
    render(<RouterProvider router={router} />);
    expect(await screen.findByTestId('shell-err404')).toBeInTheDocument();
  });
});
