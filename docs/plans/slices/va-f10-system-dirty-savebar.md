# 切片任务包：VA-F10 系统设置 `/system` 参数行默认值/单项恢复/脏高亮与底部 `FloatingSaveBar`

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 4 — 系统设置页视觉与体验升级（第 2 刀 · Phase 4 收官）
- **前置依赖**：`va-f03`、`va-f09`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §6 Task `F10`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L122（`.sys-dirty` 左主色内描边高亮）、L2046–2067（系统管理员卡片 + 参数行常驻说明、等宽 Key、默认值与单项恢复默认）、L2792–2807（底部 `#sysSaveBar` 浮动未保存提示条） |
| 2. **受保护选择器红线（`e2e/p5-system-login.spec.ts`）** | ① 系统管理员选择器必须保留 `data-testid="system-admins-trigger"`（点击展开候选）与 `data-testid="system-admins-panel"`（内部点用户名勾选）！② 所有参数控件必须保留 `data-testid="system-field-${param.name}"`（注意：若对 `bool` 型参数改用胶囊 `Switch`，检查单测与 E2E 是否只断言 `.toBeVisible()` 还是 `.click()`；`Switch` 的 `<button role="switch" data-testid="system-field-${param.name}">` 同时支持 `.toBeVisible()` 与 `.click()`，且 wire 值仍必须映射为字符串 `'true'` / `'false'`！） |
| 3. 部分保存基线红线 | 保留 commit `c371ea70f` 已加固的「先保存参数成功立即推进 `baselineValues`，再保存 `admins` 成功推进 `baselineAdmins`」防部分失败脏状态错位逻辑！ |

---

## 1. 范围与严格文件白名单

### 做
1. **系统管理员卡片视觉对齐**：
   - 卡片头部补齐用户组 SVG 图标框、标题与副标题，当 `adminsDirty` 为真时右上角展示 `.s2-badge-primary` `已修改` 胶囊；已选管理员以主色浅底胶囊展示，保留 `system-admins-trigger` 与 `system-admins-panel` 交互完全兼容。
2. **参数项行级视觉与单项恢复默认**：
   - 每项参数独立行框（底部分隔线），当 `values[param.name] !== baselineValues[param.name]` 时附加 `.s2-system-row-dirty`（`box-shadow: inset 3px 0 0 var(--s2-color-primary); background: var(--s2-color-primary-soft)`）；
   - 标题旁：当顶栏 `showKey` 开启时渲染等宽浅灰胶囊 `{param.name}`；
   - 说明区：常驻展示 `param.description` 灰色副文案（不再藏在原生 `title` 里看不见）；若后端返回了非空 `param.defaultValue`（且非 `password` / `apiKey` 敏感字段），展示 `默认值：{param.defaultValue}`，并在当前值不等于 `param.defaultValue` 时渲染 `恢复默认` 文本按钮（点击将该项值置回 `param.defaultValue` 并执行 `cascadedDefault` 级联）。
3. **接入底部 `FloatingSaveBar`**：
   - 当 `dirty === true`（参数有修改或管理员有修改）时在底部浮现 `FloatingSaveBar`（`testId="system-floating-savebar"`）：
     - 标题：`{dirtyCount} 项未保存的修改`；
     - 摘要：列出前 3 个被修改项的名称（如 `系统管理员、运行模式 等`）；
     - 右侧按钮：`仅看已修改` 快捷切换、`放弃修改`（一键将 `values` 与 `admins` 重置回 `baselineValues` / `baselineAdmins` 并清空校验错误）、`保存` 主按钮（复用同一 `handleSave`）。

### 不做
- 不修改 `/api/semantic/parameter` 的提交 payload 结构。

### 文件白名单
- `webapp/apps/console/src/features/system/system-page.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-login-system.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-system-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-system-login.spec.ts
```

- **建议 Commit Message**：
  `feat(console): add per-parameter default reset, dirty highlight, and FloatingSaveBar to SystemPage`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 git log（`feat(console): add per-parameter default reset, dirty highlight, and FloatingSaveBar to SystemPage`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40（460/460 PASS） / `build` / `size`（系统设置 `5.29 kB / 15 kB`，首屏 `123.3 kB / 145 kB`） / Playwright `e2e/p5-system-login.spec.ts` 9/9 PASS。
