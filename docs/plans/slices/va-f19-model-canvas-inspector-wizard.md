# 切片任务包：VA-F19 模型管理页签、语义画布右侧 `300px` 节点详情栏与 3 步创建向导视觉对齐

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 6 — 语义建模工作台全家族视觉对齐（第 3 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §8 Task `F19`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L2319–2361（模型列表/语义画布切换 + 画布左侧四色节点图例 + **右侧 `300px` 常驻节点与关系详情栏**）、L2611–2636（模型创建向导头部 `①→②→③` 步骤胶囊与类型选择大卡片） |
| 2. G6 画布懒加载红线 | `canvas-graph.tsx` 属于独立懒加载 `graph-canvas` chunk（`package.json` 预算 `460 KB`），**严禁在非懒加载路径静态 import `@antv/g6`**！仅通过给 `CanvasGraph` 增加轻量 `onSelectNode?: (nodeMeta) => void` 回调将点击节点信息传给 `ModelManageTab` 右侧 `300px` 面板 |
| 3. **受保护选择器（`e2e/model-directory.spec.ts`）** | `model-tab`、`model-empty`、`model-search`、`model-view-canvas`、`model-canvas`、`model-create`、`model-relation-create`、`model-relation-drawer`、`model-relation-save`、`model-rela-source`、`model-rela-target`、`model-rela-join`、`model-rela-left`、`model-rela-operator`、`model-rela-right`、`model-row-${id}`、`model-detail-${id}`、`model-edit-${id}`、`model-toggle-${id}`、`model-delete-${id}`、`model-delete-modal`、`model-delete-confirm`、`model-delete-cancel`；以及 `model-wizard*` 全部 25 个 `data-testid` |

---

## 1. 范围与严格文件白名单

### 做
1. **`ModelManageTab` 与语义画布右 `300px` 详情台**：
   - 顶部工具白卡：左搜索框 `model-search`；右 `Segmented` 切换（列表 | `model-view-canvas` 语义画布）+ `model-relation-create` 关系管理按钮 + `model-create` 创建模型主按钮；
   - 列表视图：状态列换用胶囊 `Switch`（保留 `model-toggle-${id}`），模型名支持醒目主色链接进入详情（`model-detail-${id}`）；
   - 画布视图（`data-testid="model-canvas"`）：升级为 **`grid-template-columns: minmax(0, 1fr) 300px`**（`<1024px` 上下堆叠）：
     - 左画布区：左上悬浮圆角半透明四色节点图例条（`主题域` / `数据模型` / `指标` / `维度`），`CanvasGraph` 支持点击节点回调；
     - 右 `300px` 节点/关系详情栏（`data-testid="model-canvas-inspector"`）：未选中节点时展示当前域概览（模型总数、模型间关联边列表、点击边可直接编辑或点新增关联）；选中任意模型/指标/维度节点时展示节点类型徽标、中文名、等宽 `bizName`、所属模型以及一键「进入模型详情 →」按钮。
2. **`ModelWizardModal` 步骤胶囊与视觉对齐**：
   - 弹窗顶栏右侧补齐步骤指示胶囊条：新建模式显示 `① 构建方式 → ② 数据源与基础信息 → ③ 字段角色映射`，编辑模式显示 `① 基础信息 → ② 字段角色映射`（当前步 `.s2-badge-primary`、已完成步 `.s2-badge-success`、未达步 `.s2-badge-muted`）；
   - Step 1 构建方式选择（`model-wizard-type-fast` 快速建表 vs `model-wizard-type-sql` SQL 自定义）升级为双列大图标可点卡片（激活态 `.s2-selected`）；Step 3 字段映射表固定表头并美化角色胶囊。

### 不做
- 不改动 `model-wizard` 的预检（preflight）与提交流程。

### 文件白名单
- `webapp/apps/console/src/features/model/canvas-graph.tsx`
- `webapp/apps/console/src/features/model/model-manage-tab.tsx`
- `webapp/apps/console/src/features/model/model-wizard-modal.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-model.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-model-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/model-directory.spec.ts
```

- **建议 Commit Message**：
  `feat(console): add 300px node inspector to semantic canvas and step indicator to ModelWizardModal`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工
- Commit：随本切片提交（见 `git log`）
- 门禁执行摘要：`typecheck` / `lint`（0 error）/ `vitest`（40 文件 465 用例全绿）/ `build` / `size-limit`（模型管理页签 `4.52 kB` / 限 20 kB，模型向导 `4.64 kB` / 限 20 kB，G6 画布 `444.46 kB` / 限 460 kB）/ Playwright `e2e/model-directory.spec.ts`（10/10 passed）
