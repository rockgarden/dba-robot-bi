# 切片任务包：VA-F17 语义建模主框架 `/model`（面包屑 + 含图标响应式目录树 + 统一主题域圆角头卡）

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 6 — 语义建模工作台全家族视觉对齐（第 1 刀）
- **前置依赖**：`va-b01`、`va-b05`、`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §8 Task `F17`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L2069–2150（顶部可点击面包屑、左 `260px` 含图标目录树 + 窄屏抽屉展开、右统一浅底域头卡含四维资源统计胶囊与四页签计数）、L2759–2790（新建/编辑主题域 12 图标选择器 `#dcIcons`） |
| 2. 后端契约对接 | 使用 `va-b01` + `va-b05` 同步进 `DomainResp` / `DomainReq` 的 `icon`、`description`、`datasetCount`、`modelCount`、`metricCount`、`dimensionCount`、`termCount`（当旧 mock fixture 未提供计数字段时优雅降级：已拉取的当前域列表长度优先，缺省不显示 `undefined`） |
| 3. **受保护选择器（`e2e/domain.spec.ts` & `e2e/model-directory.spec.ts`）** | `domain-count`、`domain-create`、`domain-tree-search`、`domain-node-${id}`、`domain-node-edit-${id}`、`domain-node-delete-${id}`、`domain-head`、`domain-head-count`、`domain-tab-overview`、`domain-tab-modelManage`、`domain-tab-termManage`、`domain-tab-permissonSetting`、`domain-modal`、`domain-field-name`、`domain-field-bizname`、`domain-field-description`、`domain-modal-submit`、`domain-delete-modal`、`domain-delete-confirm`、`domain-delete-cancel`、`domain-leave-modal`、`domain-leave-stay`、`domain-leave-discard` |

---

## 1. 范围与严格文件白名单

### 做
1. **顶部面包屑栏**：在 `DomainListPage` 顶部渲染紧凑面包屑 `语义建模 / {父级域名 / ... / 当前域名} / {当前激活页签名}`，点击父级域节点可直接切换 `selectedDomainId`。
2. **响应式主题域目录树 `DomainTree`**：
   - 桌面端左 `260px` Sticky 圆角白卡；`<1024px` 窄屏下隐藏固定左栏，在右侧域头卡左上展示 `☰ 主题域` 按钮点击滑出抽屉树；
   - 树顶栏保留 `domain-count`、`domain-create`、`domain-tree-search`；
   - 每个树节点 `domain-node-${id}` 左展示 `row.icon`（未配置 `icon` 时渲染首字符主色浅底 `22×22` 圆角小方块头像），激活节点套 `.s2-selected`。
3. **右侧统一主题域圆角头卡（`data-testid="domain-head"`）**：
   - 上半部浅灰底（`var(--s2-color-bg-subtle)`）：左放 `40×40` 主题域大图标框 + 域名称 + 等宽 `bizName` + `.s2-badge-primary` 四维资源统计胶囊（保留 `data-testid="domain-head-count"`，展示数据集/模型/指标/维度统计）+ `row.description` 描述行；
   - 下半部白底下划线页签条：4 个页签（`domain-tab-overview`、`domain-tab-modelManage`、`domain-tab-termManage`、`domain-tab-permissonSetting`）右侧附带对应资源数量小胶囊。
4. **新建/编辑主题域弹窗图标点选器**：
   - 在 `domain-modal` 表单内新增 12 个预设业务图标点选网格（`📊 📈 💰 🛒 👥 🏭 🌐 🧩 📦 🏦 🛡️ ⚡` + 清空默认选项），选中态套 `.s2-selected`，随 `createDomain` / `updateDomain` 提交 `icon` 字段。

### 不做
- 四个子页签内部与数据集全页编辑台在 `va-f18`–`va-f21` 推进。

### 文件白名单
- `webapp/apps/console/src/features/domain/api.ts`
- `webapp/apps/console/src/features/domain/domain-tree.tsx`
- `webapp/apps/console/src/features/domain/domain-list-page.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-domain.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-domain-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/domain.spec.ts e2e/model-directory.spec.ts
```

- **建议 Commit Message**：
  `feat(console): align Semantic Modeling breadcrumbs, domain icon tree, and unified domain header card`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工
- Commit：随本切片提交（见 `git log`）
- 门禁执行摘要：`typecheck` / `lint`（0 error）/ `vitest`（40 文件 465 用例全绿）/ `build` / `size-limit`（语义建模页 `7.37 kB` / 限 20 kB）/ Playwright `e2e/domain.spec.ts` + `e2e/model-directory.spec.ts`（18/18 passed）
