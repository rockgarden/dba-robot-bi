// 已迁移进新控制台的顶级路由清单 —— 计划 §5.1 的「路由清单单一来源」。
// P7（2026-12-28）起 Spring 已单入口化：WebConfig 将 /webapp 下无扩展名导航一律
// forward 到 /webapp-next/index.html，不再按清单分流；清单消费方收敛为
// 新控制台 router 自检（router.tsx）与 CI 漂移检查（重新生成 + git diff）。
// 修改本文件后运行 `pnpm --dir webapp/apps/console run manifest` 重新生成 route-manifest.json。
//
// 注意：/console-spike 及其 graph、editor 两个深链子页是 P0/P1 分流验证占位，
// 已随 P7 旧版下线一并删除（旧应用无此路由，不影响真实用户）。

export const MIGRATED_ROUTES: readonly string[] = [
  // P2-1 首个真实业务切片（功能对照表 #15，2026-12-27 签字迁移）
  '/database',
  // P2-3 大模型连接台（功能对照表 #16，2026-12-27 签字迁移）
  '/llm',
  // P3-1 助理列表与详情骨架（功能对照表 #2，2026-12-27 签字迁移）。
  // Spring 前缀匹配（ConsoleRouteService.java:68 equals/startsWith 语义）使本条目覆盖
  // /agent/123、/agent/new 深链；详情模式串 :agentId 只在 router.tsx 的嵌套子路由中，
  // 不进本清单（Spring 不消费参数形态）。注意：本文件的注释不要用 ASCII 单引号——
  // 生成器按引号提取路由串，会误收注释里的字符串字面量。
  '/agent',
  // P3-4 插件管理（功能对照表 #3，2026-12-27 签字迁移）；Spring 前缀匹配覆盖 /plugin 深链。
  '/plugin',
  // P4a-1 语义建模·主题域目录（功能对照表 #4，2026-12-27 签字迁移）；Spring 前缀匹配覆盖 /model 深链。
  '/model',
  // P5-1 指标市场+探索（功能对照表 #11/#12，2026-12-27 签字迁移）；Spring 前缀匹配覆盖
  // /metric/detail/:metricId 探索与 /metric/detail/edit/:metricId 编辑别名深链。
  '/metric',
  // P5-3 系统设置（功能对照表 #17 本体，2026-12-28 签字迁移）；superAdmin loader 门控。
  '/system',
  // P5-3 登录页（功能对照表 #14，2026-12-28 签字迁移）；401 改向落地新控制台。
  '/login',
  // P6-1 问答（功能对照表 #1，2026-12-28 签字迁移）；单条前缀覆盖壳内 /chat 与
  // 全屏独立页 /chat/mobile、/chat/external 三入口（路由级零分支，签字点 4）。
  '/chat',
  // P5-3 根切换点：根路径接管进新控制台。P7 起旧应用已下线，/webapp 全部导航
  // 单入口 forward，回退手段收敛为回滚部署包。
  '/',
];
