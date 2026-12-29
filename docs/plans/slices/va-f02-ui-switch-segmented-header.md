# 切片任务包：VA-F02 通用 UI 原语 I — `Switch`、`Segmented` 与 `PageHeader`

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 2 — 设计系统 Token 与通用视觉原语（第 2 刀）
- **前置依赖**：`va-f01`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §4 Task `F02`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与本切片红线

| 项目 | 说明 |
| --- | --- |
| 1. `AGENTS.md` 目录铁律 | `src/shared/ui/` **严禁出现任何业务域词汇**（如 agent/metric/domain/llm 等），组件接口必须 100% 通用；且不挂入 `src/main.tsx`，仅由懒加载业务页按需 import，保证首屏 `entry` 零增长 |
| 2. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L92–102（`.toggle-track` `30×17` 与 `md` `40×22` 胶囊开关）、L288–313（统一圆角页头卡片 + 灰色凹槽分段切换器） |
| 3. 样式规范 | 使用局部 CSS Modules `primitives.module.css`，全部颜色引用 `var(--s2-*)`，**严禁 Tailwind 类名、硬编码 `#hex`、`!important`** |
| 4. 既有选择器兼容设计 | `Switch` 支持附加外部 `className` 与 `data-testid`（以便后续在 `AgentQaTab` 中附加 `.s2-toggle` 兼容既有测试）；`Segmented` 每个选项支持可选 `testId` 与 `count` 徽标 |

---

## 1. 范围与严格文件白名单

### 做
1. 新建胶囊开关 `src/shared/ui/switch.tsx`。
2. 新建凹槽分段切换器 `src/shared/ui/segmented.tsx`。
3. 新建统一圆角卡片页头 `src/shared/ui/page-header.tsx`。
4. 编写 `primitives.module.css` 与 `primitives.test.tsx` 单元测试。

### 不做
- 本切片只创建通用组件与单测，不修改各业务页面（业务页从 `va-f05` 起分批接入）。

### 文件白名单
- `[新增]` `webapp/apps/console/src/shared/ui/switch.tsx`
- `[新增]` `webapp/apps/console/src/shared/ui/segmented.tsx`
- `[新增]` `webapp/apps/console/src/shared/ui/page-header.tsx`
- `[新增]` `webapp/apps/console/src/shared/ui/primitives.module.css`
- `[新增]` `webapp/apps/console/src/shared/ui/primitives.test.tsx`

---

## 2. 具体实现规格

1. **`Switch` (`switch.tsx`)**：
   - Props：`{ checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; size?: 'sm' | 'md'; ariaLabel?: string; title?: string; className?: string; testId?: string; onClickStopPropagation?: boolean }`
   - DOM：`<button type="button" role="switch" aria-checked={checked} aria-label={ariaLabel} title={title} disabled={disabled} data-testid={testId} className={...} onClick={(e) => { if (onClickStopPropagation) e.stopPropagation(); if (!disabled) onChange(!checked); }}><span className={styles.switchThumb} /></button>`
   - 尺寸：`sm` 为 `30×17px`（圆滑块 `13×13px`），`md`（默认）为 `40×22px`（圆滑块 `18×18px`）；开启态背景 `var(--s2-color-primary)`，关闭态背景 `var(--s2-toggle-off)`，`disabled` 时 `opacity: 0.5; cursor: not-allowed`。
2. **`Segmented<T extends string>` (`segmented.tsx`)**：
   - Props：`{ value: T; onChange: (next: T) => void; options: ReadonlyArray<{ value: T; label: ReactNode; count?: number; testId?: string; disabled?: boolean; title?: string }>; ariaLabel?: string; size?: 'sm' | 'md'; className?: string; testId?: string }`
   - DOM：外层 `<div role="group" aria-label={ariaLabel} data-testid={testId} className={styles.segmented}>`，灰色凹槽（`background: var(--s2-color-bg-subtle); border: 1px solid var(--s2-color-border); padding: 2px; border-radius: 8px; display: inline-flex; gap: 2px`）；内层按钮带 `type="button"`、`aria-pressed={opt.value === value}`、`data-testid={opt.testId}`，激活态白底 `var(--s2-color-bg-container)` + `color: var(--s2-color-primary)` + 轻阴影；当 `typeof opt.count === 'number'` 时在文本右侧渲染紧凑计数小胶囊。
3. **`PageHeader` (`page-header.tsx`)**：
   - Props：`{ title: ReactNode; badge?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; testId?: string }`
   - DOM：圆角白底卡片（`background: var(--s2-color-bg-container); border: 1px solid var(--s2-color-border); border-radius: var(--s2-radius-xl); padding: 16px 20px; margin-bottom: 14px`），上栏左展示 `h1`（`font-size: var(--s2-fs-title); font-weight: 600; margin: 0`）+ `badge` + 下方灰色 `subtitle`（`font-size: var(--s2-fs-caption)`），上栏右展示 `actions`（Flex 自动换行对齐）；若传 `children` 则在分隔线下方渲染扩展筛选行。
4. **单元测试 (`primitives.test.tsx`)**：
   - 验证 `Switch` 点击触发 `onChange(!checked)`、`aria-checked` 准确、`disabled` 时点击不触发；
   - 验证 `Segmented` 选项渲染、`count` 显示、`aria-pressed` 切换、`testId` 透传；
   - 验证 `PageHeader` 的 `title`、`badge`、`subtitle`、`actions` 完整渲染。

---

## 3. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size
```

- **建议 Commit Message**：
  `feat(console): add Switch, Segmented, and PageHeader shared UI primitives`

---

## 4. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 `feat(console): add Switch, Segmented, and PageHeader shared UI primitives`
- 门禁执行摘要：`typecheck` + `lint` (0 error) + `test` (40/40 文件 454 用例) + `build` + `size`（首屏 `123.04 KB / 145 KB`，零增长）全绿
