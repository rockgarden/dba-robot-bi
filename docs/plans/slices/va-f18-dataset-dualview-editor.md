# 切片任务包：VA-F18 数据集管理双视图与全页数据集编辑台（编号区块 + 4 列卡片字段池）对齐

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 6 — 语义建模工作台全家族视觉对齐（第 2 刀）
- **前置依赖**：`va-f02`、`va-f17`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §8 Task `F18`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L199–219（`.dsEdSec` 编号区块头与卡片化字段芯片样式）、L2150–2318（数据集页签工具卡 + 双视图卡片、数据集全页编辑台双列基础区 + `[1] 关联模型` + `[2] 维度/指标选择` 4 列卡片池） |
| 2. **⚠️ 控件类型兼容红线** | ① `DataSetTab` 的 `dataset-status` 若在 `domain.spec.ts` 中被 `.selectOption(...)` 调用（先读 `e2e/domain.spec.ts` 核实！），在使用 `Segmented` 展示状态筛选时必须同步保留 `<select className="s2-sr-only" data-testid="dataset-status">`！② `DatasetEditorPage` 的 `dse-model-select`、`dse-field-check-dimension-${id}`、`dse-field-check-metric-${id}`、`getByRole('checkbox', { name: 'Jack' })` 必须 100% 保留原有 `data-testid` 与原生 checkbox / select 可操作性！ |
| 3. 受保护选择器全集 | `dataset-tab`、`dataset-search`、`dataset-status`、`dataset-view-card`、`dataset-view-table`、`dataset-card-${id}`、`dataset-row-${id}`、`dataset-toggle-${id}`、`dataset-delete-${id}`、`dataset-delete-modal`、`dataset-delete-confirm`、`dataset-delete-cancel`；`dse-page`、`dse-back`、`dse-title`、`dse-dirty`、`dse-save`、`dse-name`、`dse-bizname`、`dse-owner`、`dse-description`、`dse-lock`、`dse-ai-fill`、`dse-time-mode`、`dse-unit`、`dse-period`、`dse-limit`、`dse-models`、`dse-model-select`、`dse-field-search`、`dse-field-check-${kind}-${id}`、`dse-selected-list`、`dse-selected-remove-${kind}-${id}`、`dse-meta`、`dse-stale-alert`、`dse-stale-ack`、`dse-leave-modal`、`dse-leave-stay`、`dse-leave-discard` |

---

## 1. 范围与严格文件白名单

### 做
1. **`DataSetTab` 视觉精修**：
   - 筛选栏包装为独立圆角白卡（左搜索框 + 状态筛选；右 `Segmented` 视图切换保留 `dataset-view-card` / `dataset-view-table` + 创建数据集主按钮）；
   - 卡片视图升级为 2 列富卡片（直显名称、等宽 `bizName`、启停胶囊 `Switch` `dataset-toggle-${id}`、描述、关联模型/指标/维度规模微标、底部更新信息与编辑/删除按钮）。
2. **`DatasetEditorPage` 按 Mockup 强化层次**：
   - 顶部吸顶圆角头卡：左 `32×32` 返回方钮（`dse-back`）+ 标题（`dse-title`）+ 未保存胶囊（`dse-dirty`）；右取消与保存主按钮（`dse-save`）；
   - 基础信息双列圆角白卡：左列紧凑排布名称、等宽 `bizName`、责任人选择、默认时间范围/模式/Limit 参数组；右列等高大描述框（`dse-description`，右上角内嵌锁定按钮 `dse-lock` 与智能填充 `dse-ai-fill`）；
   - **`[1]` 编号区块卡（关联模型 `dse-models`）**：区块标题左带 `22×22` 主色圆角数字方块 `1`，已关联模型以带 `📦` 图标与 `.s2-selected` 描边的胶囊展示，保留 `dse-model-select` 添加交互；
   - **`[2]` 编号区块卡（维度 / 指标选择）**：区块标题左带数字方块 `2` + 搜索框 `dse-field-search`；候选池排为 **4 列响应式卡片化字段项**（`≤1200px` 2 列，已勾选套主色浅底边框高亮，内部保留 `dse-field-check-${kind}-${id}` 原生复选框），右侧/下方已选列表 `dse-selected-list` 清晰分组，重名提示与 `dse-stale-alert` 保持醒目黄底横幅，底部 `dse-meta` 以 `·` 分隔单行灰色元信息呈现。

### 不做
- 不改动 `dataset-snapshot-logic.ts` 的快照脏检测与字段去重逻辑。

### 文件白名单
- `webapp/apps/console/src/features/domain/dataset-tab.tsx`
- `webapp/apps/console/src/features/domain/dataset-editor-page.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-domain.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-dataset-*` 与 `.s2-dse-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/domain.spec.ts e2e/dataset-editor.spec.ts e2e/dimension-permission.spec.ts
```

- **建议 Commit Message**：
  `feat(console): polish DataSetTab dual view and DatasetEditorPage numbered sections and 4-column field pool`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工
- Commit：随本切片提交（见 `git log`）
- 门禁执行摘要：`typecheck` / `lint`（0 error）/ `vitest`（40 文件 465 用例全绿）/ `build` / `size-limit`（数据集编辑台 `5.46 kB` / 限 20 kB，语义建模页 `7.74 kB` / 限 20 kB）/ Playwright `e2e/domain.spec.ts` + `e2e/dataset-editor.spec.ts` + `e2e/dimension-permission.spec.ts`（26/26 passed）
