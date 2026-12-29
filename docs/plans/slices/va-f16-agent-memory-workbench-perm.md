# 切片任务包：VA-F16 记忆管理主从审核工作台（含状态计数与批量启停）及权限管理双栏总览对齐

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 5 — 助理管理与详情五页签视觉对齐（第 6 刀 · Phase 5 收官）
- **前置依赖**：`va-b04`、`va-b05`、`va-f02`、`va-f03`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §7 Task `F16`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线（极重要！）

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L827–998（记忆管理：四状态计数分片、批量启用/禁用/删除条、左 5 列精简表 + 右 `480px` Sticky 审核编辑台）、L999–1099（权限管理：左双卡 + 右 `360px` 实时权限生效总览卡） |
| 2. **⚠️ 关键 E2E 红线 1（`agent-memory-edit-modal` 生命周期）** | 先通读 `e2e/agent.spec.ts` 记忆管理段！测试断言：① 初始进入记忆 Tab 时 `agent-memory-edit-modal` **不在 DOM 中**（即右栏未选中记录时渲染不带该 testid 的“点击左侧任意记录或『编辑』开始审核”引导空态卡！）；② 点击某行 `编辑` 按钮后，右侧审核台挂载 `data-testid="agent-memory-edit-modal"`；③ 当记录为 `ENABLED` 时 `data-testid="agent-memory-edit-save"` 为 `disabled`；④ 点击审核台内 `button.s2-btn-secondary`（取消/关闭按钮）后取消选中，`agent-memory-edit-modal` 回到 `count === 0`！ |
| 3. **⚠️ 关键 E2E 红线 2（`按状态筛选` `<select>` 同步）** | `e2e/agent.spec.ts` 执行 `getByLabel('按状态筛选').selectOption('PENDING')`！因此在顶部渲染 Mockup 四状态 `Segmented` 分段切换器的同时，**必须并存同步一个 `<select className="s2-sr-only" aria-label="按状态筛选" value={statusFilter} onChange={...}>`**，保证鼠标点分段胶囊与测试调 `.selectOption('PENDING')` 双向同步！ |
| 4. 静默降级红线 | 既有单测与 `e2e/agent.spec.ts` 未拦截新增的 `/api/chat/memory/statusCounts`；当该接口未 mock 或失败时，`retry: false` 静默回退不报错（Segmented 仅显示标签或基于当前 `total` 展示）！ |
| 5. 权限页签受保护选择器 | `agent-permission-tab`、`agent-perm-open`、`agent-perm-viewers`、`agent-perm-save`、`getByLabel('Tom')` |

---

## 1. 范围与严格文件白名单

### 做
1. **`features/agent/api.ts`**：
   - 新增 `getMemoryStatusCounts(agentId: number)` → `GET /api/chat/memory/statusCounts?agentId=...`
   - 新增 `batchUpdateMemoryStatus(body: { agentId: number; ids: number[]; status: 'PENDING' | 'ENABLED' | 'DISABLED' })` → `POST /api/chat/memory/batchUpdateStatus`
2. **`AgentMemoryTab` 升级为主从双栏审核工作台**：
   - 顶栏白卡：左放 `Segmented` 四状态切换（`全部 / 待定 / 已启用 / 已禁用`，带 `statusCounts` 计数徽标 + 同步 `.s2-sr-only` `<select aria-label="按状态筛选">`）；右放问题/SQL 搜索框、大模型评估筛选、人工评估筛选 + `data-testid="agent-memory-create"` 主按钮；
   - 批量操作条：勾选记录后在表头上方展开主色浅底批量条，提供 **`批量启用`**、**`批量禁用`**（调用 `batchUpdateMemoryStatus` 并刷新列表与计数）及 `data-testid="agent-memory-batch-delete"` `批量删除`；
   - 主从双栏 `grid-template-columns: minmax(0, 1fr) 480px`（`<1200px` 单列）：
     - 左表（`data-testid="agent-memory-table"`）精简为高密度 5+1 列：复选框 | 用户问题 & 等宽 S2SQL 摘要 | 评估结论（LLM / 人工双微标）| 状态语义胶囊 | 更新人/时间 | 操作（`编辑`）；点击行或 `编辑` 激活右侧审核台；
     - 右 `480px` Sticky 审核工作台：未选中时展示引导空态卡；选中某行时挂载 `data-testid="agent-memory-edit-modal"`，包含顶部状态胶囊、`ENABLED` 锁定黄色提示条、等宽 S2SQL 与 Schema 编辑框、大模型评估（只读块）vs 管理员人工评估块、底栏 `button.s2-btn-secondary` 取消收起与 `data-testid="agent-memory-edit-save"` 保存按钮（**严格保持 `updateMemory` 提交 payload 键集与既有契约一致**）。
3. **`AgentPermissionTab` 升级为 `1fr + 360px` 双栏**：
   - 左栏拆为两张独立圆角白卡：①「管理权限」卡（蓝色竖条标题头）；②「访问权限」卡（绿色竖条标题头，右上角公开开关保持 `data-testid="agent-perm-open"` 兼容，开启时显示绿底 `🌐 当前助理已对全员公开` 横幅，关闭时显示 `data-testid="agent-perm-viewers"` 组织与用户选择池，保留 `getByLabel('Tom')` 等复选框可访问性）；
   - 右栏 `360px` Sticky「权限生效总览」卡片：实时汇总当前可见策略徽标、管理员名单胶囊、可访问组织/用户名单胶囊及底部 `data-testid="agent-perm-save"` 保存区。
4. 更新 `agent-memory-tab.test.tsx` 与 `agent-permission-tab.test.tsx` 覆盖批量启用/禁用与右侧审核台/生效总览交互。

### 不做
- 不改动新增记忆弹窗与删除二次确认弹窗（`agent-memory-delete-modal`）的既有选择器。

### 文件白名单
- `webapp/apps/console/src/features/agent/api.ts`
- `webapp/apps/console/src/features/agent/agent-memory-tab.tsx`
- `webapp/apps/console/src/features/agent/agent-permission-tab.tsx`
- `webapp/apps/console/src/features/agent/agent-memory-tab.test.tsx`
- `webapp/apps/console/src/features/agent/agent-permission-tab.test.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-memory-*` 与 `.s2-agent-perm-*` 段）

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
  `feat(console): upgrade AgentMemoryTab to master-detail review workbench and align AgentPermissionTab summary`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 git log（`feat(console): upgrade AgentMemoryTab to master-detail review workbench and align AgentPermissionTab summary`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40（465/465 PASS，含批量启用/禁用与右侧权限生效总览单测） / `build` / `size`（助理详情 `25.26 kB / 30 kB`，首屏 `123.48 kB / 145 kB`） / Playwright `e2e/agent.spec.ts` 19/19 PASS。
