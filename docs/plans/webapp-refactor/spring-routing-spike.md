# Spring 分流 spike 结论（P0 §10 清单第 4 条之一）

- 日期：2026-12-26
- 状态：已实现，待后端评审（计划 §6.1：后端实现可由 AI 完成，但必须经后端评审）
- 关联：`webapp-refactor-plan.md` §5.1、§8 第 1 条

## 已实现

| 件 | 位置 | 说明 |
|---|---|---|
| `ConsoleRouteProperties` | `launchers/common/.../web/ConsoleRouteProperties.java` | `s2.webapp.console = auto\|legacy`（默认 auto）、`s2.webapp.console.rollout-percent`（默认 100） |
| `ConsoleRouteService` | 同目录 | 读 `classpath:/webapp-next/route-manifest.json`（apps/console 构建生成）；清单缺失/损坏 → 全部留旧版（保守） |
| `ConsoleRouteFilter` | 同目录 | 仅拦截无扩展名 GET `/webapp/**`；命中清单且允许 → forward `/webapp-next/index.html`；cookie `s2_console=legacy\|next` 覆盖；`rollout-percent` 灰度按浏览器 sticky 分桶（cookie `s2_console_bucket`） |
| `WebConfig` | 修改 | 新增 `/webapp-next/**` → `classpath:/webapp-next/` 资源映射 |
| `ErrorPageConfig` | 修改 | `NoResourceFoundException` 兜底走同一份清单判断：已迁移路径 → 新入口，其余 → 旧入口 |
| 构建脚本 | `assembly/bin/supersonic-build.sh` + `.bat`、`webapp/start-console-prod.sh` + `.bat` | 构建 console → `console-dist` → 发布目录 `webapp-next/`（与 `webapp/` 同级同机制）；`service=webapp` 分支同步进 launcher `target/classes` |
| route-manifest | `webapp/apps/console/route-manifest.json` | 由 `src/app/migrated-routes.ts` 生成；Spring、新控制台 router、（P1 的）旧应用接线三方读同一份；CI 有漂移检查 |

## 验证步骤（P1 空壳页联调用）

1. `pnpm --dir webapp/apps/console run build`，把 `dist/` 复制到 launcher `target/classes/webapp-next/`（或跑 `assembly/bin/supersonic-build.sh webapp`）。
2. 启动 standalone，`GET /webapp/console-spike`（清单内占位路由）→ 应返回新控制台 index 并渲染空壳页。
3. `GET /webapp/agent`（清单外）→ 应仍渲染旧版。
4. 配置 `s2.webapp.console=legacy` 后步骤 2 应回旧版（一键回退）。
5. cookie `s2_console=next` 后步骤 3 不受影响（cookie 只覆盖清单内路径）。
6. 清单内深链 404 资源兜底 → 新入口（`ErrorPageConfig` 分支）。

## 发现与 P1 待办

1. **灰度分桶按浏览器 cookie 实现**：计划 §5.1 原义「按登录用户 ID 哈希」，但页面导航请求不携带登录态（token 在 localStorage，仅 API 调用携带）。用户级分桶需登录态支持（如登录接口种桶 cookie 或网关层处理）→ **后端评审定稿**。
2. **launchers/common 无测试基建**（无 spring-boot-starter-test、无 src/test）：分流判定逻辑（清单加载、legacy/cookie/百分比三分支、404 兜底）应在 P1 测试基建中补单元测试。
3. **context path**：Filter 已剥离 contextPath；`ErrorPageConfig` 分支未剥离（部署于非根 context 时清单匹配失败并安全回退旧版）。当前各 launcher 均为根 context，P1 评审时定稿。
4. **旧应用跳转接线**（§5.1 第 5 条，P1）：旧 SPA 需要读清单（可 fetch `/webapp-next/route-manifest.json`）对已迁移路径做整页跳转。
5. `rollout-percent`/cookie 属自有环境手段；交付环境保持默认 `auto`/100 即符合 §5.1（交付环境不应配置这两项，运维文档 P1 补）。
6. Java 侧本次未加单测（无基建，见第 2 条）；`mvn compile -pl launchers/common` 通过。
