# 切片任务包：VA-F21 术语管理、主题域权限与模型权限页签（含行级权限只读规划卡）对齐

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 6 — 语义建模工作台全家族视觉对齐（第 5 刀 · Phase 6 收官）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §8 Task `F21`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与真伪能力红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L2463–2610（术语快速添加白卡与批量删除条、主题域管理/访问双列权限卡）、L2727–2758（模型权限双列卡 + 行级部门自动过滤规划卡） |
| 2. **⚠️ 严禁伪造成功红线（`AGENTS.md`）** | Mockup 在模型权限页展示了「按部门自动行级过滤」概念卡片，但后端尚无部门属性自动注入接口（当前后端真实能力是由 `permission-group` 资源授权组手写行过滤表达式）。因此该卡片 **只能渲染为带有 `.s2-badge-warn` `规划中 · 需后端支持` 徽标的只读禁用说明卡**，内部示例控件必须 `disabled` 并引导用户使用上方的「资源授权组（列/行级过滤表达式）」，**严禁做成可切换假开关或弹出假“保存成功”**！ |
| 3. 受保护选择器清单 | 术语：`term-tab`、`term-search`、`term-quick-name`、`term-quick-alias`、`term-quick-desc`、`term-quick-add`、`term-batch-bar`、`term-batch-delete`、`term-check-${id}`、`term-row-${id}`、`term-edit-${id}`、`term-modal`、`term-modal-name`、`term-modal-alias`、`term-modal-save`、`term-delete-modal`、`term-delete-confirm`、`term-delete-cancel`；主题域权限：`domain-perm-card-admin`、`domain-perm-open`、`domain-perm-viewers`、`domain-perm-dirty`、`domain-perm-save`；模型权限：`permission-tab`、`permission-invite-card`、`permission-invite-admins`、`permission-invite-dirty`、`permission-invite-save`、`permission-group-create`、`permission-group-row-${id}`、`permission-group-edit-${id}`、`permission-group-delete-${id}`、`permission-group-modal` 及弹窗内全部选择器；并保留 `useUnsavedGuard` 未保存离开拦截！ |

---

## 1. 范围与严格文件白名单

### 做
1. **`TermTab` 视觉对齐**：
   - 顶栏整合为圆角白卡：上栏左展示标题 + 搜索框 `term-search`，上栏右或内嵌浅灰子区展示紧凑三联快速添加栏（`term-quick-name` / `term-quick-alias` / `term-quick-desc` + `term-quick-add` 主按钮）；勾选行时浮现主色浅底 `term-batch-bar`；别名列渲染为多枚浅灰圆角小标签。
2. **`DomainPermissionTab` 双列分卡对齐**：
   - 升级为 `grid-template-columns: repeat(2, minmax(0, 1fr))`（`<960px` 单列）：
     - 左卡（`data-testid="domain-perm-card-admin"`）：主色竖条标题「主题域管理权限」+ 说明 + 组织与管理员选择芯片区；
     - 右卡：绿色竖条标题「主题域访问权限」+ 右上公开开关（保留 `domain-perm-open` 兼容）+ 开启公开时的绿底全员可见提示横幅 / 关闭时的 `domain-perm-viewers` 选择区；
     - 底栏统一保存条（`domain-perm-dirty` + `domain-perm-save`）。
3. **`ModelPermissionTab` 双列卡 + 资源授权组美化 + 行级自动过滤只读规划卡**：
   - 上半部 `permission-invite-card` 按与主题域同款的双列管理/浏览卡片排布（保留 `getByRole('checkbox', { name: 'Jack' })` / `'Tom'` 与 `permission-invite-save` 及 `useUnsavedGuard`）；
   - 中部「资源授权组（列级敏感字段与行级 SQL 过滤）」包装为独立圆角白卡（标题 + `permission-group-create` 主按钮 + 授权组高密度表格）；
   - 底部附加「按组织/部门自动行级过滤」只读规划说明卡（`data-testid="model-row-perm-planning"`，右上 `.s2-badge-warn` `规划中 · 需后端支持`，所有演示字段 `disabled`，文案明确说明当前请通过上方资源授权组配置行级过滤条件）。

### 不做
- 不改动任何权限保存接口 payload。

### 文件白名单
- `webapp/apps/console/src/features/domain/term-tab.tsx`
- `webapp/apps/console/src/features/domain/permission-tab.tsx`
- `webapp/apps/console/src/features/model/permission-tab.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-domain.ts`
- `webapp/apps/console/src/shared/i18n/zh-CN-model.ts`
- `webapp/apps/console/src/styles/global.css`（仅术语与权限卡样式段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/domain.spec.ts e2e/dimension-permission.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align TermTab, DomainPermissionTab, and ModelPermissionTab two-column cards with Mockup`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工
- Commit：随本切片提交（见 `git log`）
- 门禁执行摘要：Phase 6 CSS Token 静态检测 0 缺失 / `typecheck` / `lint`（0 error）/ `vitest`（40 文件 465 用例全绿）/ `build` / `size-limit`（模型权限页签 `8.65 kB`、语义建模页 `7.87 kB`，均限 20 kB）/ Playwright 全量 Phase 6 5 spec（46/46 passed）
