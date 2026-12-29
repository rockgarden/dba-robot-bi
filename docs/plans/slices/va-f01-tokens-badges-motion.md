# 切片任务包：VA-F01 设计系统 Token 补完、五色语义徽标与微动效底座

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 2 — 设计系统 Token 与通用视觉原语（第 1 刀）
- **前置依赖**：无
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §4 Task `F01`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与本切片红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L9–85（`:root` 与 `[data-theme="dark"]` 变量表、`.s2-selected`、`.s2-btn-primary` / `.s2-btn-default`）、L158–198（徽标与浮层入场动画） |
| 2. Stylelint 铁律 | **`src/styles/tokens.css` 是全仓唯一允许写十六进制颜色（`#xxx`）的文件**！`src/styles/global.css` 内所有颜色、边框、阴影一律引用 `var(--s2-*)`，**严禁出现 `#xxx` 与 `!important`** |
| 3. 无障碍与减动效 | 所有新增 `@keyframes` 动画必须在 `@media (prefers-reduced-motion: reduce)` 下重置为 `animation: none` / `transition: none` |
| 4. 首屏预算红线 | `global.css` 与 `tokens.css` 计入首屏资源，新增 CSS 保持精简（净增 ≤ 120 行），跑通 `pnpm run size`（首屏 JS ≤ `145 KB gzip`） |

---

## 1. 范围与严格文件白名单

### 做
1. 在 `tokens.css` 的 Light（`:root`）与 Dark（`:root[data-theme='dark']`）双主题下成对补齐缺失设计变量（主按钮前景色、品牌 `R` 角标色、开关关闭底色、关系边颜色、字号阶梯、大圆角档位、紫色强调态软底与边框）。
2. 在 `global.css` 补齐 Mockup 通用语义类：五色胶囊徽标、全局激活选中环 `.s2-selected`、次级白底描边按钮 `.s2-btn-default`、表格悬停与激活行 `.s2-row-hover` / `.s2-row-active`、弹窗/抽屉/Toast 入场动画。

### 不做
- 不修改任何 `.tsx` 组件文件（组件改造在 `va-f02` 起逐刀推进）。
- 不删除 `tokens.css` / `global.css` 中任何既有变量名或类名（防止既有页面样式回退）。

### 文件白名单
- `webapp/apps/console/src/styles/tokens.css`
- `webapp/apps/console/src/styles/global.css`

---

## 2. 具体改造步骤

1. **只读核对**：先阅读 `webapp/apps/console/src/styles/tokens.css` 全文及 `docs/ui/supersonic_redesign_mockup.html` L9–85、L158–198。
2. **更新 `tokens.css`**（Light / Dark 必须成对定义，缺一不可）：
   - 主色前景色：`--s2-color-primary-fg: #ffffff;`（Dark 下设为 `#151412`，确保在 `#2dd4bf` 青绿底上对比度 > 10:1）
   - 品牌 `R` 角标色：`--s2-color-brand-mark-bg: #e11d48;`、`--s2-color-brand-mark-fg: #ffffff;`
   - 胶囊开关关闭底色：`--s2-toggle-off: #cfcac1;`（Dark 下 `#413d38`）
   - 流水线连线色：`--s2-line: #a8e6da;`（Dark 下 `rgb(45 212 191 / 40%)`）
   - 紫色自定义强调态：`--s2-color-accent: #7c3aed;`、`--s2-color-accent-soft: #f5f3ff;`、`--s2-color-accent-border: #ddd6fe;`（Dark 下 `#a78bfa` / `rgb(167 139 250 / 15%)` / `rgb(167 139 250 / 32%)`）
   - Copilot 悬浮球渐变终点色：`--s2-copilot-grad-end: #e11d48;`
   - 字号阶梯：`--s2-fs-caption: 12px;`、`--s2-fs-body-s: 13px;`、`--s2-fs-body: 14px;`、`--s2-fs-title-s: 15px;`、`--s2-fs-title: 16px;`
   - 圆角阶梯（若尚未定义则补齐）：`--s2-radius-xl: 12px;`、`--s2-radius-2xl: 16px;`、`--s2-radius-pill: 999px;`
3. **更新 `global.css`**（仅引用 `var(--s2-*)`）：
   - **语义胶囊徽标**（兼容既有 `.s2-badge*` 命名）：补齐 `.s2-badge-primary`、`.s2-badge-success`、`.s2-badge-warn`、`.s2-badge-error`、`.s2-badge-accent`、`.s2-badge-muted`（圆角 `var(--s2-radius-pill)`、`padding: 2px 8px`、`font-size: var(--s2-fs-caption)`、`font-weight: 500`、1px 对应语义边框）。
   - **全局选中态 `.s2-selected`**：`background: var(--s2-color-primary-soft); border-color: var(--s2-color-primary); box-shadow: 0 0 0 2px var(--s2-color-primary-soft);`
   - **表格行悬停与选中**：`.s2-row-hover:hover { background: var(--s2-color-bg-subtle); }`、`.s2-row-active { background: var(--s2-color-primary-soft); }`
   - **次级描边按钮 `.s2-btn-default`**：容器白底 + `1px solid var(--s2-color-border)`，`:hover:not(:disabled)` 时 `color: var(--s2-color-primary); border-color: var(--s2-color-primary);`
   - **浮层微动效**：定义 `@keyframes s2-pop`（`opacity: 0; transform: scale(0.97)` → `1; scale(1)`，`140ms ease-out`）、`@keyframes s2-slide-in-right`（`transform: translateX(18px); opacity: 0` → `0; 1`，`180ms ease-out`）、`@keyframes s2-drop-in`（`transform: translateY(-6px); opacity: 0` → `0; 1`，`140ms ease-out`），绑定至 `.s2-modal`、`.s2-toast`，并在 `@media (prefers-reduced-motion: reduce)` 中禁用。

---

## 3. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size
```

- **建议 Commit Message**：
  `feat(console): complete Mockup design tokens, semantic badges, selection ring, and motion keyframes`

---

## 4. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 `feat(console): complete Mockup design tokens, semantic badges, selection ring, and motion keyframes`
- 门禁执行摘要：`lint` (0 error) + `test` (39/39 文件 451 用例) + `build` + `size`（首屏 `123.04 KB / 145 KB`）全绿
