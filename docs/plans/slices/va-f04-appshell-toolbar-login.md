# 切片任务包：VA-F04 全局顶栏 `AppShell` 与登录页 `LoginPage` 视觉精修

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 2 — 设计系统 Token 与通用视觉原语（第 4 刀 · 壳层收官）
- **前置依赖**：`va-f01`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §4 Task `F04`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L78–91 & L223–283（Global Top Toolbar 官方双 `<path>` SVG Logo、斜体 `SuperSonic` + 红底斜切 `R` 标、导航分组线、SVG 太阳/月亮按钮、5 项带图标账户菜单）、L1950–1973（`420px` 渐变底品牌登录卡） |
| 2. 原型假行为排除 | 登录页 **严禁** 出现 Mockup 中的“原型演示 · 任意账号密码均可登录”提示文字！必须保留真实用户名/密码校验与 AES-ECB 加密提交流程 |
| 3. **受保护 E2E 选择器（必须 100% 保留）** | 见下方核对清单（来自 `e2e/p5-shell-account.spec.ts` 与 `e2e/p5-system-login.spec.ts`） |

### 受保护选择器核对清单（一个字都不许删改）
- `AppShell`：
  - 类名：`.s2-shell-bar`、`.s2-shell-nav-item`、`.s2-shell-nav-active`
  - `data-testid`：`shell-nav-chat`、`shell-nav-model`、`shell-nav-metric`、`shell-nav-agent`、`shell-nav-plugin`、`shell-nav-database`、`shell-nav-llm`、`shell-nav-system`、`shell-theme-toggle`、`shell-account-trigger`、`shell-account-menu`、`shell-menu-userManagement`、`shell-menu-myData`、`shell-menu-accessToken`、`shell-menu-changePassword`、`shell-menu-logout`
- `LoginPage`：
  - `data-testid`：`login-title`、`login-name`、`login-password`、`login-submit`
  - 校验提示文案：`请输入用户名`、`请输入密码`（来自 `zh-CN-login-system.ts`，保持原键值不变）

---

## 1. 范围与严格文件白名单

### 做
1. 将 `AppShell` 左上角纯字母 `S` 方块替换为 Mockup L228–232 的官方双路径 `<svg viewBox="0 0 1351 1024">` + 斜体粗体 `SuperSonic` + 红底斜切 `R` 角标（引用 `var(--s2-color-brand-mark-bg)` / `var(--s2-color-brand-mark-fg)`）。
2. 在主导航的业务组（问答/建模/指标/助理/插件）与底层配置组（数源/大模型/系统设置）之间插入 `1px × 14px` 细分隔线。
3. 将主题切换钮升级为 `28×28` 圆角描边图标按钮（内嵌 Mockup L248–249 太阳/月亮 SVG）；为账户下拉菜单 5 个条目补齐 Mockup L257–276 的 `14×14` SVG 图标，并在「退出登录」上方增加 `1px` 分割线与红字红底悬停态。
4. 将 `LoginPage` 升级为柔和渐变全屏背景 + 居中 `420px` 圆角大投影卡片，顶部居中渲染同款官方品牌 SVG + `SuperSonic R` + 副标题（文案写入 `zh-CN-login-system.ts` 并同步 `zh-CN.ts` 类型导入）。

### 不做
- 不改动路由表、`migrated-routes.ts`、鉴权逻辑或 Copilot 挂载逻辑。

### 文件白名单
- `webapp/apps/console/src/features/shell/app-shell.tsx`
- `webapp/apps/console/src/features/login/login-page.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-shell-account.ts`
- `webapp/apps/console/src/shared/i18n/zh-CN-login-system.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-shell-*` 与 `.s2-login-*` 样式段）

---

## 2. 具体改造步骤

1. 只读阅读 `docs/ui/supersonic_redesign_mockup.html` L223–283 与 L1950–1973 提取品牌 SVG `<path>` 坐标与 5 个菜单小图标 `<svg>`。
2. 编辑 `app-shell.tsx` 与 `global.css` `.s2-shell-*` 段：
   - 顶栏高度 `50px`、`position: sticky; top: 0`、白底 `var(--s2-color-bg-container)` + `1px` 底边框；
   - 品牌区渲染 `22px` 高官方双路径 SVG（`fill="currentColor"`，颜色 `var(--s2-color-primary)`）+ 斜体 `SuperSonic` + 斜切 `R` 角标（`transform: skewX(-10deg)`）；
   - 导航激活态 `.s2-shell-nav-active` 采用 `var(--s2-color-primary-soft)` 底 + `var(--s2-color-primary)` 字重 `600`；在 `database` 导航项前渲染 `<span className="s2-shell-nav-sep" aria-hidden="true" />`；
   - 账户下拉菜单加上 `.s2-shell-menu` 圆角大投影与 `s2-drop-in` 微动效，每项左带 `14×14` 线性 SVG 图标，`shell-menu-logout` 带顶部分割线与 `:hover` 危险红底（`var(--s2-color-error-soft)` + `var(--s2-color-error)`）。
3. 编辑 `login-page.tsx`、`zh-CN-login-system.ts` 与 `global.css` `.s2-login-*` 段：
   - 页面背景：`linear-gradient(160deg, var(--s2-color-bg-page) 0%, var(--s2-color-bg-subtle) 100%)`；
   - 卡片：`width: min(420px, calc(100vw - 32px))`、`border-radius: var(--s2-radius-2xl)`、`padding: 36px 32px`、`box-shadow: var(--s2-shadow-lg)`；
   - 头部展示品牌 SVG + `data-testid="login-title"` 标题 + 副标题 `t('login.subtitle')`（“Chat BI 与 Headless BI 一体化数据分析平台”）；保留全部输入框与提交按钮选择器不变。

---

## 3. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-shell-account.spec.ts e2e/p5-system-login.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align AppShell top toolbar SVG branding/menu and LoginPage card with Mockup`

---

## 4. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 `feat(console): align AppShell top toolbar SVG branding/menu and LoginPage card with Mockup`
- 门禁执行摘要：
  - `typecheck` + `lint` (0 error) + `test` (40/40 文件 457 用例) + `build` + `size`（首屏 `123.04 KB / 145 KB`、应用壳 `8.09 KB / 10 KB`、登录页 `1.68 KB / 10 KB`）全绿
  - Playwright E2E：`p5-shell-account.spec.ts` + `p5-system-login.spec.ts` **20/20 PASS**
