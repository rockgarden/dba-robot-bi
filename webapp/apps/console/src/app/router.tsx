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
// P3-1 助理列表与详情骨架:嵌套子路由(index 列表 + :agentId 详情/新建),
// 顶层 path 仍为 /agent(路由清单自检只看顶级路径;Spring 前缀匹配覆盖深链)。
// 子路由各自 lazy 独立 chunk(任务包 §7 size 预算按列表/详情两 chunk 记账)。
const AgentListPage = lazy(() => import('../features/agent/agent-list-page'));
const AgentDetailPage = lazy(() => import('../features/agent/agent-detail-page'));
// P3-4 插件管理(功能对照表 #3)
const PluginListPage = lazy(() => import('../features/plugin/plugin-list-page'));
// P4a-1 语义建模·主题域目录(功能对照表 #4)
const DomainListPage = lazy(() => import('../features/domain/domain-list-page'));
// P4a-2 数据集全页编辑台(功能对照表 #8;/model 子路由,深链 Spring 前缀匹配覆盖)
const DatasetEditorPage = lazy(() => import('../features/domain/dataset-editor-page'));
// P4b-1 模型详情深链骨架(功能对照表 #4b;/model/model/:domainId/:modelId 三页签壳)
const ModelDetailPage = lazy(() => import('../features/model/model-detail-page'));
// P4b-2 指标编辑整页(功能对照表 #5/#9;/model/metric/:domainId/:modelId/:metricId,'new' 为新建)
const MetricEditorPage = lazy(() => import('../features/metric/metric-editor-page'));
// P4b-3 维度编辑整页(功能对照表 #6/#10;/model/dimension/:domainId/:modelId/:dimensionId,
// 纯 edit 模式——创建入口=无,任务包签字点 2)
const DimensionEditorPage = lazy(() => import('../features/dimension/dimension-editor-page'));
// P5-1 指标市场(功能对照表 #11;/metric 顶级,index 列表+detail/:metricId 探索子路由)
const MetricMarketPage = lazy(() => import('../features/metric/metric-market-page'));
// P5-1 指标探索(功能对照表 #12;/metric/detail/:metricId,定义信息+探索查询)
const MetricExplorePage = lazy(() => import('../features/metric/metric-explore-page'));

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
  {
    path: '/agent',
    children: [
      {
        index: true,
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <AgentListPage />
          </Suspense>
        ),
      },
      {
        path: ':agentId',
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <AgentDetailPage />
          </Suspense>
        ),
      },
    ],
  },
  {
    path: '/plugin',
    element: (
      <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
        <PluginListPage />
      </Suspense>
    ),
  },
  {
    path: '/model',
    children: [
      {
        index: true,
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <DomainListPage />
          </Suspense>
        ),
      },
      {
        path: 'dataset/:domainId/:datasetId',
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <DatasetEditorPage />
          </Suspense>
        ),
      },
      {
        path: 'model/:domainId/:modelId',
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <ModelDetailPage />
          </Suspense>
        ),
      },
      {
        // P5-1 别名深链(功能对照表 #9 收口;legacy routes.ts:50-56 /model/metric/edit/:metricId,
        // 无 domainId/modelId 段——MetricEditorPage 以 getMetric 基线行 domainId/modelId 归位,
        // legacy Edit.tsx:86-87 语义)。静态段 'edit' 排名高于 :domainId 动态段,无冲突。
        path: 'metric/edit/:metricId',
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <MetricEditorPage />
          </Suspense>
        ),
      },
      {
        path: 'metric/:domainId/:modelId/:metricId',
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <MetricEditorPage />
          </Suspense>
        ),
      },
      {
        path: 'dimension/:domainId/:modelId/:dimensionId',
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <DimensionEditorPage />
          </Suspense>
        ),
      },
    ],
  },
  {
    // P5-1 指标市场顶级(功能对照表 #11;index=市场列表,detail/:metricId=探索,
    // detail/edit/:metricId=编辑别名 legacy routes.ts:152-158)。Spring 前缀匹配覆盖深链。
    path: '/metric',
    children: [
      {
        index: true,
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <MetricMarketPage />
          </Suspense>
        ),
      },
      {
        path: 'detail/:metricId',
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <MetricExplorePage />
          </Suspense>
        ),
      },
      {
        path: 'detail/edit/:metricId',
        element: (
          <Suspense fallback={<Spin aria-label={t('common.loading')} />}>
            <MetricEditorPage />
          </Suspense>
        ),
      },
    ],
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
