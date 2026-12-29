# 切片任务包：VA-F03 通用 UI 原语 II — `FloatingSaveBar`、`HelpPopover` 与 `TagInputBox`

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 2 — 设计系统 Token 与通用视觉原语（第 3 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §4 Task `F03`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与本切片红线

| 项目 | 说明 |
| --- | --- |
| 1. `AGENTS.md` 目录铁律 | `src/shared/ui/` 严禁出现业务名词；这 3 个原语将在 `/system`（`FloatingSaveBar`）、`/agent/:id`（`HelpPopover`）、`/database` + `/system` + `/model`（`TagInputBox`）等 2+ 业务域复用 |
| 2. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L114–117（`.s2-help-trigger` 14×14 圆角问号悬浮框）、L1584–1591 & L2056（人员多选胶囊输入框）、L2792–2821（底部居中浮动未保存条 `#sysSaveBar`） |
| 3. 层级（z-index）约定 | `FloatingSaveBar` `z-index: 1050`（高于页面内容、低于 Copilot 浮窗 `1100` / Modal `1200` / Toast `1300`，避免遮挡离开确认弹窗！） |

---

## 1. 范围与严格文件白名单

### 做
1. 新建视口底部浮动未保存条 `src/shared/ui/floating-save-bar.tsx`。
2. 新建无障碍悬浮/聚焦说明气泡 `src/shared/ui/help-popover.tsx`。
3. 新建多选标签/候选搜索胶囊输入框 `src/shared/ui/tag-input-box.tsx`。
4. 扩充 `primitives.module.css` 样式并在 `primitives.test.tsx` 补齐三组件交互单测。

### 不做
- 本切片不修改业务域文件。

### 文件白名单
- `[新增]` `webapp/apps/console/src/shared/ui/floating-save-bar.tsx`
- `[新增]` `webapp/apps/console/src/shared/ui/help-popover.tsx`
- `[新增]` `webapp/apps/console/src/shared/ui/tag-input-box.tsx`
- `webapp/apps/console/src/shared/ui/primitives.module.css`
- `webapp/apps/console/src/shared/ui/primitives.test.tsx`

---

## 2. 具体实现规格

1. **`FloatingSaveBar` (`floating-save-bar.tsx`)**：
   - Props：`{ visible: boolean; title: ReactNode; summary?: ReactNode; actions: ReactNode; testId?: string }`
   - `visible === false` 时返回 `null`；`visible === true` 时渲染 `role="region"` 底部居中悬浮卡（`position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); width: min(760px, calc(100vw - 32px)); z-index: 1050`），左侧带主色状态圆点 + 粗体 `title` + 单行截断 `summary`，右侧渲染 `actions` 插槽。
2. **`HelpPopover` (`help-popover.tsx`)**：
   - Props：`{ content: ReactNode; ariaLabel: string; testId?: string }`
   - 渲染 `15×15px` 圆角问号按钮 `<button type="button" aria-label={ariaLabel} aria-expanded={open}>?</button>`，支持鼠标 `onMouseEnter`/`onMouseLeave`、键盘 `onFocus`/`onBlur` 及点击切换，按下 `Escape` 关闭；展开时渲染 `role="tooltip"` 气泡卡片（`max-width: 260px`、`z-index: 1150`、白底描边投影）。
3. **`TagInputBox` (`tag-input-box.tsx`)**：
   - Props：`{ values: string[]; onChange: (next: string[]) => void; options?: ReadonlyArray<{ value: string; label?: string }>; placeholder?: string; ariaLabel?: string; disabled?: boolean; allowCustom?: boolean; removeLabelPrefix?: string; triggerTestId?: string; panelTestId?: string }`
   - 已选值渲染为主色浅底胶囊（未禁用时带 `×` 移除按钮）；右侧内嵌文本过滤框，聚焦或点击时打开下拉候选面板（过滤掉已选或显示勾选标记，点击候选加入 `values`；`allowCustom=true` 时回车可直接把非空输入加入；空输入按 `Backspace` 删除最后一个标签；点击组件外部收起下拉）。
   - 注意支持可选的 `triggerTestId` 与 `panelTestId` 属性，便于后续与既有 E2E 选择器平滑对接。
4. **单元测试 (`primitives.test.tsx`)**：
   - 测试 `FloatingSaveBar` 显隐与操作按钮触发；
   - 测试 `HelpPopover` 聚焦展开与 `Escape` 收起；
   - 测试 `TagInputBox` 搜索过滤点选添加、`×` 移除、`Backspace` 移除、`disabled` 锁定。

---

## 3. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test
```

- **建议 Commit Message**：
  `feat(console): add FloatingSaveBar, HelpPopover, and TagInputBox shared UI primitives`

---

## 4. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 `feat(console): add FloatingSaveBar, HelpPopover, and TagInputBox shared UI primitives`
- 门禁执行摘要：`typecheck` + `lint` (0 error) + `test` (40/40 文件 457 用例) 全绿
