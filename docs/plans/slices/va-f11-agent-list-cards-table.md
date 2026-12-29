# 切片任务包：VA-F11 助理列表页 `/agent` 统一页头、状态分段筛选与富卡片/高密度表格对齐

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 5 — 助理管理与详情五页签视觉对齐（第 1 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §7 Task `F11`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线（极重要！）

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L284–341（页头统计胶囊、搜索、状态分段筛选、列表/卡片切换）、L4830–4920（3 列富卡片微抬升与高密度表格） |
| 2. **⚠️ 关键 E2E 红线 1（默认列表视图）** | `e2e/agent.spec.ts` 进入 `/agent` 后直接执行 `getByRole('cell', { name: '指标解读助手', exact: true })`！因此 **默认视图必须保持 `'table'`（列表视图）**，点击 `data-testid="agent-view-cards"` 才切换到卡片视图！ |
| 3. **⚠️ 关键 E2E 红线 2（禁现 `'对话测试'`）** | `e2e/agent.spec.ts:604` 明确断言卡片列表页 `expect(page.getByText('对话测试')).toHaveCount(0)`！因此 `/agent` 的**卡片和表格上严禁渲染“对话测试”按钮或字样**（对话测试入口只存在于助理详情页顶栏）！ |
| 4. 受保护选择器清单 | `data-testid`：`agent-view-cards`（及 `agent-view-table`）、`agent-cards`、`agent-card-${id}`、`agent-delete-modal`；`getByLabel('搜索助理名称或描述')`；按钮名：`删除`、`确认删除` |

---

## 1. 范围与严格文件白名单

### 做
1. 顶栏换用 `PageHeader`：
   - 左：标题 + `.s2-badge-primary` 统计胶囊（展示 `共 X 个助理 · Y 个已启用`，同时确保兼容 `agent-list-page.test.tsx` 对总数文本的断言）+ 副标题；
   - 右：搜索框（`aria-label="搜索助理名称或描述"`）+ 新增 `Segmented` 状态筛选（`all` 全部 / `enabled` 已启用 / `disabled` 已禁用）+ `Segmented` 视图切换（`table` 默认 | `cards`，保留 `data-testid="agent-view-cards"`）+ 新建助理主按钮。
2. 卡片视图（`data-testid="agent-cards"`，3 列响应式网格）：
   - 每张卡 `data-testid="agent-card-${row.id}"`，hover 微抬升 `transform: translateY(-2px); box-shadow: var(--s2-shadow-lg)`；
   - 卡片上栏：助理图标头像 + 名称 + 生效版本胶囊（若有）+ 右上启停胶囊 `Switch`（保留权限门控与乐观/真实状态更新）；
   - 卡片中栏：描述（2 行截断）+ 能力标签行（解析 `toolConfig` 统计工具个数胶囊 + `isOpen ? '全员公开' : '指定范围'` 可见范围胶囊）；
   - 卡片底栏：创建人/更新时间 + `进入配置` / `删除` 操作（**严禁写“对话测试”**）。
3. 列表视图：补齐「能力与范围」（工具数胶囊 + 可见范围胶囊）列，状态列换用胶囊 `Switch`。
4. 更新 `agent-list-page.test.tsx` 覆盖状态分段筛选（全部 / 已启用 / 已禁用）。

### 不做
- 不修改助理详情页（`va-f12`–`va-f16` 处理）。

### 文件白名单
- `webapp/apps/console/src/features/agent/agent-list-page.tsx`
- `webapp/apps/console/src/features/agent/agent-list-page.test.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN.ts`（或 `zh-CN-agent.ts`）
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-agent-*` 列表/卡片段）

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
  `feat(console): align AgentListPage header, status filter, rich cards, and table columns with Mockup`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 git log（`feat(console): align AgentListPage header, status filter, rich cards, and table columns with Mockup`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40（461/461 PASS） / `build` / `size`（助理列表 `2.84 kB / 12 kB`，首屏 `123.48 kB / 145 kB`） / Playwright `e2e/agent.spec.ts` 19/19 PASS。
