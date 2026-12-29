# 切片任务包：VA-F14 问答配置页签 II — 全宽编辑器、系统默认模板分屏对照与右侧常驻变量栏

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 5 — 助理管理与详情五页签视觉对齐（第 4 刀）
- **前置依赖**：`va-b03`、`va-b05`、`va-f13`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §7 Task `F14`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E / 降级红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L598–720（单行紧凑模型参数条、`编辑 / 分屏对照` 提示词工作区、底部行数/字符/Token 统计条、右 `280px` 常驻点击插入可用变量与场景说明栏） |
| 2. 接口契约与静默降级红线 | 调用 `GET /api/chat/prompt/catalog?includeTemplate=true`（带可选 `profile`）；**⚠️ 注意**：既有 `e2e/agent.spec.ts` 与既有单测未 mock `/api/chat/prompt/catalog`！因此当该查询失败、404 或返回空数组时，**必须静默降级（严禁弹错误 Toast、严禁让页面进入 Error 态）**，回退使用 `getModelAppList` 中的 `defaultPrompt` 与 `constants.ts` 的 `getPromptVariableTips` 兜底！ |
| 3. 受保护选择器清单 | `data-testid="agent-qa-editor"`、`getByLabel('选择应用模型')`、`getByLabel('${sceneTitle} 自定义提示词')`（如 `语义SQL解析 自定义提示词`） |
| 4. 包体预算注意 | `agent-detail-page` chunk 上限为 `30 KB gzip`（见 `package.json`），分屏对照使用轻量纯文本左右并排 `<textarea>` + `<pre>` + 行数差异摘要，**严禁引入第三方 diff 库**！ |

---

## 1. 范围与严格文件白名单

### 做
1. 在 `features/agent/api.ts` 新增 `getPromptCatalog(profile?: string)`（`retry: false`），按 `promptId` / `appKey` 映射默认 `.md` 模板正文及 `requiredVariables` / `optionalVariables`。
2. 升级 `AgentQaTab` 下方全宽编辑卡（`data-testid="agent-qa-editor"`）：
   - **紧凑顶栏**：左展示 `36×36` 阶段编号方块 + 场景中文名 + 等宽 `appKey` 胶囊 + 场景描述；右将 `选择应用模型`、`Temperature`（若模型配置支持）、场景特定参数（如 `self-consistency` / 非数据查询拦截）及当前场景启停开关排为紧凑单行工具簇。
   - **主工作区 `grid-template-columns: minmax(0, 1fr) 280px`（`<1024px` 单列）**：
     - **左编辑区**：
       - 工具条：标题 + 状态徽标（当 `prompt` 为空或等于默认模板时显示 `.s2-badge-success` `跟随系统默认`，否则显示 `.s2-badge-accent` `已自定义`）+ **`Segmented` 模式切换（`edit` 编辑 | `split` 分屏对照）** + `载入默认模板` / `清空恢复系统默认` 快捷按钮；
       - `edit` 模式：全宽等宽字体 `<textarea aria-label="${sceneTitle} 自定义提示词">`；
       - `split` 模式：左右 `1fr : 1fr` 并排——左栏「当前自定义模板」可编辑 `<textarea>`（仍保留同一 `aria-label`！），右栏「系统内置默认模板（只读）」浅灰底 `<pre>`（顶部显示与默认模板的行数对比提示）；
       - 底栏统计条：实时显示 `{lines} 行 · {chars} 字符 · ≈ {estTokens} tokens`（`estTokens = Math.ceil(chars / 2.5)`）。
     - **右 `280px` 常驻侧栏**：
       - 上卡「可用模板变量（点击插入）」：列出所有变量芯片（如 `{{question}}`、`{{schema}}` 等，标注必填/可选），点击某个变量芯片将其插入到左侧 `<textarea>` 当前光标 `selectionStart..selectionEnd` 处（无焦点时追加到末尾）并更新草稿；
       - 下卡「执行机制与依赖说明」：展示当前场景在流水线中的职责及前置/后置场景依赖状态。
3. 在 `agent-qa-tab.test.tsx` 新增单测：验证切换「分屏对照」渲染只读系统默认模板面板、点击变量芯片将 `{{...}}` 插入到自定义提示词文本框、以及 `catalog` 接口失败时静默降级不崩页。

### 不做
- 不引入 CodeMirror 或 diff npm 包进 `agent-detail-page` chunk。

### 文件白名单
- `webapp/apps/console/src/features/agent/api.ts`
- `webapp/apps/console/src/features/agent/agent-qa-tab.tsx`
- `webapp/apps/console/src/features/agent/agent-qa-tab.test.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-qa-editor*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
```

- **建议 Commit Message**：
  `feat(console): add split-screen system prompt comparison, token stats, and click-to-insert variable sidebar`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 git log（`feat(console): add split-screen system prompt comparison, token stats, and click-to-insert variable sidebar`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40（463/463 PASS，含分屏对照/变量点击插入/catalog 失败静默降级单测） / `build` / `size`（助理详情 `23.66 kB / 30 kB`，首屏 `123.49 kB / 145 kB`） / Playwright `e2e/agent.spec.ts` 19/19 PASS。
