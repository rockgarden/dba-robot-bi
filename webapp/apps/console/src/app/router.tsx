import { Suspense, lazy } from 'react';
import { Navigate, createBrowserRouter, type RouteObject } from 'react-router';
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
// P5-2 应用壳(功能对照表 #20;sticky 52px 顶栏+账户菜单,layout 层不产生新顶级业务路径)
const AppShell = lazy(() => import('../features/shell/app-shell'));
// P5-2 根错误呈现页(功能对照表 #19;errorElement 挂壳层,404/401 分流)
const NotFoundPage = lazy(() => import('../features/shell/not-found-page'));
// P5-3 系统设置页(功能对照表 #17 本体;superAdmin 门控在路由 loader)
const SystemPage = lazy(() => import('../features/system/system-page'));
// P5-3 登录页(功能对照表 #14;legacy layout:false——独立页不挂壳顶栏)
const LoginPage = lazy(() => import('../features/login/login-page'));
// P6-1 /chat 问答(功能对照表 #1;三入口同组件:壳内 /chat + 全屏独立 /chat/mobile、/chat/external;
// 组件面在 @supersonic/chat-ui 包,经 manualChunks 归入 chat-ui 共享懒 chunk)
const ChatPage = lazy(() => import('../pages/chat-page'));

const withSuspense = (page: React.ReactNode) => <Suspense fallback={<Spin aria-label={t('common.loading')} />}>{page}</Suspense>;

// 页面组合层只做组合；业务实现在 features/<domain>（计划 §3.1）。
// P5-2 起业务路由收编进壳 children(顶栏+Outlet);壳 '/' 是布局层,不进路由清单——
// ConsoleRouteService 前缀匹配会把未迁移路径一起吞进新控制台,破坏旧应用共存(§10 勘误)。
const businessRoutes: RouteObject[] = [
  {
    path: '/console-spike',
    element: withSuspense(<HomePage />),
  },
  {
    path: '/console-spike/graph',
    element: withSuspense(<GraphSpikePage />),
  },
  {
    path: '/console-spike/editor',
    element: withSuspense(<EditorSpikePage />),
  },
  {
    path: '/database',
    element: withSuspense(<DatabaseListPage />),
  },
  {
    path: '/llm',
    element: withSuspense(<LlmListPage />),
  },
  {
    // P6-1 问答主入口(功能对照表 #1):壳内布局同 legacy Umi layout;?agentId 深链由
    // Chat 内部消化(localStorage AGENT_ID + history.replaceState),manifest 单条 '/chat'
    // 前缀覆盖 /chat/mobile 与 /chat/external(ConsoleRouteService equals||startsWith)。
    path: '/chat',
    element: withSuspense(<ChatPage />),
  },
  {
    path: '/agent',
    children: [
      {
        index: true,
        element: withSuspense(<AgentListPage />),
      },
      {
        path: ':agentId',
        element: withSuspense(<AgentDetailPage />),
      },
    ],
  },
  {
    path: '/plugin',
    element: withSuspense(<PluginListPage />),
  },
  {
    path: '/model',
    children: [
      {
        index: true,
        element: withSuspense(<DomainListPage />),
      },
      {
        path: 'dataset/:domainId/:datasetId',
        element: withSuspense(<DatasetEditorPage />),
      },
      {
        path: 'model/:domainId/:modelId',
        element: withSuspense(<ModelDetailPage />),
      },
      {
        // P5-1 别名深链(功能对照表 #9 收口;legacy routes.ts:50-56 /model/metric/edit/:metricId,
        // 无 domainId/modelId 段——MetricEditorPage 以 getMetric 基线行 domainId/modelId 归位,
        // legacy Edit.tsx:86-87 语义)。静态段 'edit' 排名高于 :domainId 动态段,无冲突。
        path: 'metric/edit/:metricId',
        element: withSuspense(<MetricEditorPage />),
      },
      {
        path: 'metric/:domainId/:modelId/:metricId',
        element: withSuspense(<MetricEditorPage />),
      },
      {
        path: 'dimension/:domainId/:modelId/:dimensionId',
        element: withSuspense(<DimensionEditorPage />),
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
        element: withSuspense(<MetricMarketPage />),
      },
      {
        path: 'detail/:metricId',
        element: withSuspense(<MetricExplorePage />),
      },
      {
        path: 'detail/edit/:metricId',
        element: withSuspense(<MetricEditorPage />),
      },
    ],
  },
  {
    // P5-3 系统设置(功能对照表 #17 本体):loader 校验 superAdmin(legacy access=SYSTEM_ADMIN),
    // 非超管抛 401 → 壳 errorElement 401 分流。getCurrentUser 动态 import,
    // 避免 agent/api 静态进首屏 chunk。
    path: '/system',
    loader: async () => {
      const { getCurrentUser } = await import('../features/agent/api');
      const user = await getCurrentUser();
      if (user?.superAdmin !== true) {
        throw new Response('', { status: 401 });
      }
      return null;
    },
    element: withSuspense(<SystemPage />),
  },
];

const routes: RouteObject[] = [
  {
    // P5-3 登录页:壳外独立页(legacy layout:false),无顶栏;errorElement 复用兜异常呈现。
    // 401 改向 redirectToLogin 落此路由(redirect 参数存 SPA 路径,登录成功 navigate 直达)。
    path: '/login',
    element: withSuspense(<LoginPage />),
    errorElement: withSuspense(<NotFoundPage />),
  },
  {
    // P6-1 /chat/mobile、/chat/external:壳外全屏独立页(legacy layout:false 同款)。
    // Spring 侧由 manifest '/chat' 前缀匹配一并 forward,无须单独登记;
    // external 入口先 absorbTokenFromUrl 回收 URL token(旧外链带 token 语义)。
    path: '/chat/mobile',
    element: withSuspense(<ChatPage standalone />),
    errorElement: withSuspense(<NotFoundPage />),
  },
  {
    path: '/chat/external',
    element: withSuspense(<ChatPage standalone />),
    errorElement: withSuspense(<NotFoundPage />),
  },
  {
    // 壳布局路由:顶栏常驻,errorElement 捕 404(未知路径)/401(loader 权限错)呈现。
    path: '/',
    element: withSuspense(<AppShell />),
    errorElement: withSuspense(<NotFoundPage />),
    children: [
      // #18 根重定向:进入 / 直接归位语义建模列表(legacy 首页语义)。
      { index: true, element: <Navigate to="/model" replace /> },
      ...businessRoutes,
    ],
  },
];

// 路由清单单一来源（计划 §5.1）：壳 children 内的顶级路径必须登记在 migrated-routes.ts，
// 否则 Spring 不会把它 forward 到新控制台，用户会在旧壳里看到 404。
// 壳 '/' 本身不登记(前缀匹配会吞掉未迁移路径);index 重定向与 :param 子路由同理。
for (const route of businessRoutes) {
  if (typeof route.path === 'string' && !MIGRATED_ROUTES.includes(route.path)) {
    throw new Error(`顶级路由 ${route.path} 未登记到 src/app/migrated-routes.ts（路由清单单一来源，计划 §5.1）`);
  }
}

// 生产环境 URL 为 /webapp/<路由>（Spring 分流），basename 取 /webapp；
// dev 模式没有 Spring（vite.config.ts 的 base 注释），basename 取 /。
const basename = import.meta.env.DEV ? '/' : '/webapp';

export const router = createBrowserRouter(routes, { basename });
