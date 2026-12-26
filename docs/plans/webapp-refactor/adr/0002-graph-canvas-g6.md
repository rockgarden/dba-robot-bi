# ADR-0002：关系画布封装 G6 4.8（只读概览）

- 状态：已接受并签字（2026-12-26，Wang Kan 同意 spike 结论；生产构建 + 浏览器实测见下）
- 日期：2026-12-26
- 关联：webapp-refactor-plan.md §4.2 关系画布行、§7.3 性能预算、§10 第 4 条

## 决策

新工程用 **@antv/g6 ^4.8.24**（与线上 `SemanticGraph` 同版本线）封装**只读概览画布**：

- 封装形态：`src/features/graph-canvas/graph-canvas.tsx` —— `ref + useEffect` 挂载/`destroy()`，props 传 `GraphData`，不依赖 React 版本（G6 4 为命令式 DOM 库）。
- 懒加载：画布组件仅被 spike 页 `React.lazy` 引用，G6 全量代码进独立 chunk，不进首屏。
- 不升级 G6 5（计划既定）；关系/字段编辑走表单抽屉，画布不承载编辑。

## spike 证据（2026-12-26，standalone 生产环境 127.0.0.1:9080）

| 项 | 结果 |
|---|---|
| 构建 chunk | `graph-spike` chunk 1,491.68 kB / **gzip 446.59 kB**，独立于 entry（entry gzip 261.21 kB，与空壳基线 257.7 相比 +3.4 kB = lazy/Suspense 基建） |
| Vite 6 / React 19 / 严格 TS 兼容 | ✅ tsc strict + eslint 通过；`registerNode` 的 draw 参数由 NodeDefinition 上下文自动定型 |
| 浏览器渲染 | ✅ canvas 恰好 1 个（1182×420），像素断言 39,929 个非透明像素（节点/边实际绘制）；标题 i18n 正常 |
| StrictMode 双挂载 | ✅ 首刷与二次访问 canvas 均为 1——effect 清理 `graph.destroy()` 生效，无泄漏积累 |
| 深链分流 | ✅ `/webapp/console-spike/graph`（清单内子路径）经 Spring 前缀匹配 forward 新入口 200 |
| 二次加载性能 | chunk 命中磁盘缓存后解码+求值 ~10 ms（首载耗时以 chunk 体积为准，本地服务器网络项无意义） |

## 封装要点（迁移 P4b 复用时注意）

1. `Graph` 类需**按值导入**（`import G6, { Graph } from '@antv/g6'`），`import type` 的类不能当构造器。
2. canvas 2d context **不识别 CSS 变量**，节点/边颜色必须字面量（主题色由封装层按主题传入）。
3. dagre 布局由 G6 内置（`@antv/layout`），无需额外安装。
4. 自定义节点：P4b 把旧工程 `CustomNodeRegister` 的绘制逻辑抽为纯模块复用（计划 §4.2），spike 只验证最小 registerNode 面。

## 风险与 P4b 行动项

- **包体超预算**：画布 chunk gzip 446.59 kB > 计划「单路由 JS ≤ 250 KB gzip」。P4b 必须三选一并记录：manualChunks 拆分 G6 依赖 / 按需注册减少引入面 / 为画布路由单列 size-limit 预算。当前 spike 阶段不阻塞（懒加载不伤首屏）。
- jsdom 无 canvas 实现，画布单测需 mock G6 或走 Playwright 视觉验证——在 P1 测试基建（spring-routing-spike 待办 2 同批）中定策略。
- spike 页 `/console-spike/graph` 为证据页，P4b 由真实概览画布替代后随占位路由一并下线。
