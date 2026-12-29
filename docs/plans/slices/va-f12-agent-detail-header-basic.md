# 切片任务包：VA-F12 助理详情页顶栏、五页签计数胶囊与「基本信息」双栏三卡布局

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 5 — 助理管理与详情五页签视觉对齐（第 2 刀）
- **前置依赖**：`va-f02`、`va-f03`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §7 Task `F12`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线（极重要！）

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L342–515（吸顶助理上下文头栏、五页签计数胶囊、`1fr + 360px` 左三卡 + 右权限摘要与仿真预览卡） |
| 2. **⚠️ 关键 E2E 红线（`'基本信息'` Tab 精确匹配）** | `e2e/agent.spec.ts` 使用精确名称 `getByRole('tab', { name: '基本信息' })`，而其余 4 个页签使用正则 `/问答配置/`、`/工具配置/`、`/记忆管理/`、`/权限管理/`！因此 **`基本信息` Tab 内绝不能塞入额外计数文字**，计数小胶囊仅加在 `问答配置`（`已启用/总场景`）与 `工具配置`（`N`）上！ |
| 3. 受保护选择器清单 | `agent-basic-form`、`agent-basic-save`、`agent-perm-summary-card`、`agent-perm-summary-goto`、`agent-preview-card`、`agent-preview-chat-test`、`agent-leave-modal`；`getByRole('button', { name: '返回' })`、`getByRole('button', { name: '添加示例' })`、`getByRole('button', { name: '留在当前页' })`；`getByLabel('助理名称')`、`getByLabel('描述')`、`getByLabel('开启输入联想')`、`getByLabel('示例问题 1')` |

---

## 1. 范围与严格文件白名单

### 做
1. **助理详情白底顶栏**：
   - 左侧：`返回` 圆角按钮 + 助理名称 `h1` + 启停 `Switch` + 当前提示词语言套件胶囊（如 `简体中文` / `English`）；
   - 右侧：有未保存改动时展示 `.s2-badge-warn` `未保存修改` 提示胶囊 + `data-testid="agent-preview-chat-test"` 对话测试次级按钮 + 当前激活页签对应的保存按钮（基本信息态下保持 `data-testid="agent-basic-save"` 可见可用！）；
   - 下栏五页签：下划线式激活指示条，为 `问答配置` 附带 `{enabledCount}/{totalCount}` 胶囊、为 `工具配置` 附带 `{toolCount}` 胶囊（`基本信息` 保持纯文本 `'基本信息'`）。
2. **「基本信息」页签升级为 `grid-template-columns: minmax(0, 1fr) 360px`（`<1024px` 单列）**：
   - 左栏（包裹在 `data-testid="agent-basic-form"` 内）拆为三张圆角白卡（标题左带 `4px` 主色竖条）：
     1. **基础设置卡**：`助理名称`（右上实时显示 `{len}/30` 字数）、提示词语言套件选择（旁附 `HelpPopover` 说明气泡）、`描述`（右上实时显示 `{len}/200` 字数）；
     2. **交互与展示卡**：每个功能开关占独立横行（左标题 + 灰色副说明，右胶囊 `Switch` 或同步原 `aria-label="开启输入联想"` 控件，确保 `getByLabel('开启输入联想')` 点击/勾选行为零回归！先读 `agent-detail-page.tsx` 与 `e2e/agent.spec.ts` 核对交互方式）；
     3. **示例问题卡**：序号胶囊 + 输入框（`aria-label="示例问题 {i}"`）+ 移除钮 + 底部全宽虚线 `添加示例` 按钮。
   - 右栏 `sticky top: 68px`：
     1. **成员与可见范围摘要卡**（`data-testid="agent-perm-summary-card"`）：展示可见范围胶囊、管理员芯片预览与 `data-testid="agent-perm-summary-goto"` 跳转权限页签按钮；
     2. **用户端实时预览卡 `AgentPreviewCard`**（`data-testid="agent-preview-card"`）：仿真迷你聊天框——顶部 AI 渐变圆头像 + 实时草稿名称与描述 + 可见示例问题气泡列表 + 底部模拟输入栏（实时反映输入联想开关状态标签）。

### 不做
- 问答、工具、记忆、权限四个子页签内部在 `va-f13`–`va-f16` 逐刀改造。

### 文件白名单
- `webapp/apps/console/src/features/agent/agent-detail-page.tsx`
- `webapp/apps/console/src/features/agent/agent-preview-card.tsx`
- `webapp/apps/console/src/features/agent/agent-detail-page.test.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
- `webapp/apps/console/src/styles/global.css`（仅助理详情顶栏与基本信息样式段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts e2e/p6-chat.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align AgentDetailPage header, tab counters, and 2-column BasicInfo cards with Mockup`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 git log（`feat(console): align AgentDetailPage header, tab counters, and 2-column BasicInfo cards with Mockup`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40（461/461 PASS） / `build` / `size`（助理详情 `22.05 kB / 30 kB`，首屏 `123.52 kB / 145 kB`） / Playwright `e2e/agent.spec.ts` + `e2e/p6-chat.spec.ts` 34/34 PASS。
