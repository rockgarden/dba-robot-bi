# 切片任务包：VA-F25 内嵌全链路流水线调试视图（「与对话并排」对照栏 + 窄屏树/详情切换）

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 8 — Chat / Copilot 方案 B 宽屏工作台与内嵌调试对齐（第 2 刀 · Phase 8 收官）
- **前置依赖**：`va-f24`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §10 Task `F25`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L2960–3095（窗口内嵌无遮罩调试工作台、顶栏 `← 返回对话` + 总耗时/LLM 次数胶囊 + **`⊞ 与对话并排` 开关** + 刷新/导出、瀑布占比条 + 节点类型分段筛选、窄屏 `<1024px` `执行树 | 节点详情` 切换） |
| 2. **⚠️ 默认态防重复匹配红线** | 「与对话并排」对照模式默认设为 **`false`**（点击顶栏 `data-testid="chat-debug-side-by-side"` `与对话并排` 按钮后展开左侧 `34%` 问答摘要对照栏）！这样既有 `e2e/p6-chat-debug.spec.ts` 打开调试面板时不会因对照栏重复渲染问题文本而触发 Playwright strict mode 冲突！ |
| 3. 受保护选择器清单（`e2e/p6-chat-debug.spec.ts`） | `getByRole('button', { name: '全链路调试' })`、`getByRole('button', { name: '← 返回对话' })`、`chat-debug`、`chat-debug-panel`、`chat-debug-status`、`chat-debug-phase-bar`、`chat-debug-search`、`cu-dbg-artifact-kv`、`cu-dbg-artifact-llm-io`、`cu-dbg-artifact-sql`、`cu-dbg-artifact-sql-diff`、`cu-dbg-artifact-text` |

---

## 1. 范围与严格文件白名单

### 做
1. **窗口内嵌式无遮罩布局**：
   - 确保 `.cu-chat-root` 为 `position: relative`，`DebugPanel`（`data-testid="chat-debug-panel"`）以 `position: absolute; inset: 0; z-index: 20` 内嵌铺满当前 Copilot 宽屏模态或 `/chat` 主容器，零全屏暗色遮罩。
2. **调试顶栏信息与操作对齐 Mockup**：
   - 左侧：`← 返回对话` 按钮 + 标题 + `chat-debug-status` 状态语义胶囊 + 总耗时等宽胶囊（`{totalCostMs} ms`）+ `LLM 调用 {llmCount} 次` 统计胶囊；
   - 右侧：**`⊞ 与对话并排` 切换按钮（`data-testid="chat-debug-side-by-side"`，`aria-pressed`）** + 刷新按钮 + 导出 JSON 按钮。
3. **「与对话并排」参考栏 & 增强过滤条**：
   - 当 `sideBySide === true` 时，主区拆为左 `34%`（`min-width: 280px; max-width: 400px`）只读「当前问答对照栏」（展示用户问题气泡、解析出的指标/维度/SQL 摘要及最终文本结论摘要）+ 右 `66%` 流水线调试区；
   - 调试过滤栏（在 `chat-debug-phase-bar` 瀑布比例条下方）：新增节点类型快速分段按钮（`全部` / `仅 LLM` / `异常或降级`）+ `chat-debug-search` 搜索框 + `折叠/展开全部` 按钮 + `隐藏跳过节点` 胶囊开关。
4. **窄屏（`<1024px`）主从视图切换**：
   - 在 `<1024px` 宽度下顶部呈现 `执行树 | 节点详情` 分段切换条，点击执行树任意节点自动切至「节点详情」面板并提供 `← 返回节点树` 按钮；桌面端（`≥1024px`）保持左执行树 + 右节点详情双栏同屏展示。

### 不做
- 不改动 `trace-node-meta.ts` 的节点映射和 `DebugArtifactView` 六种载荷渲染契约。

### 文件白名单
- `webapp/packages/chat-ui/src/components/debug-panel.tsx`
- `webapp/packages/chat-ui/src/chat.tsx`
- `webapp/packages/chat-ui/src/chat.css`

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/p6-chat-debug.spec.ts e2e/p6-chat.spec.ts e2e/p6-4-copilot.spec.ts
```

- **建议 Commit Message**：
  `feat(chat-ui): add embedded side-by-side chat reference and responsive tree/inspector switcher to DebugPanel`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 `feat(chat-ui): add embedded side-by-side chat reference and responsive tree/inspector switcher to DebugPanel`
- 门禁执行摘要：`typecheck`、`lint`（0 errors）、`test`（40 test files passed）、`build`、`size`（`chat-debug` 6.1 kB / 30 kB、`chat-ui` 47.93 kB / 48 kB）、`p6-chat-debug` + `p6-chat` + `p6-4-copilot`（27/27 passed）、CSS `--s2-*` 静态检查（0 undefined / 0 hex）全部通过。
