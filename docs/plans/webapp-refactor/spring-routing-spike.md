# Spring 分流 spike 结论（P0 §10 清单第 4 条之一）

- 日期：2026-12-26
- 状态：已实现；AI 代审完成（2026-12-26，6 步验证 5 过 1 不过，见验证记录与待办第 7 条），待人工签字（计划 §6.1：后端实现可由 AI 完成，但必须经后端评审）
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

### 验证记录（2026-12-26，AI 代审，standalone assembly 模式 @ 127.0.0.1:9080）

环境说明：旧前端无现成构建产物（完整构建需 `pnpm link --global` + umi 全量构建），以带 `LEGACY-OLD-CONSOLE` 标记的占位 `webapp/index.html` 代替旧 SPA——分流判定只关心入口 HTML 的选择，不影响结论；新控制台为真实构建产物（`pnpm build`，11.5s，manifest 漂移检查一致）。运行方式为 assembly classpath 直启（`conf;classes;lib/*` + `StandaloneLauncher`），`spring-boot:run` 因本地仓库无 spring-boot-maven-plugin 不可用。

| 步骤 | 请求 | 结果 |
|---|---|---|
| 2 | `GET /webapp/console-spike` | ✅ 200 新控制台 index，浏览器实测渲染空壳页（标题「新控制台（空壳）」、主题开关、令牌探测、清单展示均正常） |
| 3 | `GET /webapp/agent` | ✅ 200 旧版 |
| 5a | `GET /webapp/agent` + cookie `s2_console=next` | ✅ 旧版（cookie 不影响清单外路径） |
| 5b | `GET /webapp/console-spike` + cookie `s2_console=legacy` | ✅ 旧版（清单内可被 cookie 压回） |
| 4 | 重启 `-Ds2.webapp.console=legacy` 后步骤 2 | ✅ 旧版（一键回退生效；legacy 模式下 cookie `next` 也无法强制新版，与代码短路顺序一致）；`/webapp-next/**` 静态资源仍 200 |
| 6a | `GET /webapp/console-spike/detail`（清单内路由子路径） | ❌ **旧版**，非新入口 |
| 6b | `GET /webapp/console-spike/x.png` | ❌ 旧版 index（200 + HTML） |
| 6c | `HEAD /webapp/console-spike`（精确清单路由） | ❌ 旧版（Content-Length 121 = 旧 index） |

**步骤 6 不通过**：`ErrorPageConfig` 的清单分支在当前接线下实际不可达，详见待办第 7 条。

## 发现与 P1 待办

1. ~~**灰度分桶按浏览器 cookie 实现**~~ → **已定稿（2026-12-26）**：按浏览器 cookie `s2_console_bucket` 分桶（导航请求不携带登录态，按用户 ID 哈希服务端不可行）。
2. **launchers/common 无测试基建**（无 spring-boot-starter-test、无 src/test）：分流判定逻辑（清单加载、legacy/cookie/百分比三分支、404 兜底）应在 P1 测试基建中补单元测试。
3. **context path**：Filter 的 `shouldNotFilter` 门槛已剥离 contextPath，但 `ConsoleRouteService.resolveNextIndex` 与 `ErrorPageConfig` 分支均直接用 `request.getRequestURI()` 未剥离（部署于非根 context 时清单匹配失败并安全回退旧版）。当前各 launcher 均为根 context，P1 评审时定稿；三处应统一走同一个剥离函数。
4. **旧应用跳转接线**（§5.1 第 5 条，P1）：旧 SPA 需要读清单（可 fetch `/webapp-next/route-manifest.json`）对已迁移路径做整页跳转。
5. `rollout-percent`/cookie 属自有环境手段；交付环境保持默认 `auto`/100 即符合 §5.1（交付环境不应配置这两项，运维文档 P1 补）。
6. Java 侧本次未加单测（无基建，见第 2 条）；`mvn compile -pl launchers/common` 通过。
7. **【P1 评审核心发现】深链兜底不成立（验证步骤 6 失败）**：`isManifestRoute` 对清单做**精确匹配**，子路径永不命中；且无扩展名请求会先被 `WebConfig` 的视图控制器 `/webapp/**/{path:[^\.]*}`（AntPathMatcher，`**` 可匹配零段）转发到旧 `index.html`，请求根本到不了资源处理器的 404 → `ErrorPageConfig` 清单分支实际不可达（HEAD / 精确路由实测也落旧版）。P1 需定稿：清单改为前缀匹配 + Filter 对已迁移路由的子路径直接 forward（或调整视图控制器与 404 兜底的优先级），并补单测锁行为。
8. **灰度首刷必进新版**：`bucket()` 无 cookie 时返回 -1，`-1 < percent` 恒真 → 灰度模式下所有新访客首次导航必然进新版，随后才靠下发的桶 cookie 变慢。`rollout-percent` 实际语义变成「老访客留在旧版的比例」而非新版流量占比。应在首刷时先分配桶值再比较，进版才下发 cookie。
9. **`/webapp-next/**` 静态 404 也被兜底成旧 index（200 HTML）**：`ErrorPageConfig` 对所有 `NoResourceFoundException` 统一兜底，新控制台资源写错路径（如 bundle 404）会静默返回旧版页面，排障困难。应对 `/webapp-next/**` 的资源 404 保持 404，只对导航路径兜底。
