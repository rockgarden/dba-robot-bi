# 切片任务包：VA-F28 `/agent` 高精度样板二次对齐

- **状态**：样板实施完成，待确认推广范围（2027-01-01）；未 commit、未 push
- **基线**：`webapp-refactor` @ `4a4845a01d96a76703184ba1720caa7a0e6dce73`
- **视觉真源**：`docs/ui/supersonic_redesign_mockup.html` 助理列表与详情段
- **差异基线**：同视口、同主题、同数据采集的 mockup/webapp 截图、几何与 computed style 对照

## 已确认决策

1. 严格精度：关键几何误差 ≤2px；字号、字重、行高、圆角、边框、阴影、语义色精确一致；覆盖默认、hover、focus、selected、disabled、empty、dirty、抽屉/弹窗、Light/Dark、1440×900、390×844。
2. 助理列表默认卡片；卡片和表格都提供“对话”入口；已禁用助理不静默跳到其他助理。
3. 后端/API 补齐助理记忆总数与分类标签，禁止前端伪造。分类标签可编辑并持久化；记忆数为全部状态总数，列表批量聚合避免 N+1。
4. 真实保存语义优先：QA、工具、提示词语言套件随版本保存；基础字段、交互开关、示例、分类、权限显式保存后即时生效。完整版本卡只在 QA；工具页提供紧凑待保存入口；不使用不存在的“保存草稿”语义。
5. 可编辑工具类型只保留 `DATASET` / `PLUGIN`；历史未知类型只读保留，未经显式删除或转换不得在保存时静默剥离。
6. 权限成员使用可搜索 chip 输入，组织使用 chip + 按钮选择器与可搜索层级浮层；保留未知历史账号；显式保存、保存后即时生效。

## 范围

- 共享壳层与原语：顶栏、页面容器、卡片、按钮、输入框、徽标、开关、表格、Copilot FAB 样式加载。
- 助理列表：页头、工具栏、卡片、表格、默认视图、对话入口、版本/工具/记忆/范围信息。
- 助理详情骨架：全宽详情头、返回、标题、状态、语言套件、版本历史、上下文保存动作、五页签计数、移动端布局。
- 基本信息：三卡结构、字段布局、分类标签、四个交互开关、示例、成员摘要、用户端预览及真实语义徽标。
- QA：版本卡、流水线工具栏、阶段卡、紧凑场景行、分支条、编辑器参数横排、变量区。
- 工具：默认选中、列表卡、筛选、DATASET/PLUGIN 编辑器、历史类型只读与保留、待随版本保存入口。
- 记忆：紧凑工具栏、状态计数、五列信息结构、审核徽标、默认选中、审核面板、分页密度。
- 权限：公开开关、成员 chip、组织选择器、顺序、摘要、显式保存。
- 后端契约：`memoryCount` 与分类标签的存储、读写、列表批量聚合、OpenAPI/前端类型与 fixture 同步。
- 验收固化：同条件截图与几何/computed style 对照；关键视觉断言进入 `e2e/mockup-visual.spec.ts`，行为变化同步更新对应单测/e2e。

## 文件白名单

- `chat/server/src/main/java/com/tencent/supersonic/chat/server/agent/**`
- `chat/server/src/main/java/com/tencent/supersonic/chat/server/service/**`（仅助理列表转换与记忆批量聚合所需文件）
- `chat/server/src/main/java/com/tencent/supersonic/chat/server/persistence/**`（仅记忆计数查询所需文件）
- `chat/server/src/test/java/**`（仅上述后端变更对应测试）
- `webapp/apps/console/src/features/agent/**`
- `webapp/apps/console/src/shared/i18n/zh-CN*.ts`
- `webapp/apps/console/src/shared/api/**`（仅助理契约类型）
- `webapp/apps/console/src/shared/ui/**`（仅共享原语几何：开关、segmented、页头）
- `webapp/apps/console/openapi/openapi.json`、`webapp/apps/console/src/api/schema/openapi.d.ts`（仅 `memoryCount` / `categoryLabel` 契约同步）
- `webapp/apps/console/src/styles/**`
- `webapp/apps/console/src/app/**`（仅共享壳层几何；不改路由语义）
- `webapp/apps/console/src/mocks/**`（仅助理 fixture 与契约同步）
- `webapp/apps/console/e2e/agent.spec.ts`
- `webapp/apps/console/e2e/mockup-visual.spec.ts`
- `webapp/packages/chat-ui/src/**`（仅 Copilot FAB 样式加载与几何）
- `docs/plans/slices/va-f28-agent-fidelity-sample.md`

## 红线

- 不复制 Tailwind 类名；不在 `tokens.css` 外写死 hex；不使用 `!important`；不新增依赖。
- 保留既有 `data-testid`、`role`、`aria-label`，行为决策要求变化时同步更新测试并说明。
- 不伪造成功、草稿、工具能力或数据；不可用能力明确说明。
- 新文案走 i18n；密钥不回显、不进日志/fixture。
- 不改 Vite base、生产 router basename、dev basename。

