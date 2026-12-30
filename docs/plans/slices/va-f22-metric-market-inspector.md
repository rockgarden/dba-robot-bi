# 切片任务包：VA-F22 指标市场 `/metric` 分段筛选条与右侧 `400px` Sticky 指标详情台（`MetricInspector`）

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 7 — 指标市场与指标探索对齐（第 1 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §9 Task `F22`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线（极重要！）

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L1217–1302（页头统计胶囊、分段筛选条、列表/卡片切换、**右侧 `400px` Sticky 指标详情台 `#metInspector`**）、L4886–4953（`renderMetInspector` 元信息双列网格与表达式预览） |
| 2. **⚠️ 关键 E2E 红线 1（原生 `<select>` 同步）** | `e2e/p5-market-explore.spec.ts:300-310` 直接调用：`page.getByTestId('metric-market-sensitive-filter').selectOption('1')`、`page.getByTestId('metric-market-show-filter').selectOption('onlyShowMe')`、`selectOption('hasCollect')`！Playwright `.selectOption()` 只能作用在 `<select>` 标签上！因此在使用 `Segmented` 渲染敏感度与归属胶囊筛选的同时，**必须并存同步保留 `<select className="s2-sr-only" data-testid="metric-market-sensitive-filter">` 与 `<select className="s2-sr-only" data-testid="metric-market-show-filter">`**（`metric-market-domain-filter` 保持可见 `<select>`）！ |
| 3. **⚠️ 关键 E2E 红线 2（严格防重复文案冲突）** | 右侧 `MetricInspector` 内渲染的操作按钮 **不要复用左侧行内按钮的 `metric-market-publish-${id}` 或 `metric-market-delete-${id}` `data-testid`**（详情台使用独立 `metric-inspector-explore` / `metric-inspector-edit` 等前缀），防止 `getByTestId('metric-market-publish-101')` 在 Playwright strict mode 下命中 2 个节点！且点击左侧表格/卡片内的指标名称链接仍直接跳转 `/metric/detail/${row.id}`！ |
| 4. 受保护选择器清单 | `metric-market-total`、`metric-market-search`、`metric-market-search-btn`、`metric-market-domain-filter`、`metric-market-sensitive-filter`、`metric-market-show-filter`、`metric-market-view-card`、`metric-market-row-${id}`、`metric-market-card-${id}`、`metric-market-select-all`、`metric-market-select-${id}`、`metric-market-publish-${id}`、`metric-market-delete-${id}`、`metric-market-delete-modal`、`metric-market-delete-confirm`、`metric-market-delete-cancel`、`metric-market-batch-*`、`metric-market-class-*`、`metric-market-download-*` |

---

## 1. 范围与严格文件白名单

### 做
1. **页头与分段筛选条**：
   - 采用 `PageHeader`：标题 + `data-testid="metric-market-total"` `.s2-badge-primary` `共 N 个指标` + 副标题；
   - 筛选工具区：搜索输入框 `metric-market-search` + 搜索按钮 `metric-market-search-btn` + 主题域下拉 `metric-market-domain-filter` + 敏感度 `Segmented`（全部 / 普通 / 重要 / 核心，旁附同步 `.s2-sr-only` `<select data-testid="metric-market-sensitive-filter">`）+ 归属 `Segmented`（全部 / 我创建的 / 我收藏的，旁附同步 `.s2-sr-only` `<select data-testid="metric-market-show-filter">`）+ 视图 `Segmented`（列表 | 卡片，保留 `metric-market-view-card`）。
2. **主从双栏布局 `grid-template-columns: minmax(0, 1fr) 400px`（`<1280px` 上下排列）**：
   - **左栏**：批量操作高亮条（有勾选时）+ 表格或 2 列富卡片网格 + 底部分页条；点击表格行空白处或卡片空白处更新 `inspectedId`（列表加载完成后若当前无有效 `inspectedId` 则默认选中当前页第一条指标，当前激活行套 `.s2-row-active` / 卡片套 `.s2-selected`）；
   - **右栏 `400px` Sticky 指标详情台（`data-testid="metric-market-inspector"`）**：
     - 头部：主色小标签 `指标详情` + 指标名 + `#id` + 敏感度与发布状态双胶囊；
     - 口径描述块：展示 `description`（为空时显示“暂无口径说明”）；
     - 2 列元信息网格：英文名（等宽 `bizName`）、定义类型（`typeParams` / `metricDefineType`）、所属主题域/模型、分类标签胶囊、创建人、更新时间；
     - 口径表达式预览：等宽浅灰代码块展示指标表达式（若列表项已带或通过轻量详情读取，未携带时展示类型摘要，绝不报错阻塞）；
     - 底栏操作区：`探索指标 →` 主按钮（跳 `/metric/detail/${row.id}`）与（有权限时）`编辑口径` 次级按钮（跳模型下指标编辑页）。

### 不做
- 不改动 `queryMetric` 请求体字段映射与批量操作弹窗逻辑。

### 文件白名单
- `webapp/apps/console/src/features/metric/metric-market-page.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-market.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-market-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-market-explore.spec.ts
```

- **建议 Commit Message**：
  `feat(console): add segmented filters and 400px sticky MetricInspector panel to MetricMarketPage`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 `feat(console): add segmented filters and 400px sticky MetricInspector panel to MetricMarketPage`
- 门禁执行摘要：`typecheck`、`lint`（0 errors）、`test`（40 test files passed）、`build`、`size`（指标市场 chunk 5.45 kB / 20 kB）、`e2e/p5-market-explore.spec.ts`（12/12 passed）、CSS `--s2-*` 静态检查（0 undefined / 0 hex）全部通过。
