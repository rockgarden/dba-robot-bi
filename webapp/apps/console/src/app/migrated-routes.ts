// 已迁移进新控制台的顶级路由清单 —— 计划 §5.1 的「路由清单单一来源」。
// Spring ConsoleRouteFilter（服务端分流）、新控制台 router、旧应用跳转接线三方都读这里。
// 修改本文件后运行 `pnpm --dir webapp/apps/console run manifest` 重新生成 route-manifest.json，
// CI 会做漂移检查（生成物与提交不一致即失败）。
//
// 注意：进入清单意味着该路径在新控制台可用且由 Spring forward 到 /webapp-next/index.html。
// `/console-spike` 是 P0/P1 分流验证用的占位路径（旧应用没有此路由，不影响真实用户），
// P1 结束后由真实已迁移路由替换；/graph 与 /editor 是 P0 spike 深链页，
// 同时用于验证 Spring 对清单内子路径的前缀匹配分流（spring-routing-spike.md 待办 7）。

export const MIGRATED_ROUTES: readonly string[] = [
  '/console-spike',
  '/console-spike/graph',
  '/console-spike/editor',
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
  // P5-3 根切换点（2026-12-28）：根路径接管进新控制台。Java 前缀匹配下本条目只
  // equals 命中 /webapp 根自身，不吞未迁移子路径（清单外路径仍走旧应用）；
  // 应急回退 = cookie s2_console=legacy 或本文件回退重部署。
  '/',
];
