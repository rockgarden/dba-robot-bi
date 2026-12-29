# 切片任务包：VA-F06 数源配置 `/database` 列表、编辑台与 `720px` SQL 抽屉视觉对齐

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 3 — 账户四弹窗与连接配置三域（第 2 刀）
- **前置依赖**：`va-b02`、`va-b05`、`va-f02`、`va-f03`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §5 Task `F06`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E / 安全红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L1502–1619（Database View 页头卡片、左表 + 右 `440px` Sticky 编辑台含 `Host/Port/版本` 三列与 `管理员/使用者` 胶囊框）、L1974–2020（`720px` SQL 抽屉含目标连接切换、统计栏与模板变量芯片） |
| 2. 密码安全红线 | 密码框 **永不回显任何后端值或 `"******"`**（维持现有 `password.ts` 盲输入与留空保持原密码策略，DOM 与日志零敏感值） |
| 3. **受保护选择器（`e2e/database-list.spec.ts` & 单测）** | `data-testid="database-editor"`；表单 Label：`连接名称`、`用户名`、`密码`、`JDBC URL`；按钮名：`测试连接`、`保存`（精确匹配 `/^保存$/`）、`删除`、`确认`、`取消` |

---

## 1. 范围与严格文件白名单

### 做
1. **`DatabaseListPage`**：
   - 采用 `PageHeader` 统一顶栏：标题 + `.s2-badge-primary` `共 N 个连接` + 副标题；右侧依次为搜索框、类型筛选下拉、**顶栏 `SQL 查询`（或 `SQL编辑`）快捷按钮**、`新建连接` 主按钮。
   - 表格优化：类型列套 `.s2-badge-muted` 胶囊，当前右侧正在编辑的连接行套 `.s2-row-active` 高亮；顶栏点 `SQL` 按钮时打开 `DatabaseSqlDrawer`（默认预选当前编辑连接或首个有编辑权的连接）。
2. **`DatabaseEditorPanel`（右 `440px` Sticky 圆角卡，`data-testid="database-editor"`）**：
   - 头部展示 `新建连接 / 编辑连接` 主色小标签 + 连接标题 + 关闭按钮；
   - 表单字段分组排版对齐 Mockup：`连接名称 + 类型` 2 列网格、`主机(host) + 端口(port) + 版本(version)` 3 列网格（`B02` 已修复 `host`/`port` 往返持久化，`version` 读写 `DatabaseResp.version` / `DatabaseReq.version`）、`数据库名 + Schema` 2 列网格、`JDBC URL` 等宽输入、`用户名 + 密码` 2 列网格；
   - 新增「管理员 (`admins`)」与「使用者 (`viewers`)」双 `TagInputBox`（候选列表复用 `/api/auth/user/getUserList` 查询，单测/E2E 未拦截该接口时优雅降级为空候选且允许手动回车输入用户名，绝不阻塞主表单渲染！）；
   - 底栏灰底分隔：左放 `测试连接`，右放 `重置`（回退当前草稿至初始态）+ `保存`。
3. **`DatabaseSqlDrawer`**：
   - 抽屉宽度升级为 `min(720px, 94vw)`，顶部提供「目标数据库连接」`<select>` 可在可编辑连接间切换；
   - SQL 编辑器上方或下方提供 Mockup 快捷变量芯片栏（`{{ds}}`、`{{metric}}`、`{{dimension}}`、`{{where}}`、`{{date}}` 点击追加/插入到 SQL）与实时 `行数 · 字符数` 统计，支持 `Ctrl/⌘ + Enter` 触发执行。

### 不做
- 不改动密码加密算法与 `password.ts` 的脱敏边界。

### 文件白名单
- `webapp/apps/console/src/features/database/api.ts`（如需补充轻量 `getDatabaseCandidateUsers` 查询）
- `webapp/apps/console/src/features/database/database-list-page.tsx`
- `webapp/apps/console/src/features/database/database-editor-panel.tsx`
- `webapp/apps/console/src/features/database/database-sql-drawer.tsx`
- `webapp/apps/console/src/features/database/database-editor-panel.test.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-db-*` / `.s2-database-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/database-list.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align Database connections workbench, admins/viewers pickers, and SQL drawer with Mockup`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 git log（`feat(console): align Database connections workbench, admins/viewers pickers, and SQL drawer with Mockup`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40 文件全绿 / `build` / `size`（数源列表 `2.8 kB / 20 kB`、数源编辑台 `4.18 kB / 15 kB`、SQL 抽屉 `1.49 kB / 3 kB`、首屏 `123.23 kB / 145 kB`） / Playwright `e2e/database-list.spec.ts` 5/5 PASS。
