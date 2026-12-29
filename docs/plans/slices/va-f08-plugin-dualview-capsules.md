# 切片任务包：VA-F08 插件管理 `/plugin` 列表/卡片双视图与编辑台胶囊选择器对齐

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 3 — 账户四弹窗与连接配置三域（第 4 刀 · Phase 3 收官）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §5 Task `F08`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L1101–1216（页头筛选 + `☰ 列表 / ⊞ 卡片` 双视图 + 右 `440px` 编辑台）、L4589–4673（卡片渲染与胶囊数据集点选器） |
| 2. 默认视图红线 | **默认视图必须保持 `'table'`（列表视图）**，确保既有 `e2e/plugin.spec.ts` 进入 `/plugin` 时 `plugin-row-{id}` 直接在场！ |
| 3. **胶囊复选框红线** | `e2e/plugin.spec.ts` 使用 `getByLabel('数据集 1')` 操作复选框！把数据集树改造为分组胶囊点选样式时，`<label>` 内部 **必须保留 `<input type="checkbox" className="s2-sr-only" aria-label={...} checked={...} onChange={...} />`**！ |

### 受保护选择器核对清单（`e2e/plugin.spec.ts`）
- `data-testid`：`plugin-count`、`plugin-new`、`plugin-empty`、`plugin-row-{id}`、`plugin-editor`、`plugin-editor-delete`、`plugin-name-input`、`plugin-url-input`、`plugin-example-add`、`plugin-example-row-{i}`、`plugin-param-add`、`plugin-param-row-{i}`、`plugin-reset`、`plugin-save`、`plugin-delete-modal`、`plugin-delete-confirm`、`plugin-delete-cancel`
- `getByLabel`：`搜索插件名称、函数描述`、`插件类型`、`解析模式`、`数据集`、`数据集 1`、`高度`、`维度 1`

---

## 1. 范围与严格文件白名单

### 做
1. **`PluginListPage`**：
   - 采用 `PageHeader` 统一顶栏：标题 + `data-testid="plugin-count"` 主色胶囊 + 副标题；右侧保持搜索框、类型下拉、解析模式下拉、数据集下拉，新增 `Segmented` 视图切换（`table` 默认 | `card`，分别挂 `data-testid="plugin-view-table"` / `plugin-view-card`）+ `data-testid="plugin-new"` 主按钮。
   - 列表视图激活行套 `.s2-row-active`，类型与解析模式套语义胶囊。
   - 新增卡片视图（`view === 'card'`，2 列响应式圆角卡片网格，`data-testid="plugin-card-${row.id}"`）：头部展示插件名称、类型主色胶囊与解析模式胶囊；中部 2 行截断展示函数描述（`pattern`）与已绑定数据集名称胶囊列表；底部展示更新人与操作按钮（编辑 / 只读查看、权限门控下的删除），点击卡片选中并在右栏编辑台打开。
2. **`PluginEditorPanel`**：
   - `插件类型` 与 `解析模式` 并排为 2 列网格；
   - 数据集选择区升级为按主题域分组的胶囊芯片池（已选套 `.s2-selected` 主色浅底描边，内嵌 `.s2-sr-only` 原生 `<input type="checkbox">` 保持 `getByLabel` 100% 兼容）；
   - 示例问题与参数配置的新增按钮（`plugin-example-add`、`plugin-param-add`）美化为全宽虚线圆角按钮。

### 不做
- 不改动 `MsgWebPage` iframe 沙箱策略与只读用户禁用门控（已在复审 commit `c371ea70f` 加固）。

### 文件白名单
- `webapp/apps/console/src/features/plugin/plugin-list-page.tsx`
- `webapp/apps/console/src/features/plugin/plugin-editor-panel.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-plugin.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-plugin-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/plugin.spec.ts
```

- **建议 Commit Message**：
  `feat(console): add card/table dual view and capsule pickers to Plugin management`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 git log（`feat(console): add card/table dual view and capsule pickers to Plugin management`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40 文件全绿 / `build` / `size`（插件管理 `7.16 kB / 16 kB`、首屏 `123.31 kB / 145 kB`） / Playwright `e2e/plugin.spec.ts` 7/7 PASS。
