# 切片任务包：VA-F24 Copilot 渐变悬浮球、方案 B 宽屏模态框、两栏合一侧边栏与居中悬浮输入坞

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 8 — Chat / Copilot 方案 B 宽屏工作台与内嵌调试对齐（第 1 刀）
- **前置依赖**：`va-f01`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §10 Task `F24`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与四大 E2E 兼容红线（生死线！）

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L142–157（`54×54` 渐变悬浮球 `.s2-copilot-fab`）、L2858–2959（方案 B 居中宽屏模态工作台、左 `276px` 统一「助理切换 + 历史搜索列表」可折叠侧栏、单行顶栏、底部居中 `860px` 悬浮圆角输入坞） |
| 2. **⚠️ 生死红线 1（`(40, 40)` 遮罩点击关闭）** | `e2e/p6-4-copilot.spec.ts:89` 执行 `await page.locator('.cu-copilot-mask').click({ position: { x: 40, y: 40 } });` 测试点遮罩收窗！在 Playwright 默认 `1280×720` 桌面视口下，如果模态框边距 `< 45px`，坐标 `(40, 40)` 就会点进模态框内部导致遮罩点击失效！因此 **桌面端 Copilot 对话框尺寸必须严格设为 `width: min(1320px, calc(100vw - 104px)); height: min(840px, calc(100vh - 104px));`**（四周至少留出 `52px` 遮罩露白区，仅 `@media (max-width: 640px)` 窄屏才铺满全屏）！ |
| 3. **⚠️ 生死红线 2（`.cu-chat-header-title` 纯文本匹配）** | `e2e/p6-chat.spec.ts:242` 执行 `expect(page.locator('.cu-chat-header-title')).toHaveText('占位助理甲')`！因此 **`.cu-chat-header-title` 元素内部只能放纯助理名称文本**；数据集数量胶囊（如 `N 个数据集`）或图标必须放在 `.cu-chat-header-title` 的**兄弟元素**中，绝不能嵌进 `.cu-chat-header-title` 内部！ |
| 4. **⚠️ 生死红线 3（单助理模式隐藏 `chat-agent-list`）** | `e2e/p6-chat.spec.ts:456` 在助理详情「对话测试」弹窗中断言：`expect(page.getByTestId('agent-chat-test-modal').getByTestId('chat-agent-list')).toHaveCount(0)`！因此合并左栏后，当处于单助理锁定模式或 `agents.length <= 1` 时，**严禁渲染 `data-testid="chat-agent-list"` 分区**（仅展示新建对话与历史会话区）！ |
| 5. **⚠️ 生死红线 4（`MOBILE` UA 分支零破坏）** | `e2e/p6-chat.spec.ts:479` 与 `e2e/p6-4-copilot.spec.ts:144` 在 iPhone UA 下断言 `chat-history-toggle` 与 `chat-agent-list` 数量为 `0`，且通过 `chat-agents-toggle` 打开 `chat-mobile-agents` / `chat-mobile-agent-item`！因此 **`isMobile` / `MOBILE` 移动端分支必须保持原有 DOM 结构与选择器 100% 不变**，统一 `276px` 左栏仅作用于桌面端分支！ |

### 受保护选择器清单（`p6-chat` / `p6-4-copilot` / `p6-chat-render`）
- Copilot：`copilot-fab`、`.cu-copilot-mask`、`copilot-popover`、`copilot-open-page`、`copilot-close`
- Chat：`chat-root`、`chat-agent-list`、`chat-history-toggle`、`.cu-chat-header-title`、`chat-conversation-item`、`chat-conversation-delete`、`chat-conversation-delete-confirm`、`chat-rename-modal`、`chat-rename-save`、`chat-agent-examples`、`chat-input`、`chat-suggest`、`chat-send`、`chat-agents-toggle`、`chat-mobile-agents`、`chat-mobile-agent-item`

---

## 1. 范围与严格文件白名单

