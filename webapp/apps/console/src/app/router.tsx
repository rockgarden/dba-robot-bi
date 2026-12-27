import { Suspense, lazy } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import { Spin } from 'antd';
import HomePage from '../pages/home';
import { t } from '../shared/i18n';
import { MIGRATED_ROUTES } from './migrated-routes';

// spike 页懒加载：G6 / 编辑器等重组件必须留在独立 chunk，不进首屏（计划 §4.2、§7.3）
const GraphSpikePage = lazy(() => import('../pages/graph-spike'));
const EditorSpikePage = lazy(() => import('../pages/editor-spike'));
// P2-1 数源连接列表（首个真实业务切片）
const DatabaseListPage = lazy(() => import('../features/database/database-list-page'));
// P2-3 大模型连接台
const LlmListPage = lazy(() => import('../features/llm/llm-list-page'));

// 页面组合层只做组合；业务实现在 features/<domain>（计划 §3.1）。
const routes: RouteObject[] = [
  {
    path: '/console-spike',
    element: <HomePage />,
  },
  {
    path: '/console-spike/graph',
    element: (
      <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
        <GraphSpikePage />
      </Suspense>
    ),
  },
  {
    path: '/console-spike/editor',
    element: (
      <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
        <EditorSpikePage />
      </Suspense>
    ),
  },
  {
    path: '/database',
    element: (
      <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
        <DatabaseListPage />
      </Suspense>
    ),
  },
  {
    path: '/llm',
    element: (
      <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
        <LlmListPage />
      </Suspense>
    ),
  },
];

// 路由清单单一来源（计划 §5.1）：router 内的顶级路径必须登记在 migrated-routes.ts，
// 否则 Spring 不会把它 forward 到新控制台，用户会在旧壳里看到 404。
for (const route of routes) {
  if (typeof route.path === 'string' && !MIGRATED_ROUTES.includes(route.path)) {
    throw new Error(`顶级路由 ${route.path} 未登记到 src/app/migrated-routes.ts（路由清单单一来源，计划 §5.1）`);
  }
}

// 生产环境 URL 为 /webapp/<路由>（Spring 分流），basename 取 /webapp；
// dev 模式没有 Spring（vite.config.ts 的 base 注释），basename 取 /。
const basename = import.meta.env.DEV ? '/' : '/webapp';

export const router = createBrowserRouter(routes, { basename });
