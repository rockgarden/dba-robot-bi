# Mockup 视觉全量对齐切片总索引与 `glm-5.3-flash` 派单手册

- **制定日期**：2026-12-29
- **代码基线**：`webapp-refactor` @ `c371ea70f`
- **主计划文件**：`docs/plans/mockup-visual-alignment-plan.md`
- **视觉真源**：`docs/ui/supersonic_redesign_mockup.html`（9,177 行，每张切片卡已标注精确行号范围，严禁一次性通读全文）
- **切片总数**：32 张独立任务包（后端与契约 5 张 `va-b01`–`va-b05` + 前端视觉与验收 27 张 `va-f01`–`va-f27`）

---

## 1. `glm-5.3-flash` 单切片标准派单提示词（直接复制替换文件名即可）

```text
请严格按照切片任务包 `docs/plans/slices/<替换为具体切片文件名，如 va-f02-ui-switch-segmented-header.md>` 执行本单个切片任务。

强制执行纪律：
1. 开工前完整阅读该切片卡、主计划 `docs/plans/mockup-visual-alignment-plan.md` 的「§1 八条执行铁律」以及 `webapp/apps/console/AGENTS.md`（若涉及前端），并仅按切片卡标注的行号范围分段阅读 `docs/ui/supersonic_redesign_mockup.html`。
2. 严格锁定「文件白名单」：只允许修改切片卡白名单列出的文件（及必要的 `zh-CN*.ts` 字典与对应单测），严禁引入未定义的 Tailwind 类名、硬编码 `#hex`（`tokens.css` 除外）、`!important` 或新 npm 依赖；严禁修改既有 `e2e/*.spec.ts` 或破坏切片卡列出的受保护选择器。
3. 逐条执行切片卡底部的「门禁命令」（Node >= 22.18，pnpm 带 `--config.verify-deps-before-run=false`），确认退出码全部为 0 后，将该切片卡顶部「状态」与底部「实施注记」回填为已完工，按建议 Commit Message 提交 1 个独立 commit 并停止，不要自行开始下一张切片。
```

---

## 2. 全量 32 张切片执行顺序与状态追踪表

### Phase 1 — 后端改造与契约同步（须按序串行完成）

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 01 | `B01` | `docs/plans/slices/va-b01-domain-persistence-counts.md` | — | `s2_domain` 全方言补 `description`/`icon` 列 + `DomainResp` 零 N+1 五维规模统计 | `[x] 已完工` |
| 02 | `B02` | `docs/plans/slices/va-b02-database-connectinfo-fields.md` | — | `ConnectInfo` 与 `DatabaseConverter` 补齐 `host`/`port`/`schema` 往返序列化 | `[x] 已完工` |
| 03 | `B03` | `docs/plans/slices/va-b03-prompt-catalog-auth.md` | — | `GET /api/chat/prompt/catalog` 对已登录真实用户放开（`reload`/`preview` 保持超管） | `[x] 已完工` |
| 04 | `B04` | `docs/plans/slices/va-b04-memory-counts-batch-status.md` | — | `GET /memory/statusCounts` + `POST /memory/batchUpdateStatus`（含向量库同步与鉴权） | `[x] 已完工` |
| 05 | `B05` | `docs/plans/slices/va-b05-openapi-contract-sync.md` | `B01`–`B04` | 真机 H2 重抓 `openapi.json`、通过漂移/冒烟探针并生成 `openapi.d.ts` | `[x] 已完工` |

### Phase 2 — 设计系统 Token、通用视觉原语与壳层（须按序完成）

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 06 | `F01` | `docs/plans/slices/va-f01-tokens-badges-motion.md` | — | 双主题缺失 Token 补齐、五色语义胶囊、`.s2-selected` 选中环与微动效 | `[x] 已完工` |
| 07 | `F02` | `docs/plans/slices/va-f02-ui-switch-segmented-header.md` | `F01` | 通用原语 `Switch`（胶囊开关）、`Segmented`（凹槽分段器）、`PageHeader` | `[x] 已完工` |
| 08 | `F03` | `docs/plans/slices/va-f03-ui-savebar-popover-tagbox.md` | `F02` | 通用原语 `FloatingSaveBar`、`HelpPopover`、`TagInputBox` | `[x] 已完工` |
| 09 | `F04` | `docs/plans/slices/va-f04-appshell-toolbar-login.md` | `F01` | `AppShell` 官方双路径 SVG 品牌头 + 分组线 + 图标菜单 & `LoginPage` 渐变底品牌卡 | `[x] 已完工` |

### Phase 3 — 账户四弹窗与连接配置三域

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 10 | `F05` | `docs/plans/slices/va-f05-account-modals-workbench.md` | `F02` | 用户管理 `1080px` 左表右 `360px` 工作台 + 我的数据/访问令牌/修改密码精修 | `[x] 已完工` |
| 11 | `F06` | `docs/plans/slices/va-f06-database-workbench-sqldrawer.md` | `B02`,`B05`,`F02`,`F03` | `/database` 三列 `Host/Port/版本` + 人员胶囊 + `720px` SQL 抽屉模板变量插入 | `[x] 已完工` |
| 12 | `F07` | `docs/plans/slices/va-f07-llm-table-editor.md` | `F02` | `/llm` 8 列表直显底层 `modelName` 与 `provider` 胶囊 + 双列分组编辑台 | `[x] 已完工` |
| 13 | `F08` | `docs/plans/slices/va-f08-plugin-dualview-capsules.md` | `F02` | `/plugin` 列表/卡片双视图切换 + 胶囊式数据集点选器 | `[x] 已完工` |

### Phase 4 — 系统设置页

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 14 | `F09` | `docs/plans/slices/va-f09-system-filters-sidenav.md` | `F02` | `/system` 搜索 / `仅看已修改` / `显示 Key` + 左 `240px` Sticky 模块导航 | `[x] 已完工` |
| 15 | `F10` | `docs/plans/slices/va-f10-system-dirty-savebar.md` | `F03`,`F09` | 参数默认值展示、单项恢复默认、`.s2-system-row-dirty` 高亮 + 底部 `FloatingSaveBar` | `[x] 已完工` |

### Phase 5 — 助理管理与详情五页签

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 16 | `F11` | `docs/plans/slices/va-f11-agent-list-cards-table.md` | `F02` | `/agent` 状态分段筛选 + 3 列微抬升富卡片 + 高密度表格 | `[x] 已完工` |
| 17 | `F12` | `docs/plans/slices/va-f12-agent-detail-header-basic.md` | `F02`,`F03` | `/agent/:id` 吸顶头栏 + 页签计数 + 基本信息 `1fr+360px` 左三卡右预览卡 | `[ ] 待开工` |
| 18 | `F13` | `docs/plans/slices/va-f13-agent-qa-pipeline-stepper.md` | `F02`,`F12` | 整包版本卡 + **横向 `01→04` 四阶段问答流水线 Stepper** | `[ ] 待开工` |
| 19 | `F14` | `docs/plans/slices/va-f14-agent-qa-split-diff-vars.md` | `B03`,`B05`,`F13` | 全宽提示词工作区 + **系统默认模板分屏对照** + Token 估算 + 右侧点击插入变量栏 | `[ ] 待开工` |
| 20 | `F15` | `docs/plans/slices/va-f15-agent-tools-version-drawer.md` | `F02` | 工具配置 2 列富卡片网格 + 胶囊编辑台 + 右侧全高滑出 `AgentVersionDrawer` | `[ ] 待开工` |
| 21 | `F16` | `docs/plans/slices/va-f16-agent-memory-workbench-perm.md` | `B04`,`B05`,`F02`,`F03` | **记忆 5 列精简表 + 右 `480px` Sticky 审核工作台 + 批量启停** & 权限生效总览卡 | `[ ] 待开工` |

### Phase 6 — 语义建模工作台全家族

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 22 | `F17` | `docs/plans/slices/va-f17-domain-breadcrumbs-tree-header.md` | `B01`,`B05`,`F02` | `/model` 面包屑 + 含图标响应式目录树 + 统一域头四维统计卡 + 12 图标点选器 | `[ ] 待开工` |
| 23 | `F18` | `docs/plans/slices/va-f18-dataset-dualview-editor.md` | `F02`,`F17` | 数据集双视图富卡片 + 数据集编辑页 `[1]`/`[2]` 编号区块与 4 列卡片字段池 | `[ ] 待开工` |
| 24 | `F19` | `docs/plans/slices/va-f19-model-canvas-inspector-wizard.md` | `F02` | 语义关系画布右 `300px` 节点详情栏 + 模型创建向导 `①→②→③` 步骤胶囊 | `[ ] 待开工` |
| 25 | `F20` | `docs/plans/slices/va-f20-model-detail-metric-dim-editors.md` | `F02` | 模型详情头卡 + 指标/维度编辑页左 `220px` Sticky 侧栏与编辑约定卡 | `[ ] 待开工` |
| 26 | `F21` | `docs/plans/slices/va-f21-term-permission-planning-card.md` | `F02` | 术语快速添加卡 + 域/模型双列权限卡 + 行级自动过滤只读禁用规划卡 | `[ ] 待开工` |

### Phase 7 — 指标市场与指标探索

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 27 | `F22` | `docs/plans/slices/va-f22-metric-market-inspector.md` | `F02` | `/metric` 分段筛选条 + **右侧 `400px` Sticky 指标详情台 `MetricInspector`** | `[ ] 待开工` |
| 28 | `F23` | `docs/plans/slices/va-f23-metric-explore-split.md` | `F02` | `/metric/detail/:id` 4 列定义卡 + 胶囊下钻卡 + 左趋势图 / 右 `400px` 明细表双栏 | `[ ] 待开工` |

### Phase 8 — Copilot 方案 B 宽屏工作台与内嵌调试

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 29 | `F24` | `docs/plans/slices/va-f24-copilot-wide-modal-sidebar.md` | `F01` | `54×54` 渐变悬浮球 + 方案 B 宽屏模态 + 统一 `276px` 侧栏 + 居中 `860px` 输入坞 | `[ ] 待开工` |
| 30 | `F25` | `docs/plans/slices/va-f25-debug-panel-side-by-side.md` | `F24` | 窗口内嵌全链路调试工作台（支持 **`⊞ 与对话并排`** 对照栏与窄屏树/详情切换） | `[ ] 待开工` |

### Phase 9 — URL 状态同步与双主题视觉总验收

| 序号 | 任务号 | 切片任务包路径 | 前置依赖 | 核心交付物 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 31 | `F26` | `docs/plans/slices/va-f26-list-url-search-params.md` | `F06`–`F08`,`F11`,`F22` | `useUrlParam`（默认态零参数污染）同步 5 大列表筛选与视图模式 | `[ ] 待开工` |
| 32 | `F27` | `docs/plans/slices/va-f27-dual-theme-visual-e2e-gate.md` | `B01`–`B05`,`F01`–`F26` | 12 核心视图 Light/Dark × 桌面/窄屏 `e2e/mockup-visual.spec.ts` + 全栈十重门禁收官 | `[ ] 待开工` |
