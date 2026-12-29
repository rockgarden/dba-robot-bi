# 切片任务包：VA-F05 账户四弹窗（用户管理双栏工作台 / 我的数据 / 访问令牌 / 修改密码）视觉对齐

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 3 — 账户四弹窗与连接配置三域（第 1 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §5 Task `F05`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线（极重要！）

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L1727–1949（用户管理 `1080px` 左表右 `360px` 编辑台、我的数据 `960px` 域分组卡、访问令牌 `880px` 虚线新增与一次性复制高亮卡、修改密码 `440px` 规则说明卡） |
| 2. 原型假行为排除 | 用户管理弹窗 **严禁** 渲染 Mockup 的“单页展示（原型演示不分页）”字样，保留真实前端列表/分页体验 |
| 3. **⚠️ 关键 E2E 陷阱 1（空闲态无 `shell-usermgmt-form`）** | `e2e/p5-shell-account.spec.ts:242` 在提交新增用户后明确断言：`await expect(page.getByTestId('shell-usermgmt-form')).toHaveCount(0);`！因此右侧 `360px` 常驻工作台在 **`mode === 'idle'`（初始打开或保存成功后重置为空闲）时，必须渲染引导空态卡（不挂 `data-testid="shell-usermgmt-form"`）**；仅当点击 `shell-usermgmt-create` 或某行 `shell-usermgmt-edit-{id}` 进入新建/编辑态时，右栏才渲染 `<form data-testid="shell-usermgmt-form">`！ |
| 4. **⚠️ 关键 E2E 陷阱 2（`shell-usermgmt-isadmin` 下拉）** | `e2e/p5-shell-account.spec.ts:264` 执行 `await page.getByTestId('shell-usermgmt-isadmin').selectOption('1')`！因此编辑态的管理员角色控件**必须保持原生 `<select data-testid="shell-usermgmt-isadmin">`（含 `'0'`/`'1'` 选项）**，外层包裹 Mockup 说明卡片即可，严禁把该元素替换成非 `<select>` 标签！ |

### 受保护选择器核对清单（`e2e/p5-shell-account.spec.ts`）
- 用户管理：`shell-usermgmt-table`、`shell-usermgmt-search`、`shell-usermgmt-create`、`shell-usermgmt-row-{id}`、`shell-usermgmt-edit-{id}`、`shell-usermgmt-delete-{id}`（含当前用户 `disabled` 与 `title="当前登录用户不可删除"`）、`shell-usermgmt-delete-confirm-{id}`、`shell-usermgmt-form`、`shell-usermgmt-name`、`shell-usermgmt-password`、`shell-usermgmt-displayname`、`shell-usermgmt-email`、`shell-usermgmt-isadmin`、`shell-usermgmt-confirm`
- 我的数据：`shell-mydata-modal`、`shell-mydata-summary`、`shell-mydata-auth-filter`、`shell-mydata-group-{domainName}`、`shell-mydata-edit-{id}`
- 访问令牌：`shell-tokens-table`、`shell-tokens-create`、`shell-tokens-name`、`shell-tokens-expire`、`shell-tokens-confirm`、`shell-tokens-delete-{id}`、`shell-tokens-delete-confirm-{id}`
- 修改密码：`shell-password-old`、`shell-password-new`、`shell-password-confirm`、`shell-password-error`、`shell-password-submit`

---

## 1. 范围与严格文件白名单

### 做
1. `UserManagementModal`：升级为 `width: min(1080px, 94vw)` 双栏工作台——顶栏带「用户管理」主色标签 + `共 N 个用户` 胶囊 + 搜索框 + `＋ 新增用户`；主体 `grid-template-columns: minmax(0, 1fr) 360px`（`<960px` 单列），左栏高密度表格（角色列渲染主色/灰色胶囊，激活编辑行 `.s2-row-active`），右栏浅灰底工作台（`idle` 态展示选择引导空卡；`create`/`edit` 态展示带分组标题与底栏操作区的 `shell-usermgmt-form`）。
2. `MyDataModal`：升级为 `width: min(960px, 94vw)`，对齐头部统计胶囊、`Segmented` 权限过滤（同步保留/兼容 `shell-mydata-auth-filter`：若原测试用 `.selectOption` 或按钮点击，先读 `my-data-modal.tsx` 保持原有元素类型不变！）与按主题域分组的圆角卡片表格。
3. `AccessTokensModal`：升级为 `width: min(880px, 94vw)`，补齐列表下方全宽虚线新增区/表单卡，以及新生成 Token 时的主色浅底高亮一次性复制提醒卡。
4. `ChangePasswordModal`：升级为 `width: min(440px, 94vw)`，补齐头部副标题、密码复杂度灰色提示条与底栏灰底按钮区。

### 不做
- 不改动 `features/shell/api.ts` 与 `crypto.ts` 的加密和请求体字段。

### 文件白名单
- `webapp/apps/console/src/features/shell/user-management-modal.tsx`
- `webapp/apps/console/src/features/shell/my-data-modal.tsx`
- `webapp/apps/console/src/features/shell/access-tokens-modal.tsx`
- `webapp/apps/console/src/features/shell/change-password-modal.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-shell-account.ts`
- `webapp/apps/console/src/styles/global.css`（仅账户弹窗相关样式段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-shell-account.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align UserManagement 2-column workbench and account modals with Mockup`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 git log（`feat(console): align UserManagement 2-column workbench and account modals with Mockup`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40 文件全绿 / `build` / `size`（应用壳 chunk `7.34 kB / 10 kB`，首屏 `123.04 kB / 145 kB`） / Playwright `e2e/p5-shell-account.spec.ts` 11/11 PASS。