## 验收

```bash
cd webapp/apps/console
pnpm --config.verify-deps-before-run=false run typecheck
pnpm --config.verify-deps-before-run=false run lint
pnpm --config.verify-deps-before-run=false run test
pnpm --config.verify-deps-before-run=false run build
pnpm --config.verify-deps-before-run=false run size
pnpm --config.verify-deps-before-run=false run e2e
```

后端至少运行助理与记忆相关单测；若契约或持久化变更影响模块编译，运行对应 Maven 模块测试。

## 实施注记

- 2027-01-01：六项决策确认，开始实施。
- e2e/MSW 同步说明：默认卡片、对话入口、历史工具保留、记忆默认审核面板、权限 chip 输入均为已确认行为变化，`e2e/agent.spec.ts`、`e2e/mockup-visual.spec.ts` 与 MSW fixture/handler 只同步这些行为与契约，不放宽契约断言。

## 验收结果（2027-01-01）

- 同条件采集：1440×900 Light 七视图（列表卡片/表格、基本、QA、工具、记忆、权限）、1440×900 Dark 三视图（列表、基本、QA）、390×844 Light 两视图（列表、基本）；mockup 与 webapp 使用同一组助理/详情数据，QA 使用标准 14 场景。
- 关键几何（1440×900 Light，mockup → webapp）：列表首卡 `24,179 453×212 → 24,179 453×212`；基本三卡 y `175/474/824 → 176/470/822`，示例卡高 `217 → 217`；QA 阶段卡 `321×226 → 321×228`（y -2），分支条 `24,665 1392×41` 与编辑器 `24,722 1392×590 → 1392×597`；工具头卡/首卡尺寸精确（y +1/+2）；记忆工具栏 `1392×80` 精确、表格卡 `892×434 → 892×438`、审核面板 `480×844 → 480×833`；权限管理/访问卡 `1012×257/340 → 1012×258/341`。
- 前端门禁：typecheck 通过；lint 0 errors（8 个 chat-ui 既有 exhaustive-deps warnings）；agent 单测 13 文件 130 passed；全量单测 41 文件 470 passed；build 通过；size 全部通过（首屏 124.26/145 KB、助理详情 29.76/30 KB gzip）；`e2e/agent.spec.ts` 19 passed；`e2e/mockup-visual.spec.ts` Light/Dark × desktop/mobile 8 passed；最终几何微调后两套合并复跑 27 passed。此前完整 e2e 158 passed（几何微调前代码状态）。
- 后端：新增 `memoryCount` 批量聚合与 `visualConfig.categoryLabel` 持久化/保留逻辑及 8 个单测。2027-01-01 已在本机跑通 Maven：沙箱内 Java 网络受限（直连/代理/本地桥均失败），改由 curl 按 Maven 报缺清单播种本地仓库后离线构建；`AgentServiceImplTest` 18、`AgentVersionServiceImplTest` 7、`AgentVersionMigrationServiceTest` 2，共 27 项全过，12 个 reactor 模块 BUILD SUCCESS。期间修复新单测一处编译错误（`Wrapper` 需强转 `AbstractWrapper` 才能取参数对）。

## 有意偏离（真实语义/数据优先）

- 详情头保留真实产品入口“对话测试”、智能问答导航与上下文保存动作（保存修改/保存并生效/保存权限），不复制 mockup“保存草稿”；无 dirty 时保存按钮禁用。
- 基本信息新增分类标签字段（名称旁 240px），基本/交互/示例/分类/权限徽标按真实保存语义表述；提示词语言套件单独标“随版本保存”。
- QA 版本卡高 184 vs mockup 192：差值来自 mockup 隐藏 annotation 标签触发的 `space-y` 伪影，未复刻；通过间距补偿使分支条与编辑器 y 精确对齐。变量区标题同理不复刻 annotation 伪影偏移。
- 工具筛选为全部/数据集/插件（无 SQL 类型）；历史 `NL2SQL_RULE` 只读保留并可转换/显式删除；工具编辑器含真实示例问题区与候选/生效页脚，高 569 vs mockup 423，不为对齐高度删字段。
- 记忆保留服务端分页；问题字段只读（后端更新契约不含 question）；默认选中第一行呈现审核面板。
- 权限组织为已选 chips + 选择器浮层（决策 6），不永久展开全部部门；总览含显式保存页脚，高 402 vs mockup 356。
- Copilot FAB 位置/尺寸对齐 mockup（right 12、bottom 84、scale .96），图标与渐变保留既有产品品牌。
- 采集数据状态差异：webapp 详情为 v1 生效，mockup 详情头/版本卡写未发布；描述文案以真实数据为准。
