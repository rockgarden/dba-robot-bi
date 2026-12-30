# 切片任务包：VA-F26 五大列表页搜索/筛选/视图模式 URL Search Params 无侵入同步

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 9 — URL 状态同步与双主题视觉总验收（第 1 刀）
- **前置依赖**：`va-f06`、`va-f07`、`va-f08`、`va-f11`、`va-f22`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §11 Task `F26`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 URL 默认态零污染红线

| 项目 | 说明 |
| --- | --- |
| 1. 架构依据 | `AGENTS.md` 状态归属规范：“URL 状态进 router，服务端状态进 TanStack Query”；列表页视图模式与筛选条件写入 URL 查询参数，支持刷新保留与深链分享 |
| 2. **⚠️ URL 默认态零污染红线** | 既有 E2E 用例（如 `expect(page).toHaveURL(/\/database$/)`）对默认进入页面时的 URL 尾部有精确正则匹配！因此 `useUrlParam(key, defaultValue)` **在初始进入页面时绝不能主动改写 URL，且当用户将状态切回 `defaultValue`（如 `q === ''`、`view === 'table'`、`status === 'all'`）时必须从 `URLSearchParams` 中 `delete(key)`**，保证默认态 URL 干净无任何 `?xxx=` 尾巴！ |
| 3. 单测兼容要求 | 单测若使用 `<MemoryRouter>`，确认相关页面单测均包裹在 Router 环境内（`agent-list-page.test.tsx`、`llm-list-page.test.tsx`、`database-list-page.test.tsx` 跑通零报错） |

---

## 1. 范围与严格文件白名单

### 做
1. 新建通用 Hook `src/shared/ui/use-url-state.ts`（及 `use-url-state.test.ts`）：
   - `useUrlParam<T extends string>(key: string, defaultValue: T, allowedValues?: readonly T[]): [T, (next: T) => void]`
   - 读取：`searchParams.get(key)`，若不存在或不在 `allowedValues`（当传入白名单时）内则返回 `defaultValue`；
   - 写入：调用 `setSearchParams((prev) => { const nextParams = new URLSearchParams(prev); if (!next || next === defaultValue) nextParams.delete(key); else nextParams.set(key, next); return nextParams; }, { replace: true })`（采用函数式更新避免同帧写多个参数互相覆盖！）。
2. 将以下 5 个列表页的筛选与视图状态接入 `useUrlParam`：
   - `agent-list-page.tsx`：`q`（默认 `''`）、`status`（默认 `'all'`）、`view`（默认 `'table'`）
   - `plugin-list-page.tsx`：`q`（默认 `''`）、`type`（默认 `''`）、`parseMode`（默认 `''`）、`view`（默认 `'table'`）
   - `metric-market-page.tsx`：`q`（默认 `''`）、`domain`（默认 `''`）、`sensitive`（默认 `''`）、`show`（默认 `'all'` 或原默认值）、`view`（默认 `'table'`）
   - `database-list-page.tsx`：`q`（默认 `''`）、`type`（默认 `''`）
   - `llm-list-page.tsx`：`q`（默认 `''`）
3. 编写 `use-url-state.test.ts` 覆盖：深链初值读取、非法枚举值回退默认值、同帧连续更新两个不同 key 不互相覆盖、重置回默认值时 URL 查询串清空。

### 不做
- 不把敏感数据、表单草稿或大段文本写入 URL。

### 文件白名单
- `[新增]` `webapp/apps/console/src/shared/ui/use-url-state.ts`
- `[新增]` `webapp/apps/console/src/shared/ui/use-url-state.test.ts`
- `webapp/apps/console/src/features/agent/agent-list-page.tsx`
- `webapp/apps/console/src/features/plugin/plugin-list-page.tsx`
- `webapp/apps/console/src/features/metric/metric-market-page.tsx`
- `webapp/apps/console/src/features/database/database-list-page.tsx`
- `webapp/apps/console/src/features/llm/llm-list-page.tsx`

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false run e2e
```

- **建议 Commit Message**：
  `feat(console): sync list filters and view modes with URL search params`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 `feat(console): sync list filters and view modes with URL search params`
- 门禁执行摘要：`typecheck`、`lint`（0 errors）、`test`（41 套件 468 例全绿，含 `use-url-state.test.ts` 3 例）、`build`、`size`（全部 chunk 低于上限）、全仓 E2E（150/150 passed，含 `plugin.spec.ts` 7/7 复验通过）全部通过。
