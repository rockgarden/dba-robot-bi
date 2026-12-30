# 切片任务包：VA-F20 模型详情页头卡与指标/维度列表及 `220px` 侧栏编辑页对齐

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 6 — 语义建模工作台全家族视觉对齐（第 4 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §8 Task `F20`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L1393–1501（指标/维度编辑页：顶部圆角头卡 + **左 `220px` Sticky 分区导航与编辑约定提示卡 + 右双列白卡表单**）、L2362–2462（模型详情统一头卡 + 3 子页签计数 + 指标/维度列表与上下文批量条） |
| 2. **⚠️ 敏感度筛选 `<select>` 红线** | 检查 `e2e/metric-editor.spec.ts` 与 `e2e/dimension-permission.spec.ts` 中的 `metric-sensitive-filter` 与 `dimension-sensitive-filter`：测试对其调用 `.selectOption(...)`！因此若增加胶囊筛选或美化筛选条，**必须保留该 `data-testid` 挂载在原生 `<select>`（或同步 `.s2-sr-only` `<select>`）上**，确保 `.selectOption` 100% 通过！ |
| 3. 受保护选择器清单 | `model-detail-page`、`model-detail-back`、`model-detail-tab-metric`、`model-detail-tab-dimension`、`model-detail-tab-permission`；`metric-tab`、`metric-search`、`metric-search-btn`、`metric-sensitive-filter`、`metric-batch-bar` 及全部 `metric-batch-*` / `metric-row-*` / `metric-select-*` / `metric-toggle-*` / `metric-delete-*` / `metric-editor-*` / `metric-measure-*` / `metric-drill-*` / `metric-leave-*`；`dimension-tab`、`dimension-search`、`dimension-search-btn`、`dimension-sensitive-filter`、`dimension-batch-bar` 及全部 `dimension-*` 选择器 |

---

## 1. 范围与严格文件白名单

### 做
1. **`ModelDetailPage`（`data-testid="model-detail-page"`）统一头卡**：
   - 上半部浅灰底：`32×32` 返回方钮（`model-detail-back`）+ 模型标题 + 等宽 `bizName` + 状态绿/灰胶囊 + 模型描述；
   - 下半部白底下划线三子页签（`model-detail-tab-metric`、`model-detail-tab-dimension`、`model-detail-tab-permission`），前两个页签附带指标总数与维度总数小胶囊。
2. **`MetricListTab` & `DimensionListTab` 视觉统一**：
   - 筛选栏包装为独立圆角白卡；勾选行后展开的 `metric-batch-bar` / `dimension-batch-bar` 升级为主色浅底圆角高亮条；
   - 表格敏感度列采用语义胶囊（高/核心 `.s2-badge-error`、中/重要 `.s2-badge-warn`、低/普通 `.s2-badge-muted`），状态列采用胶囊 `Switch`（保留 `metric-toggle-${id}` / `dimension-toggle-${id}`）。
3. **`MetricEditorPage` & `DimensionEditorPage` 左 `220px` 侧栏工作台布局**：
   - 顶栏换为圆角白卡：左 `返回` 方钮（`metric-editor-back` / `dimension-editor-back`）+ 标题 + 类型/敏感度胶囊 + 脏标记；右取消与保存主按钮（`metric-editor-save` / `dimension-editor-save`）；
   - 主体采用 **`grid-template-columns: 220px minmax(0, 1fr)`**（`<960px` 单列）：
     - 左 `220px` Sticky 侧栏：上卡为分区切换导航（例如指标编辑的「基础信息」与 `metric-editor-tab-expr`「口径表达式 & 度量」切换项，激活项带主色左竖条与浅底；维度编辑的「基础信息」与「类型与时间格式」锚点卡）；下卡为浅色 `ℹ️ 编辑约定` 提示卡（说明英文名不可改、表达式引用规范与下钻维度作用）；
     - 右主表单区：圆角白卡双列网格排版，编辑态不可改字段（如 `bizName`）统一用浅灰底只读样式。

### 不做
- 不修改 `metric-form-logic.ts` 与 `dimension-logic.ts` 的校验和提交 payload。

### 文件白名单
- `webapp/apps/console/src/features/model/model-detail-page.tsx`
- `webapp/apps/console/src/features/metric/metric-list-tab.tsx`
- `webapp/apps/console/src/features/dimension/dimension-list-tab.tsx`
- `webapp/apps/console/src/features/metric/metric-editor-page.tsx`
- `webapp/apps/console/src/features/dimension/dimension-editor-page.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-model.ts`
- `webapp/apps/console/src/shared/i18n/zh-CN-metric.ts`
- `webapp/apps/console/src/shared/i18n/zh-CN-dimension.ts`
- `webapp/apps/console/src/styles/global.css`（仅模型详情与指标/维度列表编辑段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/model-directory.spec.ts e2e/metric-editor.spec.ts e2e/dimension-permission.spec.ts e2e/p5-market-explore.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align ModelDetailPage header and 220px sider layout on Metric/Dimension editor pages`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工
- Commit：随本切片提交（见 `git log`）
- 门禁执行摘要：`typecheck` / `lint`（0 error）/ `vitest`（40 文件 465 用例全绿）/ `build` / `size-limit`（模型详情 `1.91 kB`、指标页签 `2.95 kB`、指标编辑 `5 kB`、维度页签 `4.24 kB`、维度编辑 `2.88 kB`，均限 20 kB）/ Playwright 4 spec（42/42 passed）
