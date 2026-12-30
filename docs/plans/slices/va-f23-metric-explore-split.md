# 切片任务包：VA-F23 指标探索页 `/metric/detail/:id` 四段式与「左趋势图 + 右 `400px` 明细表」双栏对齐

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 7 — 指标市场与指标探索对齐（第 2 刀 · Phase 7 收官）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §9 Task `F23`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L1303–1392（圆角顶栏卡、4 列紧凑定义信息卡、胶囊式下钻与筛选条件卡、**左趋势图 + 右 `400px` 查询结果滚动明细表双栏**） |
| 2. 原型假行为排除 | **严禁** 渲染 Mockup 中的“查询条件仅改写演示数据”提示横幅！所有查询与下载均走真实语义查询接口 |
| 3. **受保护选择器（`e2e/p5-market-explore.spec.ts`）** | `metric-explore-page`、`metric-explore-title`、`metric-explore-star`、`metric-explore-auth`、`metric-explore-define-type`、`metric-explore-define-table`、`metric-explore-drill-open`、`metric-explore-drill-modal`、`metric-explore-drill-dim-${id}`、`metric-explore-drill-confirm`、`metric-explore-drill-opt-${bizName}`、`metric-explore-range`、`metric-explore-transform`、`metric-explore-filter-add`、`metric-explore-filter-dim-${i}`、`metric-explore-filter-value-${i}`、`metric-explore-filter-pick-${i}`、`metric-explore-filter-remove-${i}`、`metric-explore-query`、`metric-explore-download`、`metric-explore-chart`、`metric-explore-series-0`、`metric-explore-table` |

---

## 1. 范围与严格文件白名单

### 做
1. **顶栏圆角白卡**：
   - 左：`32×32` 返回按钮 + `metric-explore-title` 标题 + 等宽 `bizName` + 敏感度/发布态语义胶囊 + `metric-explore-star` 收藏星标按钮；
   - 右：管理操作（`metric-explore-drill-open` 下钻维度配置、编辑口径入口）+ 主操作（`metric-explore-query` 查询、`metric-explore-download` 下载）。
2. **4 列紧凑口径定义圆角卡**：
   - 将指标基础元信息（中文名、英文名、别名、分类标签、所属模型、`metric-explore-define-type` 定义类型、数据格式化、创建人/更新时间）排为 4 列（窄屏 2 列）清晰键值网格，下方紧接等宽表达式框与 `metric-explore-define-table` 度量/字段明细表（保留折叠或分卡交互，但所有既有 `metric-explore-define-*` 默认对测试保持原可见策略，先读 `e2e/p5-market-explore.spec.ts` 核对是否需点击页签或默认在场！）。
3. **查询与下钻条件圆角卡**：
   - 单卡紧凑排布日期范围 `metric-explore-range`、日/周/月或汇总切换 `metric-explore-transform`、**胶囊式可点选下钻维度行**（`metric-explore-drill-opt-${bizName}`，激活项套 `.s2-selected`）以及动态维度过滤条件行（`metric-explore-filter-*`）。
4. **左趋势图 + 右 `400px` 明细表双栏结果区**：
   - 采用 `grid-template-columns: minmax(0, 1fr) 400px`（`<1200px` 上下堆叠）：
     - 左圆角白卡（`metric-explore-chart`）：升级 `TrendChart` SVG 视觉（虚线水平参考网格线、主色 `var(--s2-color-primary)` 折线与底部柔和渐变面积填充、圆点数据标记，保留 `metric-explore-series-0`）；
     - 右 `400px` Sticky 圆角白卡（`metric-explore-table`）：标题 + 结果行数胶囊 + `max-height: 420px` 固定表头滚动明细表。

### 不做
- 不引入 ECharts 进指标探索 chunk（保持轻量原生 SVG `TrendChart`，严守 `size-limit` 预算）。

### 文件白名单
- `webapp/apps/console/src/features/metric/metric-explore-page.tsx`
- `webapp/apps/console/src/features/metric/trend-chart.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-market.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-explore-*` 段）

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
  `feat(console): align MetricExplorePage 4-column definition card and chart/table split layout with Mockup`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 `feat(console): align MetricExplorePage 4-column definition card and chart/table split layout with Mockup`
- 门禁执行摘要：`typecheck`、`lint`（0 errors）、`test`（40 test files passed）、`build`、`size`（指标探索 chunk 7.85 kB / 20 kB）、`e2e/p5-market-explore.spec.ts`（12/12 passed）、CSS `--s2-*` 静态检查（0 undefined / 0 hex）全部通过。
