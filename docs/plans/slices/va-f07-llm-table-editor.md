# 切片任务包：VA-F07 大模型配置 `/llm` 8 列表格与右侧编辑台视觉对齐

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 3 — 账户四弹窗与连接配置三域（第 3 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §5 Task `F07`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E / 安全红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L1620–1726（LLM View 页头卡片、8 列高密度表格直显 `modelName` 与 `provider` 胶囊、右 `440px` Sticky 双列分组编辑台） |
| 2. 密钥安全红线 | `apiKey` / `secretKey` 绝不在列表、日志或编辑框内回显（保持盲输入与 `"******"` 拦截校验不变） |
| 3. **受保护选择器（`e2e/llm-list.spec.ts` & 单测）** | `data-testid`：`llm-editor`、`llm-debug-drawer`、`llm-debug-result`、`llm-json-modal`；表单 Label：`模型名称`、`ApiKey`、`测试 Prompt（可选）`；按钮名：`批量编辑 JSON`、`测试连接`、`调试`、`开始调试`、`保存` |

---

## 1. 范围与严格文件白名单

### 做
1. **`LlmListPage`**：
   - 采用 `PageHeader` 统一顶栏：标题 + `.s2-badge-primary` `共 N 个模型` + 副标题；右侧为搜索框（支持按连接名称 `name`、底层 `modelConfig.modelName`、`provider`、`description` 综合过滤）+ `批量编辑 JSON` 次级按钮 + `新建连接` 主按钮。
   - 表格扩充对齐 Mockup 8 列：`ID` | `连接名称`（粗体）| `底层模型`（等宽展示 `row.modelConfig?.modelName || '—'`）| `协议`（`.s2-badge-muted` 胶囊展示 `row.modelConfig?.provider || '—'`）| `描述` | `创建人` | `更新时间` | `操作`；当前正在右侧编辑的行套 `.s2-row-active` 高亮。
2. **`LlmEditorPanel`（右 `440px` Sticky 圆角卡，`data-testid="llm-editor"`）**：
   - 头部左展示主色小标签 + 标题，右展示关闭按钮；
   - 动态参数与固定字段优化为紧凑分组排布：基础信息（`模型名称` + `描述`），协议与模型组（`provider` 与 `modelName` 并排 2 列，`baseUrl` 与 `apiKey` 等宽输入，`temperature` 与 `timeOut` 并排 2 列，其余动态参数保持自适应渲染）；
   - 底栏灰底分隔：左放 `测试连接` + `调试`，右放 `重置` + `保存`。
3. 更新 `llm-list-page.test.tsx` 断言新增的底层模型名与协议胶囊渲染及综合搜索过滤。

### 不做
- 不改动 `llm-json-modal.tsx` 与 `llm-debug-drawer.tsx` 的契约请求逻辑。

### 文件白名单
- `webapp/apps/console/src/features/llm/llm-list-page.tsx`
- `webapp/apps/console/src/features/llm/llm-editor-panel.tsx`
- `webapp/apps/console/src/features/llm/llm-list-page.test.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-llm-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/llm-list.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align LLM connections 8-column table and inline editor panel with Mockup`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 git log（`feat(console): align LLM connections 8-column table and inline editor panel with Mockup`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40 文件全绿 / `build` / `size`（大模型列表 `2.62 kB / 20 kB`、大模型编辑台 `3.52 kB / 10 kB`、首屏 `123.31 kB / 145 kB`） / Playwright `e2e/llm-list.spec.ts` 4/4 PASS。
