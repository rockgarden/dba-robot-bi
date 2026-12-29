# 切片任务包：VA-F15 工具配置页签（双列富卡片 + 胶囊编辑台）与版本历史右侧滑出抽屉对齐

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 5 — 助理管理与详情五页签视觉对齐（第 5 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §7 Task `F15`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L721–826（工具配置顶栏分段筛选、左 2 列富卡片网格 + 右 `440px` Sticky 编辑台）、L2823–2856（`520px` 右侧全高滑出版本历史抽屉与 Diff 对照） |
| 2. **⚠️ 胶囊复选框 E2E 红线** | `e2e/agent.spec.ts:630-635` 使用 `getByLabel('销售数据集')` 与 `getByLabel('客服数据集').uncheck()`！因此把右侧编辑台的数据集/插件树改造为胶囊芯片池时，`<label>` 内部 **必须保留 `<input type="checkbox" className="s2-sr-only" aria-label={...} checked={...} onChange={...} />`**！ |
| 3. 受保护选择器清单 | `agent-tools-tab`、`agent-tools-card-${tool.id}`、`getByRole('button', { name: '新增工具' })`、`getByLabel('工具名称')`、`getByLabel('销售数据集')`、`getByLabel('客服数据集')`；`agent-version-drawer`、`agent-version-diff`、`getByRole('button', { name: '载入编辑' })`、`getByRole('button', { name: '设为生效' })`、`getByRole('button', { name: '与生效版对比' })` |

---

## 1. 范围与严格文件白名单

### 做
1. **`AgentToolsTab` 视觉升级**：
   - 顶部工具栏圆角白卡：左展示标题 + `.s2-badge-primary` `{count} 个工具` + 说明文案；右展示 `Segmented` 工具类型过滤（`全部` + 各类型）+ `新增工具` 主按钮；
   - 主体 `grid-template-columns: minmax(0, 1fr) 440px`（`<1100px` 单列）：
     - 左侧 **2 列响应式富卡片网格**：每张卡（`data-testid="agent-tools-card-${tool.id}"`，选中态套 `.s2-selected`）头部展示类型主色胶囊 + 工具名 + 删除小按钮；中部以浅色胶囊列出已绑定数据集名称 / 插件名称及 `示例 N 条`（历史遗留不兼容类型展示黄色告警微标）；
     - 右侧 `440px` Sticky 圆角编辑台：头部展示 `新建工具 / 编辑工具` 主色标签，数据集与插件选择升级为分组胶囊芯片（内嵌 `.s2-sr-only` 原生 checkbox），示例问题新增按钮升级为全宽虚线次级按钮。
2. **`AgentVersionDrawer` 右侧全高滑出抽屉升级**：
   - 保持基于 `<Modal>` 的焦点陷阱与 `Escape` 栈管理（保留 `data-testid="agent-version-drawer"`），通过 `maskClassName` / `dialogClassName` 将弹窗定位升级为贴右侧全高抽屉（`margin-left: auto; width: min(560px, 100vw); height: 100vh; border-radius: 16px 0 0 16px` + `s2-slide-in-right` 入场动效）；
   - 版本卡片按生效态（绿底 `.s2-badge-success` `当前生效`）与候选/历史态分区高亮，`agent-version-diff` 对比区美化为双栏等宽浅灰对比块。

### 不做
- 不改动 `tools-logic.ts` 与 `version-logic.ts` 的序列化与对比算法。

### 文件白名单
- `webapp/apps/console/src/features/agent/agent-tools-tab.tsx`
- `webapp/apps/console/src/features/agent/agent-version-drawer.tsx`
- `webapp/apps/console/src/features/agent/agent-tools-tab.test.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-tools-*` 与 `.s2-version-drawer*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align AgentToolsTab 2-column rich cards and right slide-over AgentVersionDrawer with Mockup`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 git log（`feat(console): align AgentToolsTab 2-column rich cards and right slide-over AgentVersionDrawer with Mockup`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40（463/463 PASS） / `build` / `size`（助理详情 `23.95 kB / 30 kB`，首屏 `123.49 kB / 145 kB`） / Playwright `e2e/agent.spec.ts` 19/19 PASS。
