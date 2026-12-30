# 切片任务包：VA-F27 12 核心视图 Light / Dark 双主题 × 桌面/窄屏 Playwright 视觉与全栈总验收

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 9 — URL 状态同步与双主题视觉总验收（第 2 刀 · 全计划收官）
- **前置依赖**：`va-b01`–`va-b05`、`va-f01`–`va-f26` 全部已完成
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §11 Task `F27`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与收官验收准则

| 项目 | 说明 |
| --- | --- |
| 1. 受保护文件红线 | **只允许新增 `webapp/apps/console/e2e/mockup-visual.spec.ts`**，严禁修改任何既有 `e2e/*.spec.ts`！测试 fixture 一律使用脱敏占位串，零真实业务名、零写实盘接口 |
| 2. 12 核心视图矩阵 | `/login`、`/agent`（双视图）、`/agent/1`（横向四阶段流水线 + 分屏提示词对照 + 记忆审核工作台 + 权限生效总览）、`/plugin`（双视图）、`/model`（图标目录树 + 域头统计卡 + 语义画布右 `300px` 详情栏 + 行级权限规划卡）、`/model/dataset/...`（编号区块编辑台）、`/metric`（分段筛选 + 右 `400px` `MetricInspector`）、`/metric/detail/21`（左图右表双栏）、`/database`（含 `720px` SQL 抽屉）、`/llm`（8 列表）、`/system`（左 Sticky 导航 + `FloatingSaveBar`）、Copilot（宽屏模态 + `与对话并排` 内嵌调试） |
| 3. 四项机器硬断言 | ① Light 与 Dark（`document.documentElement.dataset.theme === 'dark'`）双主题下关键工作台容器可见；② `1440×900` 桌面视口与 `390×844` 移动窄屏视口下页面根容器**零意外横向溢出**（`document.documentElement.scrollWidth <= window.innerWidth + 1`）；③ 全视图 DOM 文本 **零违禁演示文案**（不含 `任意账号密码均可登录`、`原型演示不分页`、`查询条件仅改写演示数据`）；④ 全栈 10 项门禁命令退出码全部为 `0` |

---

## 1. 范围与严格文件白名单

### 做
1. 编写 `webapp/apps/console/e2e/mockup-visual.spec.ts`，安装自包含 `page.route` 脱敏 mock，对上述 12 个核心视图依次在 Light / Dark 双主题与桌面 / 窄屏视口下执行结构对齐、新增交互（如 `MetricInspector`、横向流水线分屏对照、记忆右侧审核台、系统设置 `FloatingSaveBar`、Copilot `与对话并排` 调试）及零溢出/零违禁文案断言。
2. 若断言发现个别窄屏网格在 `390px` 视口产生横向溢出，仅在对应 CSS 媒体查询（`@media (max-width: 1024px)` / `640px`）中修正 `min-width: 0` 或单列降级，直至全量 E2E 100% 通过。
3. 执行下方「全栈十重门禁总验收」并记录实测指标（首屏 gzip 体积、Vitest 用例数、Playwright 用例数、后端单测结果）。

### 文件白名单
- `[新增]` `webapp/apps/console/e2e/mockup-visual.spec.ts`
- （仅当实测发现窄屏横向溢出时允许微调对应 CSS 媒体查询）

---

## 2. 全栈十重门禁总验收命令（收官必跑）

```bash
mvn -B -pl '!launchers/standalone' test && \
mvn -B -pl launchers/standalone test -Dtest=OpenApiAuthConfigTest,S2DeptBudgetDemoMetricTest && \
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
VITE_APP_TARGET=inner pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false run manifest && \
pnpm --config.verify-deps-before-run=false run e2e && \
pnpm --dir ../.. run audit:ci
```

- **建议 Commit Message**：
  `test(console): add dual-theme Mockup visual alignment E2E suite`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30，全计划 32/32 切片收官）
- Commit：`fe62f2b34`（及 Phase 9 审核加固提交）
- 首屏 gzip 实测体积：`123.55 kB / 145 kB`（entry `10.40 kB` + vendor-react `69.46 kB` + vendor-router `32.07 kB` + vendor-query `11.62 kB`，零 AntD）
- Vitest / Playwright 用例总数：Vitest **41 套件 / 470 例全绿**；Playwright **158 / 158 全绿**（含 `mockup-visual.spec.ts` 8 组 12 核心视图 × Light/Dark × 1440×900/390×844，实测 `FloatingSaveBar`、QA 四阶段与分屏提示词对照、Memory 审核台、语义画布 `300px` 详情栏、Copilot 并排调试，零全局 `overflow-x` 兜底）；后端 Maven 18 模块全量单测 + `standalone` 10/10 核心用例全绿；`audit:ci` 0 high/critical。