### 做
1. **渐变悬浮球 `.cu-copilot-fab`（`data-testid="copilot-fab"`）**：
   - `54×54px` 圆形，`background: linear-gradient(135deg, var(--s2-color-primary), var(--s2-copilot-grad-end))`，白字 + `2px` 容器色描边与柔和阴影，hover `translateY(-2px)`，内嵌机器人/对话 SVG 图标。
2. **方案 B 居中宽屏模态框 `.cu-copilot-mask` + `.cu-copilot-popover`（`data-testid="copilot-popover"`）**：
   - 半透明遮罩居中承载宽屏工作台（`width: min(1320px, calc(100vw - 104px)); height: min(840px, calc(100vh - 104px))`，圆角 `16px`，`box-shadow: var(--s2-shadow-lg)`），支持 `Escape` 与点遮罩关闭。
3. **桌面端统一可折叠 `276px` 左侧栏（合并助理列 + 历史会话列）**：
   - 顶区：紧凑标题 + 全宽主按钮 `＋ 新建对话`；
   - 中区（仅当非锁定单助理且 `agents.length > 1` 时渲染，挂载 `data-testid="chat-agent-list"`）：紧凑智能助理点选卡片列表（当前助理主色浅底高亮，支持折叠展开）；
   - 下区（「历史对话」）：新增**本地会话标题搜索过滤框** + 滚动历史列表（保留 `chat-conversation-item`、右键重命名菜单与两步删除 `chat-conversation-delete` / `chat-conversation-delete-confirm`）。
4. **单行工作台顶栏 + 居中 `860px` 悬浮输入坞**：
   - 顶栏：左放侧栏折叠切换按钮（保留 `data-testid="chat-history-toggle"`）+ 助理圆形图标 + `<span className="cu-chat-header-title">{currentAgentName}</span>` +（有数据集信息时作为兄弟标签展示）数据集胶囊；右放 `精简模式` 开关 +（当宿主传入 `onConfigureAgent` 回调时）`⚙ 配置此助理` 按钮 +（Copilot 模态内透传顶栏插槽）`copilot-open-page`「在新页面打开」+ `ESC` 键帽微标 + `copilot-close` 关闭按钮；
   - 在 `app-shell.tsx` 给 `<Copilot>` 传入 `onConfigureAgent={(agentId) => { closeCopilot(); navigate('/agent/' + agentId); }}`；
   - 底部输入区（`footer.tsx`）：居中 `max-width: 860px`、`border-radius: 16px` 白底描边轻投影悬浮输入卡（聚焦时主色外环，右下角带 `Enter 发送` 提示与圆角主色发送按钮 `chat-send`，保留 `/` 助理快切与输入联想浮层 `chat-suggest`）。

### 不做
- `chat.css` 严禁硬编码 `#hex` 或 `!important`（全部使用 `var(--s2-*)` 变量，通过 Stylelint 门禁）。
- 全链路调试内嵌并排模式留待下一刀 `va-f25`。

### 文件白名单
- `webapp/packages/chat-ui/src/copilot.tsx`
- `webapp/packages/chat-ui/src/chat.tsx`
- `webapp/packages/chat-ui/src/components/conversation.tsx`
- `webapp/packages/chat-ui/src/components/footer.tsx`
- `webapp/packages/chat-ui/src/chat.css`
- `webapp/apps/console/src/features/shell/app-shell.tsx`

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/p6-chat.spec.ts e2e/p6-4-copilot.spec.ts e2e/p6-chat-render.spec.ts
```

- **建议 Commit Message**：
  `feat(chat-ui): upgrade Copilot and Chat to Mockup wide workspace, unified sidebar, and floating input dock`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 `feat(chat-ui): upgrade Copilot and Chat to Mockup wide workspace, unified sidebar, and floating input dock`
- 门禁执行摘要：`typecheck`、`lint`（0 errors）、`test`（40 test files passed）、`build`、`size`（`chat-ui` 47.92 kB / 48 kB、`chat-copilot` 1.74 kB / 8 kB）、`p6-chat` + `p6-4-copilot` + `p6-chat-render`（31/31 passed）、CSS `--s2-*` 静态检查（0 undefined / 0 hex）全部通过。
