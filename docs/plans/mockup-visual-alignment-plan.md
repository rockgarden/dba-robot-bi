# SuperSonic Webapp Mockup 视觉全量对齐执行计划（面向 `glm-5.3-flash` 原子拆解版）

> **计划执行状态**：已实施（原 32 张切片与追加 VA-F28–F36 均有交付；最终人工验收与低优先级遗留待收口）
>
> - **文档状态**：已实施并交付（人工最终签收与低优先级遗留待收口）；原计划正文与切片索引未吸收追加的 VA-F28–F36
> - **制定/修订日期**：2026-12-29 制定；2027-01-02 执行状态复核
> - **代码基线**：`webapp-refactor` @ `7c724b4de`（2027-01-02 复核；原计划基线为 `c371ea70f`；工作区另有与本计划无关的未提交下钻维度 Java 改动）
> - **当前基线指标**：首屏 JS 合计 `124.42 KB gzip`（预算 `145 KB`）；Vitest 单测 `41 文件 / 480 用例` 全绿；Playwright E2E `151 / 158`（7 条失败为行操作 MoreMenu 重构后旧 testid/点击路径未同步）
> - **视觉真源**：`docs/ui/supersonic_redesign_mockup.html`（共 9,177 行，Light / Dark 双主题；与制定时记载一致）
> - **实施代理**：`glm-5.3-flash`（上下文与长文件复杂推理受限，必须严格按本计划的**单任务白名单 + 小步提交**执行）
> - **范围**：以 `docs/ui/supersonic_redesign_mockup.html` 为真源的 Webapp 视觉全量对齐，原计划 B01–B05、F01–F27 共 32 张原子切片；追加 VA-F28–F36 九张为计划外增补
> - **约束**：按单切片白名单 + 小步提交执行，禁止 Tailwind/硬编码色/新增 UI 库并保留既有 E2E 选择器与预算门禁；HEAD 已超出原计划基线，并含追加切片后的后续改动
>
> **执行核对（2027-01-02）**：原 32 张切片（B01–B05、F01–F27）均标记已完工；追加 VA-F28–F36 九张各有实现提交（`4901f616a`、`0f480abf1`、`eea17661d`、`1cae0bb59`、`f8bdce1a8`、`98b2fd158`、`2e8f8789d`、`e0dea89d2`、`d7a4c0be1`）。但主计划与 `slices/va-00-index.md` 仍只列 32 张，未吸收追加切片，追加切片的样板承接记录也未回填；F36 仍留低优先级未修项（如 MySQL `agent_id` 索引迁移脚本、真实方言聚合 SQL 集成测试、`memoryCount` OpenAPI readOnly、`categoryLabel` 长度校验、`global.css` 覆盖层合并与 CSS size 门禁等），且未见最终人工签收/汇总验收文档。F36 之后 HEAD 另有 28 个提交（含 Osmos 品牌更名、Ember 浅色主题及聊天/视觉后续修复），原计划基线已落后；当前 E2E 151/158 中的 7 条失败为后续 MoreMenu 重构所致，与原 150/150 验收记录无关。

---

## 0. 背景与目标

前序 `webapp-refactor-plan` 已完成架构换代（React 19 + Vite 6 + React Router 7 + TanStack Query + 零 AntD 语义 Token）、前后端契约与鉴权统一，但当时将「Mockup 视觉全量对齐」列为 P7 后的独立专项（计划 §12.4）。当前控制台虽已切换至 Mockup 青绿主色板（`#0f766e` / `#2dd4bf`），但在**卡片层级、主从双栏工作台布局、横向流水线 Stepper、分屏提示词对照、记忆审核工作台、指标市场右侧详情台、系统设置搜索/单项恢复/浮动保存条、Copilot 方案 B 宽屏工作台**等核心视觉与交互上仍停留在朴素过渡态，且存在 **4 处后端字段/接口缺口**。

本计划将全量对齐工作拆解为 **5 个后端/契约原子任务（`B01`–`B05`）+ 27 个前端视觉原子任务（`F01`–`F27`）**，每个任务仅聚焦 **1–4 个核心文件、净改动 ≤ 250 行**，并已在 `docs/plans/slices/` 下拆分为 **32 张自包含独立切片任务包 + 1 份派单总索引**（见 `docs/plans/slices/va-00-index.md`，每张切片卡内嵌了精确的受保护 E2E 选择器清单与陷阱预警），确保 `glm-5.3-flash` 可逐张独立读取、稳妥交付、每步门禁全绿。

---

## 1. 面向 `glm-5.3-flash` 的八条执行铁律（每次开工前必读）

> [!CAUTION]
> `glm-5.3-flash` 在执行本计划任意任务时，**违反以下任一条即视为任务失败，必须回滚重做**：

1. **严禁复制 Tailwind 类名**：`supersonic_redesign_mockup.html` 使用了 Tailwind CDN（如 `px-4 py-2 rounded-xl grid-cols-2`），但生产工程 `webapp/apps/console` 与 `webapp/packages/chat-ui` **未安装 Tailwind**！所有布局与视觉必须编写语义化 `.s2-*` / `.cu-*` CSS 类（推荐新增局部 `*.module.css` 或对应域样式段），严禁把未定义的 Tailwind 工具类写进 JSX。
2. **严守 Stylelint 样式红线**：除 `src/styles/tokens.css` 外，任何 `.css` / `.tsx` **严禁出现硬编码十六进制颜色（`#xxx`）**、**严禁使用 `!important`**。所有颜色、边框、背景、阴影一律引用 `var(--s2-*)` 变量；图标一律使用轻量内联 `<svg>`（`fill="currentColor"` / `stroke="currentColor"`），**严禁新增任何第三方 npm 图标库或 UI 库**。
3. **严禁破坏既有 150 条 E2E 选择器与受保护测试文件**：
   - **禁止修改 `webapp/apps/console/e2e/*.spec.ts` 既有文件**来迎合新 UI；新增视觉断言一律写入新文件 `webapp/apps/console/e2e/mockup-visual.spec.ts`。
   - 页面上已有的全部 `data-testid`、`role`、`aria-label` 属性必须 **100% 原名保留**。
   - 把传统复选框改造为 Mockup「胶囊点选器（Chip Picker）」时，内部必须保留 `<input type="checkbox" className="s2-sr-only" aria-label={...} checked={...} onChange={...} />`，确保 Testing Library 与 Playwright 的 `.toBeChecked()` / `.check()` / `.uncheck()` 零回归通过。
4. **严禁实现 Mockup 中的「原型演示假行为」**：
   - 登录页**严禁**渲染“原型演示 · 任意账号密码均可登录”；
   - 用户管理弹窗**严禁**渲染“单页展示（原型演示不分页）”（保留真实前端分页器）；
   - 指标探索页**严禁**渲染“查询条件仅改写演示数据”提示条；
   - 模型权限页右栏「行级权限（部门过滤）」**只能渲染为明确标注 `规划中 · 需后端支持` 的只读禁用说明卡**，所有输入与开关必须 `disabled`，严禁做假开关或弹“保存成功”。
5. **单任务文件白名单与小步提交（1 Task = 1 Commit）**：每次只执行 **1 个任务编号**，只允许修改该任务卡「文件白名单」列出的文件（连带必要的 `zh-CN-*.ts` 字典与对应 `.test.tsx`）。跑通任务卡底部的门禁命令（退出码 0）后立即提交一个独立 commit，再进入下一任务。
6. **100% 字典化文案（i18n）**：`apps/console/src` 内所有新增用户可见文案必须写入 `src/shared/i18n/zh-CN-*.ts` 并通过 `t('...')` 调用，严禁在 `.tsx` 中硬编码中文字符串。
7. **严守 `size-limit` 包体预算**：首屏 `entry` ≤ `12 KB gzip`，首屏 JS 合计 ≤ `145 KB gzip`，各懒路由 chunk ≤ `20 KB`（`agent-detail` / `chat-ui` 等按 `package.json` 既有上限）。`src/shared/ui/` 新增通用组件不挂入 `main.tsx` 首屏入口，由各懒加载业务页按需引用。
8. **工具链固定调用方式**：Node 必须 `>= 22.18`，所有 `pnpm` 脚本调用必须带 `--config.verify-deps-before-run=false`。

---

## 2. 全景视觉与能力差距总表（现状 vs Mockup）

| 模块 / 路由 | 现状（`c371ea70f`） | Mockup 目标形态（`supersonic_redesign_mockup.html`） | 后端任务 | 前端任务 |
| --- | --- | --- | --- | --- |
| **设计系统 & 通用原语** | 已有 light/dark 色板、`Modal`、`Toast`、`useUnsavedGuard`，缺胶囊开关/分段器/浮动保存条/气泡说明/多选标签框 | 完整圆角胶囊 `Switch`、凹槽 `Segmented`、统一圆角 `PageHeader`、`FloatingSaveBar`、`HelpPopover`、`TagInputBox`、微动效与字阶 | — | `F01`–`F03` |
| **全局顶栏 & 登录页** | 字母 `S` 方块 Logo、`☀/☾` 字符按钮、无图标下拉菜单；朴素登录框 | 双路径品牌 SVG + 斜体 `SuperSonic` + 红底斜切 `R` 标、分组竖线、SVG 太阳/月亮按钮、带 5 图标与危险分割线的账户菜单；`420px` 渐变底品牌登录卡 | — | `F04` |
| **账户四弹窗** | 用户管理为单列折叠 `<fieldset>`；其余三弹窗头部朴素 | 用户管理升级为 `1080px` **左表 + 右 360px 常驻编辑台**；我的数据（`960px` 分组卡）、访问令牌（`880px` 虚线新增 + 高亮一次性复制框）、修改密码（`440px`）精细对齐 | — | `F05` |
| **数源配置 `/database`** | 缺顶栏 SQL 编辑快捷入口；编辑台无版本/管理员/使用者选择；后端 `host/port/schema` 重拉丢失 | 统一页头卡片（含 SQL 编辑入口）；右 `440px` 编辑台含 `Host/Port/版本` 三列 + 管理员/使用者胶囊框；`720px` SQL 抽屉带统计栏与 `{{ds}}` 变量点击插入 | `B02`, `B05` | `F06` |
| **模型配置 `/llm`** | 表格仅展示名称/描述/更新时间；编辑台单列排布 | 8 列表直显 **模型名称 `modelName`** 与 **协议 `provider` 胶囊**；右 `440px` 编辑台双列排布协议/模型名、温度/超时及头部删除链 | — | `F07` |
| **插件管理 `/plugin`** | 仅表格视图，数据集为树形复选框 | **列表 / 卡片双视图切换**；右 `440px` 编辑台双列类型/解析模式 + 胶囊式数据集点选器 + 虚线新增参数/示例 | — | `F08` |
| **系统设置 `/system`** | 无搜索、无“仅看已修改”、无默认值展示与单项恢复、无底部浮动保存条 | 页头搜索 + `仅看已修改` + `显示参数 Key`；左 `240px` 分组锚点（带脏标记）；参数卡常驻说明/默认值/单项恢复 + `.sys-dirty` 左描边；底部 `FloatingSaveBar` | — | `F09`–`F10` |
| **助理管理 `/agent` & 详情 5 页签** | 列表缺状态分段筛选与富卡片指标；**问答配置为左右双栏而非上下横向 Stepper**，缺系统模板分屏对照与变量点击插入；**记忆管理为 11 列表 + 弹窗编辑**，缺状态计数与批量启停 | 列表状态分段筛选 + 3 列富卡片；详情顶栏开关/语言套件/页签计数；**横向 01→04 流水线 Stepper + 全宽分屏对照编辑器 + 右侧常驻变量栏**；工具 2 列富卡片；**记忆 5 列精简表 + 右 480px 审核编辑台 + 状态计数分片 + 批量启停**；权限双卡 + 右侧生效总览 | `B03`, `B04`, `B05` | `F11`–`F16` |
| **语义建模 `/model`** | 无面包屑、无主题域图标（**且后端 `s2_domain` 漏存 `description` 与 `icon`**）、无域级四维统计胶囊；数据集编辑无编号区块与 4 列卡片字段池；画布无右侧节点详情栏 | 可点击面包屑 + 响应式目录树（含图标/首字母头像）+ 统一浅底域头卡（`数据集·模型·指标·维度` 统计 + 随 Tab 切换主按钮）；数据集双视图 + 编号 `1`/`2` 强化编辑台；画布 + 右 `300px` 节点详情栏；模型详情头卡 + 3 子页签计数 + 行级权限只读规划卡 | `B01`, `B05` | `F17`–`F21` |
| **指标市场 `/metric` & 探索** | 筛选为普通下拉，**缺少右侧 `400px` 指标详情台（`metInspector`）**；探索页趋势图与明细表上下堆叠 | 分段筛选条（敏感度/归属/视图）+ **右侧 `400px` Sticky 指标详情台**；探索页 4 列定义卡 + 单行条件卡 + **左趋势图 / 右 `400px` 明细表双栏** | — | `F22`–`F23` |
| **Chat / Copilot / 调试** | Copilot 为右下角 `560px` 窄浮窗，助理栏与历史栏分离无历史搜索；调试面板为独立盖层，无“与对话并排”对照栏 | `54×54` 渐变悬浮球 + **方案 B 宽屏模态框**（左 `276px` 统一可折叠侧栏含助理切换与历史搜索 + 单行顶栏含精简模式/`⚙ 配置此助理` + 居中 `860px` 悬浮输入坞）+ **窗口内嵌调试工作台（支持 `⊞ 与对话并排` 参考栏与窄屏树/详情切换）** | — | `F24`–`F25` |
| **URL 状态与视觉总验收** | 部分列表筛选/视图未同步 URL；缺双主题视觉验收脚本 | 列表视图与核心筛选 URL 可恢复（默认态零污染）；12 视图 Light/Dark 双主题 E2E 验收全绿 | — | `F26`–`F27` |

---

## 3. Phase 1 — 后端改造与契约同步任务（`B01`–`B05`）

> [!IMPORTANT]
> 必须按 `B01` → `B02` → `B03` → `B04` → `B05` 顺序先行完成。`B05` 产出的 `openapi.json` 与 `openapi.d.ts` 是后续前端任务的类型真源。

### Task `B01`：主题域 `description` 与 `icon` 持久化补齐 + 域级规模统计输出
- **目标**：修复 `s2_domain` 表长期丢失 `description` 的持久化缺陷，新增 `icon` 字段（支撑 Mockup §3.2 主题域图标选择器），并在 `DomainResp` 输出该域下的 `datasetCount`、`modelCount`、`metricCount`、`dimensionCount`、`termCount`。
- **前置依赖**：无
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L2091–2148（主题域目录树图标、域头卡 `#smDomainIcon` / `#smDomainDesc` / `#smDomainStats`、四页签计数徽标）、L2759–2790（新建/编辑主题域图标选择 `#dcIcons`）。
- **文件白名单**：
  - `launchers/standalone/src/main/resources/db/schema-h2.sql`（及 `schema-h2-demo.sql`、`schema-mysql.sql`、`schema-mysql-demo.sql`、`schema-postgres.sql`、`schema-postgres-demo.sql`）
  - `launchers/headless/src/main/resources/db/semantic-schema-h2.sql`
  - `launchers/standalone/src/main/resources/config.update/sql-update-mysql.sql`
  - `headless/server/src/main/java/com/tencent/supersonic/headless/server/persistence/dataobject/DomainDO.java`
  - `headless/api/src/main/java/com/tencent/supersonic/headless/api/pojo/request/DomainReq.java`
  - `headless/api/src/main/java/com/tencent/supersonic/headless/api/pojo/response/DomainResp.java`
  - `headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/DomainConvert.java`
  - `headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DomainServiceImpl.java`
  - 新增单测：`headless/server/src/test/java/com/tencent/supersonic/headless/server/service/impl/DomainServiceImplTest.java`
- **具体改造步骤**：
  1. 在上述全部 DDL 文件的 `s2_domain` 表定义末尾追加两列：`description varchar(500) DEFAULT NULL`、`icon varchar(64) DEFAULT NULL`（Postgres 用 `VARCHAR(500)` / `VARCHAR(64)`）；在 `sql-update-mysql.sql` 追加对应的 `ALTER TABLE s2_domain ADD COLUMN ...`。
  2. `DomainDO` 新增 `private String description;` 与 `private String icon;`；`DomainReq` 新增 `private String icon;`（`description` 已继承自 `SchemaItem`，对 `icon` 限制长度 ≤ 64 且仅允许预设 key / emoji / 普通字符，拒绝 `<` `>` 脚本字符）。
  3. `DomainResp` 新增 `private String icon;` 及 `private Integer datasetCount = 0; private Integer modelCount = 0; private Integer metricCount = 0; private Integer dimensionCount = 0; private Integer termCount = 0;`。
  4. `DomainConvert.convert` 与 `DomainServiceImpl.updateDomain` 确保 `description` 与 `icon` 双向拷贝落库；在 `DomainServiceImpl.getDomainList`（及 `getDomain`）中按 `domainId` 批量汇总数据集、模型、指标（经所属 model 归集）、维度（经所属 model 归集）与术语数量填入 `DomainResp`（使用批量 `groupBy` Map 聚合，**严禁**在 for 循环里逐域查库造成 N+1）。
  5. 编写 `DomainServiceImplTest` 验证新建和更新主题域时 `description`、`icon` 不丢失，且统计字段计算准确。
- **门禁命令**：
  ```bash
  mvn -B -pl headless/api,headless/server test
  ```
- **建议 Commit**：`feat(headless): persist domain description/icon and populate domain resource counts`

---

### Task `B02`：数源连接 `ConnectInfo` 补齐 `host` / `port` / `schema` 往返序列化
- **目标**：修复数源连接保存后 `host`、`port`、`schema` 字段重拉变为 `null` 的缺陷，支撑 Mockup §2.8 编辑台 `Host / Port / 版本` 三列展示与回填。
- **前置依赖**：无
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L1559–1595（`#dbHost`、`#dbPort`、`#dbVersion`、`#dbAdminsBox`、`#dbViewersBox`）。
- **文件白名单**：
  - `headless/core/src/main/java/com/tencent/supersonic/headless/core/pojo/ConnectInfo.java`
  - `headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/DatabaseConverter.java`
  - 新增单测：`headless/server/src/test/java/com/tencent/supersonic/headless/server/utils/DatabaseConverterTest.java`
- **具体改造步骤**：
  1. 在 `ConnectInfo` 中新增可选字段 `private String host;`、`private String port;`、`private String schema;`。
  2. 在 `DatabaseConverter.getConnectInfo(DatabaseReq)` 与 `getConnectInfo(DatabaseResp)` 中同步拷贝 `host`、`port`、`schema`；在 `DatabaseConverter.convert(DatabaseDO)` 中将 `connectInfo.getHost()`、`getPort()`、`getSchema()` 回填至 `DatabaseResp`。
  3. 保持老数据向后兼容：当库内旧 JSON 无 `host`/`port` 时反序列化为 `null` 不抛异常，且 `DatabaseConverter.maskPassword` 脱敏行为 100% 保持不变。
  4. 编写 `DatabaseConverterTest` 验证新字段往返一致、旧 JSON 反序列化兼容、以及 `maskPassword` 后密码仍为 `"******"`。
- **门禁命令**：
  ```bash
  mvn -B -pl headless/core,headless/server test -Dtest=DatabaseConverterTest,DatabaseServiceImplPermissionTest
  ```
- **建议 Commit**：`fix(headless): preserve host, port, and schema in DatabaseConverter ConnectInfo`

---

### Task `B03`：`PromptController` 只读目录接口对已登录用户放开（保留重载/干跑超管门控）
- **目标**：允许非全局超管的普通助理管理员读取 `GET /api/chat/prompt/catalog`（系统默认 `.md` 模板与变量元数据），支撑 Mockup §4 问答配置「分屏对照系统默认」与「可用变量常驻面板」。
- **前置依赖**：无
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L665–720（`#defaultPane` 系统默认只读对照、`#varList` 可用变量面板）。
- **文件白名单**：
  - `chat/server/src/main/java/com/tencent/supersonic/chat/server/rest/PromptController.java`
  - 新增单测：`chat/server/src/test/java/com/tencent/supersonic/chat/server/rest/PromptControllerTest.java`
- **具体改造步骤**：
  1. 在 `PromptController.catalog(...)` 中，将 `requireAdmin(request, response)` 替换为 `User user = UserHolder.findUser(request, response); UserHolder.requireRealUser(user);`（未登录抛 `AccessException` 返回 `401`，任意已登录真实用户可读系统内置模板目录）。
  2. `PromptController.preview(...)` 与 `PromptController.reload(...)` **继续保留 `requireAdmin(request, response)`（仅 `superAdmin` 可调用，非超管抛 403）**，并在 `requireAdmin` 中先调 `UserHolder.requireRealUser(user)` 确保未登录返回 `401`、普通用户返回 `403`。
  3. 编写 `PromptControllerTest` 验证：① 匿名访问 `catalog` 抛 `AccessException(401)`；② 普通登录用户访问 `catalog?includeTemplate=true` 成功返回模板与 `requiredVariables`/`optionalVariables`；③ 普通登录用户访问 `reload` 与 `preview` 抛 `403`。
- **门禁命令**：
  ```bash
  mvn -B -pl chat/server test -Dtest=PromptControllerTest
  ```
- **建议 Commit**：`feat(chat): allow authenticated users to read prompt catalog while keeping reload/preview superAdmin-only`

---

### Task `B04`：记忆管理状态分片统计与批量启停接口
- **目标**：为 `MemoryController` 增加按助理聚合的状态统计接口与批量状态切换接口，支撑 Mockup `panelMemory` 顶部状态分片计数与批量启用/禁用条。
- **前置依赖**：无
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L833–874（`#memStatusTabs` 四状态计数、`#memBatchBar` 批量启用/批量禁用）。
- **文件白名单**：
  - 新增：`chat/api/src/main/java/com/tencent/supersonic/chat/api/pojo/request/ChatMemoryBatchStatusReq.java`
  - 新增：`chat/api/src/main/java/com/tencent/supersonic/chat/api/pojo/response/MemoryStatusCountResp.java`
  - `chat/server/src/main/java/com/tencent/supersonic/chat/server/service/MemoryService.java`
  - `chat/server/src/main/java/com/tencent/supersonic/chat/server/service/impl/MemoryServiceImpl.java`
  - `chat/server/src/main/java/com/tencent/supersonic/chat/server/rest/MemoryController.java`
  - 新增单测：`chat/server/src/test/java/com/tencent/supersonic/chat/server/rest/MemoryControllerTest.java`
- **具体改造步骤**：
  1. `ChatMemoryBatchStatusReq` 定义 `{ Integer agentId; List<Long> ids; MemoryStatus status; }`；`MemoryStatusCountResp` 定义 `{ long total; long pending; long enabled; long disabled; }`。
  2. `MemoryController` 新增 `@GetMapping("/statusCounts")`（参数 `@RequestParam("agentId") Integer agentId`）：校验 `UserHolder.requireRealUser(user)`，按 `agentId` 统计各 `status` 记录数返回 `MemoryStatusCountResp`。
  3. `MemoryController` 新增 `@PostMapping("/batchUpdateStatus")`：校验 `UserHolder.requireRealUser(user)`；校验 `ids` 非空（上限 100 条，空或超限抛 `InvalidArgumentException`）与 `status != null`；逐条核实 `memory.getAgentId()` 并调用 `agentVersionPermissionService.requireAdmin(memory.getAgentId(), user)` 防止跨助理越权；调用 `memoryService.updateMemory`（确保 `ENABLED` 写入向量库 / `DISABLED` 或 `PENDING` 从向量库移除的既有副作用完整执行！）。
  4. 编写 `MemoryControllerTest` 覆盖：状态计数返回、批量启用/禁用成功、跨助理 ID 越权被 `403` 拦截、空 `ids` 返回 `400`。
- **门禁命令**：
  ```bash
  mvn -B -pl chat/api,chat/server test -Dtest=MemoryControllerTest
  ```
- **建议 Commit**：`feat(chat): add memory statusCounts and batchUpdateStatus endpoints with admin checks`

---

### Task `B05`：重抓 OpenAPI 契约并同步前端生成类型
- **目标**：将 `B01`–`B04` 的全部后端接口与 DTO 字段同步至 `openapi.json` 与 `openapi.d.ts`，确保 CI `contract-drift` 与 `check-live-smoke` 门禁 100% 通过。
- **前置依赖**：`B01`、`B02`、`B03`、`B04`
- **文件白名单**：
  - `webapp/apps/console/openapi/openapi.json`
  - `webapp/apps/console/src/api/schema/openapi.d.ts`
- **具体改造步骤**：
  1. 执行 `mvn -B -pl launchers/standalone -am package -DskipTests`，按 `.gitlab-ci.yml` `contract-drift` 同款方式（设置临时随机 `SUPERSONIC_JWT_SECRET` 与 `hanlp-patch-classes`）在本地 H2 模式启动 `StandaloneLauncher`。
  2. 抓取 `http://127.0.0.1:9080/v3/api-docs` 经键排序写入 `webapp/apps/console/openapi/openapi.json`，运行 `check-contract-drift.mjs` 与 `check-live-smoke.mjs` 确认 0 漂移、探针全过，随后停掉临时进程。
  3. 在 `webapp/apps/console` 运行 `pnpm --config.verify-deps-before-run=false run gen:api` 更新 `src/api/schema/openapi.d.ts`，确认包含 `DomainResp.icon/datasetCount/...`、`MemoryStatusCountResp`、`batchUpdateStatus` 等新定义。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && \
  pnpm --config.verify-deps-before-run=false run typecheck && \
  pnpm --config.verify-deps-before-run=false run test
  ```
- **建议 Commit**：`chore(console): sync OpenAPI schema and generated TypeScript types for mockup alignment`

---

## 4. Phase 2 — 设计系统 Token 补完与通用视觉原语（`F01`–`F04`）

### Task `F01`：Token 补完、字阶变量、微动效与五色语义徽标体系
- **目标**：对齐 Mockup `<style>`（L8–198）中的缺失 Token、字号层级、选中态光晕、五色徽标及浮层入场微动效。
- **前置依赖**：无
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L9–85、L158–198。
- **文件白名单**：
  - `webapp/apps/console/src/styles/tokens.css`
  - `webapp/apps/console/src/styles/global.css`
- **具体改造步骤**：
  1. 在 `tokens.css` 的 `:root` 与 `:root[data-theme='dark']` 成对补齐：
     - `--s2-color-primary-fg`（light 为 `#ffffff`，dark 为 `#151412` 以确保在 `#2dd4bf` 上对比度 > 10:1）
     - `--s2-toggle-off`（light `#cfcac1` / dark `#413d38`）
     - `--s2-line`（light `#a8e6da` / dark `rgb(45 212 191 / 40%)`）
     - 字阶：`--s2-fs-caption: 12px`、`--s2-fs-body-s: 13px`、`--s2-fs-body: 14px`、`--s2-fs-title-s: 15px`、`--s2-fs-title: 16px`
     - 圆角补充：`--s2-radius-xl: 12px`、`--s2-radius-2xl: 16px`
  2. 在 `global.css` 补齐通用语义样式类（全引用 `var(--s2-*)`，零硬编码 hex）：
     - 五色胶囊徽标：`.s2-badge-primary`、`.s2-badge-success`、`.s2-badge-warn`（兼容既有类名）、`.s2-badge-error`、`.s2-badge-accent`（紫色「自定义」态）、`.s2-badge-muted`；
     - 全局选中态 `.s2-selected`（`background: var(--s2-color-primary-soft); color: var(--s2-color-primary); border: 1.5px solid var(--s2-color-primary); box-shadow: 0 0 0 2px var(--s2-color-primary-soft)`）；
     - 次级按钮 `.s2-btn-default`（白底 + 1px 描边，hover 主色描边与文字）与主按钮轻投影；
     - 表格行悬停 `.s2-row-hover` 与当前选中行 `.s2-row-active`（`background: var(--s2-color-primary-soft)`）；
     - 弹窗 `.s2-modal` / 抽屉 `.s2-drawer` / Toast `.s2-toast` 的轻量入场动画（`s2-pop`、`s2-slide-in-right`、`s2-drop-in`），并在 `@media (prefers-reduced-motion: reduce)` 下关闭。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false run size
  ```
- **建议 Commit**：`feat(console): complete Mockup design tokens, semantic badges, selection ring, and motion keyframes`

---

### Task `F02`：通用 UI 原语 I — `Switch`、`Segmented` 与 `PageHeader`
- **目标**：在 `src/shared/ui/` 构建零业务名词的胶囊开关 `Switch`、凹槽分段切换器 `Segmented` 和统一圆角卡片页头 `PageHeader`。
- **前置依赖**：`F01`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L92–102（`.toggle-track` 30×17 与 `md` 40×22）、L288–313（统一页头卡片 + 凹槽分段器）。
- **文件白名单**：
  - 新增：`webapp/apps/console/src/shared/ui/switch.tsx`
  - 新增：`webapp/apps/console/src/shared/ui/segmented.tsx`
  - 新增：`webapp/apps/console/src/shared/ui/page-header.tsx`
  - 新增：`webapp/apps/console/src/shared/ui/primitives.module.css`
  - 新增：`webapp/apps/console/src/shared/ui/primitives.test.tsx`
- **具体改造步骤**：
  1. `Switch`：渲染 `<button type="button" role="switch" aria-checked={checked} aria-label={ariaLabel} disabled={disabled} className={...}><span className={styles.thumb} /></button>`，支持 `size?: 'sm' | 'md'`（`30×17` 与 `40×22`）及附加 `className`（允许兼容 `.s2-toggle` 选择器！）。
  2. `Segmented<T extends string>`：渲染灰色凹槽容器（`background: var(--s2-color-bg-subtle); border: 1px solid var(--s2-color-border); padding: 2px; border-radius: 8px`），激活项白底圆角轻投影 + 主色文字，带 `aria-pressed`，支持每个选项透传 `testId` 与可选计数徽标 `count`。
  3. `PageHeader`：渲染 Mockup 顶层 `rounded-xl` 卡片容器（左：标题 `h1` + 主色统计胶囊 `badge` + 副标题 `subtitle`；右：工具栏插槽 `actions`）。
  4. 编写 `primitives.test.tsx` 覆盖键盘/点击切换、`disabled` 锁定与无障碍属性。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test
  ```
- **建议 Commit**：`feat(console): add Switch, Segmented, and PageHeader shared UI primitives`

---

### Task `F03`：通用 UI 原语 II — `FloatingSaveBar`、`HelpPopover` 与 `TagInputBox`
- **目标**：构建底部浮动未保存提示条 `FloatingSaveBar`、`?` 悬浮说明气泡 `HelpPopover` 与人员/标签多选胶囊框 `TagInputBox`。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L114–117（`.s2-help-trigger`）、L1584–1591 / L2056（人员胶囊输入框）、L2792–2821（`#sysSaveBar` / `#draftSaveBar`）。
- **文件白名单**：
  - 新增：`webapp/apps/console/src/shared/ui/floating-save-bar.tsx`
  - 新增：`webapp/apps/console/src/shared/ui/help-popover.tsx`
  - 新增：`webapp/apps/console/src/shared/ui/tag-input-box.tsx`
  - `webapp/apps/console/src/shared/ui/primitives.module.css`
  - `webapp/apps/console/src/shared/ui/primitives.test.tsx`
- **具体改造步骤**：
  1. `FloatingSaveBar`：`visible=false` 时不渲染；`visible=true` 时固定在视口底部居中（`width: min(720px, calc(100vw - 32px))`、`z-index: 1050`），展示标题（如“3 项未保存的修改”）、变更摘要及右侧操作按钮插槽。
  2. `HelpPopover`：14×14 圆角 `?` 触发按钮，鼠标悬停或键盘聚焦（`onFocus`/`onBlur` + `Escape` 收起）时展示 `max-width: 260px` 说明浮层（`role="tooltip"`）。
  3. `TagInputBox`：已选项渲染为带 `×` 移除按钮的主色浅底胶囊，右侧内嵌搜索过滤输入框与下拉候选列表（支持回车添加、退格移除最后一项、`disabled` 只读态）。
  4. 在 `primitives.test.tsx` 补充三组件交互单测。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test
  ```
- **建议 Commit**：`feat(console): add FloatingSaveBar, HelpPopover, and TagInputBox shared UI primitives`

---

### Task `F04`：全局顶栏 `AppShell` 与登录页 `LoginPage` 视觉精修
- **目标**：1:1 对齐 Mockup 顶栏品牌 SVG Logo、导航分组分隔线、SVG 主题切换钮、带图标账户下拉菜单，以及登录页品牌居中卡片。
- **前置依赖**：`F01`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L78–91、L125–140、L223–283（Global Top Toolbar）、L1950–1973（Login View）。
- **文件白名单**：
  - `webapp/apps/console/src/features/shell/app-shell.tsx`
  - `webapp/apps/console/src/features/login/login-page.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-login-system.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-shell-*` 与 `.s2-login-*` 样式段）
- **具体改造步骤**：
  1. `AppShell` Logo：将纯文字方块 `S` 替换为 Mockup L228–232 的双 `<path>` SuperSonic 官方 SVG（`viewBox="0 0 1351 1024"`，`fill: currentColor`，高 24px）+ 斜体粗体 `SuperSonic` + 红底斜切 `R` 上标（颜色用 `tokens.css` 新增的品牌角标变量，不在 `global.css` 写 hex）。
  2. 主导航：在业务域导航与底层配置导航（`database` / `llm` / `system`）之间插入 `1px × 14px` 垂直分隔线。
     - **⚠️ E2E 兼容红线**：`SHELL_NAV_ITEMS` 的全部既有项（含 `shell-nav-chat`、`shell-nav-system` 等 `data-testid`）与 `.s2-shell-nav-item` / `.s2-shell-nav-active` 类名**必须 100% 保留**（`e2e/p5-shell-account.spec.ts:157-174` 直接断言）。
  3. 主题按钮：替换为 28×28 圆角描边按钮，内嵌 Mockup L248–249 的月亮/太阳 SVG 图标；账户下拉菜单 5 个菜单项分别补齐 Mockup L257–276 的 14×14 SVG 图标，「退出登录」项上方带 `1px` 分割线与红字红底悬停态。
  4. `LoginPage`：外层全屏柔和渐变底（`linear-gradient(160deg, var(--s2-color-bg-page), var(--s2-color-bg-subtle))`），居中 `420px` `rounded-2xl` 投影卡片，顶部居中展示品牌 SVG + `SuperSonic R` + 副标题“Chat BI 与 Headless BI 一体化数据分析平台”。**严禁**添加“任意账号密码均可登录”字样；保留原有表单 `data-testid` 与加密登录逻辑。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-shell-account.spec.ts e2e/p5-system-login.spec.ts
  ```
- **建议 Commit**：`feat(console): align AppShell top toolbar SVG branding/menu and LoginPage card with Mockup`

---

## 5. Phase 3 — 账户四弹窗与连接配置三域（`F05`–`F08`）

### Task `F05`：账户四弹窗（用户管理双栏工作台 / 我的数据 / 访问令牌 / 修改密码）对齐
- **目标**：将用户管理弹窗升级为 Mockup `1080px` 左表右编辑台双栏布局，并精细对齐其余三个账户弹窗的头部、分组卡片与一次性令牌展示区。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L1727–1949。
- **文件白名单**：
  - `webapp/apps/console/src/features/shell/user-management-modal.tsx`
  - `webapp/apps/console/src/features/shell/my-data-modal.tsx`
  - `webapp/apps/console/src/features/shell/access-tokens-modal.tsx`
  - `webapp/apps/console/src/features/shell/change-password-modal.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-shell-account.ts`
  - `webapp/apps/console/src/styles/global.css`（仅账户弹窗样式段）
- **具体改造步骤**：
  1. `UserManagementModal`：`<Modal dialogClassName="s2-modal s2-usermgmt-modal">`（`max-width: 1080px`），顶栏左放「用户管理」主色标签 + `共 N 个用户` 胶囊 + 副标题，右放搜索框 + `＋ 新增用户` + `✕`；主体改为 `1fr + 360px` 双栏（左侧滚动表格 + 底部分页条，**严禁**写“原型演示不分页”；右侧浅灰底编辑台常驻展示新建或当前选中用户的编辑表单 + 管理员角色说明卡片行）。
     - **⚠️ E2E 兼容红线**：保留 `shell-usermgmt-modal`、`shell-usermgmt-search`、`shell-usermgmt-create`、`shell-usermgmt-form`、`shell-usermgmt-name`、`shell-usermgmt-password`、`shell-usermgmt-displayname`、`shell-usermgmt-email`、`shell-usermgmt-isadmin`、`shell-usermgmt-confirm`、`shell-usermgmt-table` 全部 `data-testid`（`isAdmin` 若改开关仍须兼容或保留原测试交互，先读 `e2e/p5-shell-account.spec.ts` 核对！）。
  2. `MyDataModal`（`max-width: 960px`）、`AccessTokensModal`（`max-width: 880px`，列表下方全宽虚线 `＋ 新增访问令牌` 按钮 + 生成成功主色浅底高亮复制卡）、`ChangePasswordModal`（`max-width: 440px`，补齐密码规则灰色辅助提示与底栏灰底按钮区）按 Mockup 对齐头部徽标与间距。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-shell-account.spec.ts
  ```
- **建议 Commit**：`feat(console): align UserManagement 2-column workbench and account modals with Mockup`

---

### Task `F06`：数源配置 `/database` 列表、编辑台与 `720px` SQL 抽屉对齐
- **目标**：采用 `PageHeader` 统一数源页头（补齐顶栏 SQL 编辑快捷入口），编辑台对齐 `Host/Port/版本` 三列与 `管理员/使用者` 选择框，强化 SQL 抽屉变量插入与统计栏。
- **前置依赖**：`B02`、`B05`、`F02`、`F03`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L1502–1619（Database View）、L1974–2020（SQL DataSource Drawer）。
- **文件白名单**：
  - `webapp/apps/console/src/features/database/database-list-page.tsx`
  - `webapp/apps/console/src/features/database/database-editor-panel.tsx`
  - `webapp/apps/console/src/features/database/database-sql-drawer.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN.ts`（或对应数源字典）
  - `webapp/apps/console/src/features/database/database-editor-panel.test.tsx`
- **具体改造步骤**：
  1. `DatabaseListPage`：换用 `PageHeader`（标题 + `共 N 个连接` 主色胶囊 + 副标题“管理语义建模底层的数据库连接…”；右侧搜索框 + 类型筛选 + `SQL编辑` 次级按钮 + `＋ 创建数据库连接` 主按钮）；表格选中当前编辑行高亮 `.s2-row-active`，类型列用 `.s2-badge-muted` 胶囊包裹。顶栏点击 `SQL编辑` 时若当前未选中连接，默认打开首个可编辑连接的 SQL 抽屉并在抽屉顶部提供「目标连接」`<select>` 切换。
  2. `DatabaseEditorPanel`：头部左展示 `新建连接 / 编辑连接` 主色标签 + 连接标题，右展示关闭按钮；表单对齐 `连接名称 + 数据库类型` 双列、`Host + Port + 版本(version)` 三列、`用户名 + 密码` 双列、利用 `getUserList` + `TagInputBox` 渲染「管理员 (`admins`)」与「使用者 (`viewers`)」选择框；底栏左放「测试连接」，右放「重置 + 保存」。
  3. `DatabaseSqlDrawer`：宽度升级为 `min(720px, 94vw)`，增加顶部「目标连接」选择、编辑器下方 `行数 · 字符数` 实时统计与 `Ctrl/⌘ + Enter` 快捷键执行，以及 `{{ds}}` `{{metric}}` `{{dimension}}` `{{where}}` `{{date}}` 快捷变量点击插入按钮。
  4. **⚠️ E2E 兼容红线**：保持 `database-list.spec.ts` 依赖的全部按钮文案（如 `测试连接`、`保存`）、`aria-label`（`连接名称`、`用户名`、`密码` 等）及密码永不回显红线不变。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/database-list.spec.ts
  ```
- **建议 Commit**：`feat(console): align Database connections workbench, admins/viewers pickers, and SQL drawer with Mockup`

---

### Task `F07`：大模型配置 `/llm` 8 列表格与右侧编辑台对齐
- **目标**：采用 `PageHeader` 统一页头，表格直显「模型名称 (`modelName`)」与「接口协议 (`provider`)」列，编辑台对齐双列分组布局与重置按钮。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L1620–1726。
- **文件白名单**：
  - `webapp/apps/console/src/features/llm/llm-list-page.tsx`
  - `webapp/apps/console/src/features/llm/llm-editor-panel.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN.ts`
  - `webapp/apps/console/src/features/llm/llm-list-page.test.tsx`
- **具体改造步骤**：
  1. `LlmListPage`：换用 `PageHeader`（标题 + `共 N 个连接` 主色胶囊 + 副标题 + 搜索框【同时匹配 `name`、`config.modelName`、`description`】+ 批量 JSON 按钮 + 新建主按钮）；表格扩充为 Mockup 8 列：`ID | 连接名称 | 模型名称(等宽) | 接口协议(胶囊) | 描述 | 创建人 | 更新时间 | 操作`，当前编辑行高亮 `.s2-row-active`。
  2. `LlmEditorPanel`：头部展示 `编辑连接 / 新建连接` 主色标签 + 实时名称；`接口协议 + Model Name` 双列排布、`Base URL` 与 `API Key` 等宽字体、`Temperature + 超时时间` 双列排布；底栏左放「测试连接 + 调试」，右放「重置 + 保存」。
  3. **⚠️ E2E 兼容红线**：保留 `data-testid="llm-editor"`、密钥盲输入不回显及 `llm-list.spec.ts` 全部既有按钮角色名。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/llm-list.spec.ts
  ```
- **建议 Commit**：`feat(console): align LLM connections 8-column table and inline editor panel with Mockup`

---

### Task `F08`：插件管理 `/plugin` 列表/卡片双视图与编辑台胶囊选择器对齐
- **目标**：为 `/plugin` 补齐 `PageHeader` 与「☰ 列表 / ⊞ 卡片」双视图切换，并将编辑台升级为双列类型/解析模式 + 胶囊式数据集选择器。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L1101–1216、L4589–4673。
- **文件白名单**：
  - `webapp/apps/console/src/features/plugin/plugin-list-page.tsx`
  - `webapp/apps/console/src/features/plugin/plugin-editor-panel.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-plugin.ts`
- **具体改造步骤**：
  1. `PluginListPage`：换用 `PageHeader`（保留 `data-testid="plugin-count"` 统计胶囊、副标题、四项筛选控件 + 新增 `Segmented` 视图切换 `table`【默认】/ `card` + `data-testid="plugin-new"` 主按钮）。
  2. 新增卡片视图网格（2 列 `.s2-card`：展示插件名称、类型与解析模式双胶囊、函数描述 2 行截断、绑定数据集胶囊、更新信息与编辑/删除操作，点击卡片在右侧编辑台打开）。
  3. `PluginEditorPanel`：`插件类型 + 解析模式` 改为 2 列网格；绑定数据集区的复选框美化为分组胶囊点选样式（内部保留原 `<input type="checkbox" aria-label={node.name}>` 以 100% 兼容 `e2e/plugin.spec.ts`！）；示例与请求参数的新增按钮改为全宽虚线次级按钮。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/plugin.spec.ts
  ```
- **建议 Commit**：`feat(console): add card/table dual view and capsule pickers to Plugin management`

---

## 6. Phase 4 — 系统设置页 `/system` 视觉与体验升级（`F09`–`F10`）

### Task `F09`：系统设置页头过滤（搜索 / 仅看已修改 / 显示 Key）与左侧分组导航增强
- **目标**：对齐 Mockup §3 顶栏卡片与左侧 240px Sticky 模块锚点导航（含各模块脏计数标记）。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L2021–2045、L5190–5240（`renderSysNav`）。
- **文件白名单**：
  - `webapp/apps/console/src/features/system/system-page.tsx`
  - `webapp/apps/console/src/features/system/system-logic.ts`
  - `webapp/apps/console/src/features/system/system-logic.test.ts`
  - `webapp/apps/console/src/shared/i18n/zh-CN-login-system.ts`
- **具体改造步骤**：
  1. 在 `system-logic.ts` 新增纯函数 `filterParameters(params, { keyword, onlyDirty, values, baselineValues })` 与 `countDirtyByModule(groups, values, baselineValues)` 并补齐单测。
  2. `SystemPage` 顶部换用 `PageHeader`：标题 + `全局生效` 主色胶囊 + 副标题；右侧依次排列参数搜索框（按 `comment`、`name`、`description` 过滤）、`仅看已修改` 复选框、`显示参数 Key` 复选框（默认勾选）以及 `data-testid="system-save"` 保存按钮。
  3. 布局调整为 Mockup 的 **`左 240px Sticky 模块导航卡 + 右主设置区`**（包含顶部「系统管理员」锚点项 + 各参数分组项，每个导航项右侧展示该组当前的未保存修改数圆点/胶囊）。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-system-login.spec.ts
  ```
- **建议 Commit**：`feat(console): add search, dirty-only filter, key toggle, and sticky left module nav to SystemPage`

---

### Task `F10`：系统设置参数行（默认值 + 单项恢复 + 脏高亮）与底部浮动保存条
- **目标**：对齐系统管理员卡片、参数项常驻默认值与单项恢复交互，并接入底部 `FloatingSaveBar`。
- **前置依赖**：`F03`、`F09`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L122（`.sys-dirty`）、L2046–2067、L2792–2807（`#sysSaveBar`）。
- **文件白名单**：
  - `webapp/apps/console/src/features/system/system-page.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-login-system.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-system-*` 样式段）
- **具体改造步骤**：
  1. 系统管理员卡片：头部补👤图标框、标题与副标题，当 `adminsDirty` 为真时右上展示 `已修改` 主色胶囊；保持既有用户搜索添加与移除标签能力（兼容 `e2e/p5-system-login.spec.ts` 选择器）。
  2. 参数行视觉：当某参数 `values[name] !== baselineValues[name]` 时附加 `.s2-system-row-dirty`（`3px` 主色内左描边 + 柔和主色浅底）；`showKey` 开启时以等宽胶囊展示 `param.name`；当存在 `param.defaultValue` 时展示“默认值：`xxx`”及在当前值不等于默认值时可点击的「恢复默认」链接按钮；布尔型参数换用 `Switch`（保留原 `data-testid` 或 `aria-label`）。
  3. 页面底部挂载 `FloatingSaveBar`（`visible={dirty}`）：显示 `N 项未保存的修改` + 被修改参数的名称列表摘要，右侧提供「仅看修改」「放弃修改（回退至 `baselineValues` / `baselineAdmins`）」「保存」三个按钮。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-system-login.spec.ts
  ```
- **建议 Commit**：`feat(console): add per-parameter default reset, dirty highlight, and FloatingSaveBar to SystemPage`

---

## 7. Phase 5 — 助理管理 `/agent` 与详情五页签全量视觉对齐（`F11`–`F16`）

### Task `F11`：助理列表页 `/agent` 统一页头、状态分段筛选与富卡片/高密度表格对齐
- **目标**：升级 `/agent` 页头、状态筛选分段器及卡片/列表双视图的信息密度与悬停微抬升动效。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L284–341、L4830–4920（`renderAgentList`）。
- **文件白名单**：
  - `webapp/apps/console/src/features/agent/agent-list-page.tsx`
  - `webapp/apps/console/src/features/agent/agent-list-page.test.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN.ts`（或 `zh-CN-agent.ts`）
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-agent-*` 列表/卡片段）
- **具体改造步骤**：
  1. 换用 `PageHeader`：主色胶囊展示 `共 X 个 · Y 个已启用`（保留兼容测试对计数文本的匹配，先读 `agent-list-page.test.tsx` 与 `e2e/agent.spec.ts` 核对！），补齐副标题；右侧加入带清空按钮的搜索框、`Segmented` 状态筛选（`全部 / 已启用 / 已禁用`）、`Segmented` 视图切换（保留 `data-testid="agent-view-table"` 与 `data-testid="agent-view-cards"`，**默认视图必须保持 `'table'`**！）与 `＋ 新建助理` 主按钮。
  2. 卡片视图（3 列响应式网格，`.s2-agent-card` hover 微抬升 `-2px` + `var(--s2-shadow-lg)`）：卡片头部展示助理名、生效版本胶囊（如 `v1`）、右上启停 `Switch`；中部展示描述、绑定工具数与可见范围胶囊（`全员公开` 或 `指定范围`）；底部展示更新人/时间与 `进入配置 →` 按钮。
     - **⚠️ E2E 兼容红线**：`e2e/agent.spec.ts:604` 明确断言卡片列表页 `expect(page.getByText('对话测试')).toHaveCount(0)`！因此**卡片上严禁出现「对话测试」文案**（对话测试入口仅保留在助理详情页顶栏）。
  3. 表格视图补齐「版本与能力（版本号 + 工具数胶囊）」「可见范围」列，启停列换用胶囊 `Switch`。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
  ```
- **建议 Commit**：`feat(console): align AgentListPage header, status filter, rich cards, and table columns with Mockup`

---

### Task `F12`：助理详情页顶栏、五页签计数胶囊与「基本信息」双栏三卡布局
- **目标**：对齐助理详情吸顶上下文头栏、五页签计数徽标，以及「基本信息」页签的 `1fr + 360px` 左三卡右双卡布局。
- **前置依赖**：`F02`、`F03`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L342–515。
- **文件白名单**：
  - `webapp/apps/console/src/features/agent/agent-detail-page.tsx`
  - `webapp/apps/console/src/features/agent/agent-preview-card.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
  - `webapp/apps/console/src/styles/global.css`（仅助理详情头部与基本信息段）
- **具体改造步骤**：
  1. 详情白底顶栏：左放 `32×32` 圆角返回方钮 `←` + 助理标题 + 启停 `Switch` + 当前语言套件胶囊；右放未保存更改黄点胶囊（`anyDirty` 时显示）+ 对话测试按钮 + 保存按钮；下方五页签横条为「问答配置」补齐 `已启用/总场景` 主色胶囊、为「工具配置」补齐工具数胶囊。
  2. 基本信息页签改为 `grid-template-columns: minmax(0, 1fr) 360px`（`<1024px` 单列）：
     - 左栏拆为三张带左侧 `4px` 竖条标题头的圆角卡片：① **基础设置**（名称带 `N/30` 字数统计、提示词语言套件带 `HelpPopover` 说明气泡、描述带 `N/200` 字数统计）；② **交互与展示**（每个开关占一行：左标题+灰色说明，右 `Switch`）；③ **示例问题**（序号 + 输入框 + 移除 + 底部全宽虚线 `＋ 新增示例问题`）。
     - 右栏 `sticky top: 68px`：① **成员与可见范围摘要卡**（展示当前管理员数与公开策略 + `前往权限管理 →` 按钮切到权限 Tab）；② **用户端预览卡 `AgentPreviewCard`**（Mockup L483–512 的仿真对话小窗：AI 圆形头像 + 实时名称/描述 + 示例气泡 + 底部模拟输入框与联想状态标签）。
  3. **⚠️ E2E 兼容红线**：保留 `agent-basic-form`、所有表单控件 `aria-label`（如 `助理名称`）及 Tab `role="tab"` 名称。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
  ```
- **建议 Commit**：`feat(console): align AgentDetailPage header, tab counters, and 2-column BasicInfo cards with Mockup`

---

### Task `F13`：问答配置页签 I — 整包版本卡与**横向四阶段流水线 Stepper**
- **目标**：将问答配置从当前的“左右分栏导航”重构为 Mockup 标志性的 **「顶部整包版本卡 + 上方横向 01→04 四阶段流水线 Stepper（含箭头与可折叠分支旁路）+ 下方全宽编辑区」** 架构。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L103–113（`.stage-card` / `.scene-chip` / `.branch-pill`）、L517–597（QA Version Bar + Horizontal Pipeline Stepper）。
- **文件白名单**：
  - `webapp/apps/console/src/features/agent/agent-detail-page.tsx`（仅 QA 版本条区域布局）
  - `webapp/apps/console/src/features/agent/agent-qa-tab.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-qa-*` 流水线段）
- **具体改造步骤**：
  1. 顶部整包版本卡（`data-testid="agent-qa-versionbar"`）：第一行左展示 `问答配置版本` + 绿底生效徽标（保留文本兼容 `当前生效 v{n}`！），右展示实验备注输入框、`存为候选版本`、`保存并生效`、`版本管理` 按钮；第二行展示版本载入/未保存提示横幅与「撤销」按钮；第三行（底部分隔线）整合「批量设置模型」下拉与两个应用按钮。
  2. 横向流水线区：
     - 标题行：左标题与说明，右搜索框 + `仅看已启用` 复选 + 三项图例（主色圆点 `已启用`、灰点 `未启用`、紫色胶囊 `自定义`）。
     - 四阶段横向 Flex/Grid（`≥1280px` 四张 `.s2-qa-stage` 卡片横向等高并排，阶段卡片之间渲染青绿箭头 `→`；当前选中场景所在阶段卡片附加 `.has-active` 主色内左描边与柔和外环；每个阶段超过 4 个场景时默认展示前 4 项并提供 `展开其余 N 项` 折叠按钮）。
     - 每个场景芯片（保留 `data-testid="agent-qa-scene-${scene.appKey}"` 与内部 `.s2-toggle` 类名！）：左展示脏状态圆点 + 场景名 + 若 `prompt` 非空则展示紫色 `自定义` 微标 + 依赖告警图标；右展示胶囊开关。
     - 下方独立虚线圆角条渲染「▸ 分支与旁路」（折叠时一行显示启用摘要，展开时以圆角胶囊 `.branch-pill` 横向排布分支场景）。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
  ```
- **建议 Commit**：`feat(console): implement horizontal 4-stage QA pipeline stepper and unified version card`

---

### Task `F14`：问答配置页签 II — 全宽编辑器、**系统默认模板分屏对照**与右侧常驻变量栏
- **目标**：对接 `B03` 提示词目录接口，实现 Mockup §4 全宽编辑区的单行参数条、「编辑 / 分屏对照」双模式、行数/字符/Token 统计栏与右侧常驻点击插入变量面板。
- **前置依赖**：`B03`、`B05`、`F13`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L598–720（Full-Width Editor）。
- **文件白名单**：
  - `webapp/apps/console/src/features/agent/api.ts`
  - `webapp/apps/console/src/features/agent/agent-qa-tab.tsx`
  - `webapp/apps/console/src/features/agent/agent-qa-tab.test.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-qa-editor*` 段）
- **具体改造步骤**：
  1. 在 `features/agent/api.ts` 新增 `getPromptCatalog(profile?: string)` 调用 `GET /api/chat/prompt/catalog?includeTemplate=true`（失败时优雅降级使用 `getModelAppList` 中的 `defaultPrompt` 与本地 `getPromptVariableTips` 兜底，确保离线/单测环境零报错）。
  2. 编辑器顶栏（`data-testid="agent-qa-editor"`）：左侧展示 `36×36` 阶段编号方块（`01`–`04`）+ 场景标题 + 等宽 `appKey` + 场景简述；右侧将「应用模型」「Temperature」「self-consistency」「拦截非数据查询」「场景开关」**收敛为单行紧凑横条**。
  3. 提示词工作区改为 `grid-template-columns: minmax(0, 1fr) 280px`：
     - 左栏顶条：展示 `提示词模板` + 状态胶囊（绿底 `跟随系统默认` / 紫底 `已自定义`）+ **`Segmented` 视图切换（`编辑` | `分屏对照`）** + `载入系统模板并自定义` / `恢复系统默认` 按钮。
     - 当处于 `分屏对照` 时，编辑区平分为左右两栏：左可编辑 `<textarea>`（`我的模板`），右只读 `<pre>`（`系统默认模板`，展示服务端 `.md` 模板原文及差异行数提示）。
     - 左栏底条：实时计算并展示 `X 行 · Y 字符 · ≈ Z tokens`（按字符估算 `Math.ceil(chars / 2.5)`）。
     - 右栏 `280px` 常驻面板（替代旧折叠 `<details>`）：上方「可用变量（点击插入到 `<textarea>` 当前光标处，hover 显示 `插入` 提示）」，下方「场景说明与依赖状态」。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
  ```
- **建议 Commit**：`feat(console): add split-screen system prompt comparison, token stats, and click-to-insert variable sidebar`

---

### Task `F15`：工具配置页签（双列富卡片 + 胶囊编辑台）与版本历史右侧滑出抽屉对齐
- **目标**：对齐工具配置 `1fr + 440px` 双列富卡片网格与右侧 Sticky 编辑台，并将版本历史弹窗升级为 Mockup 右侧 `520px` 全高滑出式抽屉。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L721–826（Tools Panel）、L2823–2856（Version History Drawer）。
- **文件白名单**：
  - `webapp/apps/console/src/features/agent/agent-tools-tab.tsx`
  - `webapp/apps/console/src/features/agent/agent-version-drawer.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-tools-*` 与 `.s2-qa-drawer*` 段）
- **具体改造步骤**：
  1. `AgentToolsTab`：顶部工具栏换为圆角白卡（左标题 + `N 个工具` 主色胶囊 + 说明；右 `Segmented` 类型筛选 + `＋ 新增工具` 主按钮）；左侧工具列表改为 **2 列响应式富卡片网格**（激活卡片套用 `.s2-selected`，卡片内以浅色胶囊展示绑定的数据集名/插件名与 `示例 N 条`）；右侧 `440px` Sticky 编辑台的数据集/插件选择渲染为胶囊点选样式（**保留内部 `<input type="checkbox" className="s2-sr-only" aria-label={node.name} />`** 以 100% 兼容 `e2e/agent.spec.ts:630-635`！）。
  2. `AgentVersionDrawer`：样式调整为贴右侧全高滑出抽屉（`position: fixed; right: 0; top: 0; height: 100%; width: min(520px, 100vw)` + `s2-slide-in-right` 动效，仍由 `<Modal>` 承载焦点陷阱与 `data-testid="agent-version-drawer"`），分区清晰展示当前生效版本、候选版本与历史版本卡片及双栏 Diff 对比。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
  ```
- **建议 Commit**：`feat(console): align AgentToolsTab 2-column rich cards and right slide-over AgentVersionDrawer with Mockup`

---

### Task `F16`：记忆管理主从审核工作台（含状态计数与批量启停）及权限管理双栏总览对齐
- **目标**：对接 `B04` 接口将记忆管理升级为 Mockup **5 列精简表 + 右侧 480px Sticky 审核编辑台 + 状态计数分片 + 批量启停**，并将权限管理升级为左双卡 + 右侧实时生效总览卡。
- **前置依赖**：`B04`、`B05`、`F02`、`F03`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L827–1099。
- **文件白名单**：
  - `webapp/apps/console/src/features/agent/api.ts`
  - `webapp/apps/console/src/features/agent/agent-memory-tab.tsx`
  - `webapp/apps/console/src/features/agent/agent-permission-tab.tsx`
  - `webapp/apps/console/src/features/agent/agent-memory-tab.test.tsx`
  - `webapp/apps/console/src/features/agent/agent-permission-tab.test.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
- **具体改造步骤**：
  1. 在 `features/agent/api.ts` 接入 `getMemoryStatusCounts(agentId)` 与 `batchUpdateMemoryStatus({ agentId, ids, status })`（单测 MSW handler 同步补充默认响应兜底）。
  2. `AgentMemoryTab`：
     - 顶部卡片：左放 `Segmented` 四状态切换（`全部 / 待定 / 已启用 / 已禁用`，显示 `statusCounts` 真实数量），右放搜索框、LLM 评估下拉、人工评估下拉（同时保留或同步 `aria-label="按状态筛选"` 的紧凑 `<select>` 以 100% 兼容 `e2e/agent.spec.ts:703`！）+ `＋ 新增记忆` 主按钮；勾选行后展开主色浅底上下文批量条（`批量启用`、`批量禁用`、`批量删除`、`取消选择`）。
     - 下方 `1fr + 480px` 主从双栏：左表收敛为紧凑高可读列（复选框、用户问题 + S2SQL 等宽摘要、LLM/人工双评估微标、状态胶囊、更新时间 + 行尾 `编辑` 按钮）；点击任一行或 `编辑` 按钮在右侧 Sticky 审核工作台（挂载 `data-testid="agent-memory-edit-modal"`）展示该条记忆：顶部状态分段切换、`ENABLED` 锁定黄色横幅（附一键「转为待定编辑」快捷按钮）、等宽 S2SQL 与 Schema 编辑框、双评估对比块（上只读大模型评估，下管理员 `✓ 正确 / ✕ 错误` 按钮与意见框）、底栏 `button.s2-btn-secondary` 关闭与 `data-testid="agent-memory-edit-save"` 保存按钮。
     - **⚠️ E2E 兼容红线**：严格核对 `e2e/agent.spec.ts:690-715`，确保点 `编辑` → 右栏 `agent-memory-edit-modal` 可见、`ENABLED` 态 `agent-memory-edit-save` 禁用、点 `button.s2-btn-secondary` 收起选中态、`updateMemory` 请求体键集完全不变！
  3. `AgentPermissionTab`：改为 `1fr + 360px` 双栏——左拆分为「管理权限」与「访问权限（顶部 `设为公开` 卡片行 + 开启时的 `🌐 当前助理已对全员公开` 绿底横幅 / 关闭时的可见组织与个人选择器）」两张独立圆角卡；右 `360px` Sticky「权限生效总览」卡片实时汇总可见策略、管理员与可见范围胶囊。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
  ```
- **建议 Commit**：`feat(console): upgrade AgentMemoryTab to master-detail review workbench and align AgentPermissionTab summary`

---

## 8. Phase 6 — 语义建模域 `/model` 全家族视觉对齐（`F17`–`F21`）

### Task `F17`：语义建模主框架（面包屑 + 含图标响应式目录树 + 统一主题域圆角头卡）
- **目标**：对接 `B01` 主题域 `icon` 与五维统计计数，实现顶部面包屑、窄屏抽屉化目录树（含图标/首字母头像）及右侧统一浅底主题域头卡。
- **前置依赖**：`B01`、`B05`、`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L2069–2150、L2759–2790（新建/编辑主题域图标选择）。
- **文件白名单**：
  - `webapp/apps/console/src/features/domain/api.ts`
  - `webapp/apps/console/src/features/domain/domain-tree.tsx`
  - `webapp/apps/console/src/features/domain/domain-list-page.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-domain.ts`
- **具体改造步骤**：
  1. `DomainListPage` 顶部增加面包屑导航：`语义建模 / {当前父域 / 子域名称} / {当前页签名}`（点击父级可回跳）。
  2. `DomainTree`（左 `260px` Sticky 圆角卡，`<1024px` 可由域头卡 `☰ 主题域` 按钮滑出抽屉展开）：新增顶栏主题域搜索过滤输入框；每个树节点展示 `row.icon`（未设置时展示名称首字圆角头像）+ 名称 + 子数/操作菜单，当前选中项高亮 `.s2-selected`。
  3. 右侧主题域统一圆角头卡（`data-testid="domain-head"`）：上半部浅灰底（`var(--s2-color-bg-subtle)`）展示图标 + `语义建模 / {域名}` + 主色统计胶囊（`{datasetCount} 数据集 · {modelCount} 模型 · {metricCount} 指标 · {dimensionCount} 维度`）+ 描述文案 + 右侧随当前激活 Tab 自动切换的主操作按钮（如数据集页签显示 `＋ 创建数据集`）；下半部白底渲染 4 个下划线式管理页签，并分别附带 `datasetCount` / `modelCount` / `termCount` 计数胶囊。
  4. 新建/编辑主题域弹窗增加 12 个预设业务 Emoji 图标点选器（`📊 📈 💰 🛒 👥 🏭 🌐 🧩 📦 🏦 🛡️ ⚡`），随 `createDomain` / `updateDomain` 持久化 `icon` 字段。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/domain.spec.ts e2e/model-directory.spec.ts
  ```
- **建议 Commit**：`feat(console): align Semantic Modeling breadcrumbs, domain icon tree, and unified domain header card`

---

### Task `F18`：数据集管理双视图与全页数据集编辑台视觉强化
- **目标**：对齐数据集页签独立筛选工具卡与富卡片/列表视图，并按 Mockup `.dsEdSec` 编号区块与 4 列卡片化字段池升级数据集全页编辑台。
- **前置依赖**：`F02`、`F17`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L199–219（`.dsEdSec` 样式）、L2150–2318（Dataset Tab & Full-Page Editor）。
- **文件白名单**：
  - `webapp/apps/console/src/features/domain/dataset-tab.tsx`
  - `webapp/apps/console/src/features/domain/dataset-editor-page.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-domain.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-dataset-*` / `.s2-dse-*` 段）
- **具体改造步骤**：
  1. `DataSetTab`：工具栏独立为圆角卡片（左搜索框 + `Segmented` 状态筛选 `全部 / 已启用 / 已停用`；右 `Segmented` 视图切换 `⊞ 卡片 / ☰ 列表`）；2 列富卡片直显名称、`bizName`、状态绿/灰胶囊、关联模型数、指标/维度规模及快捷编辑/启停/删除操作。
  2. `DatasetEditorPage`：
     - 头部左放 `32×32` 返回方钮 `←` + 标题，右放取消与保存主按钮；
     - 上半部双列网格（左：名称、`bizName` 等宽、责任人、查询默认时间范围/模式/Limit 双列组、明细默认展示字段胶囊池；右：等高数据集描述大文本框，右上嵌 `🔓/🔒 锁定` 与 `智能填充` 按钮）；
     - 下半部带主色编号方块的区块头：`[1] 关联模型`（带 `📦` 图标与 `.s2-selected` 选中环的模型胶囊池）与 `[2] 维度 / 指标选择`（4 列响应式白底卡片化字段行 `hover` 抬边、已勾选主色浅底高亮、勾选后浮现主色浅底批量加入条、重名字段黄色警示条、底部 `·` 分隔元信息单行条）。
  3. **⚠️ E2E 兼容红线**：100% 保留 `e2e/dataset-editor.spec.ts` 与 `e2e/domain.spec.ts` 中的全部 `data-testid` 和表单 `label`。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/domain.spec.ts e2e/dataset-editor.spec.ts
  ```
- **建议 Commit**：`feat(console): polish DataSetTab dual view and DatasetEditorPage numbered sections and 4-column field pool`

---

### Task `F19`：模型管理页签、语义画布右侧 300px 节点详情栏与 3 步创建向导视觉对齐
- **目标**：为语义关系画布补齐右侧 `300px` 常驻节点/关系详情面板，并为模型创建向导补齐头部步骤指示器与双列字段表美化。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L2319–2361（Model List & Semantic Canvas）、L2611–2636（Model Wizard）。
- **文件白名单**：
  - `webapp/apps/console/src/features/model/model-manage-tab.tsx`
  - `webapp/apps/console/src/features/model/model-wizard-modal.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-model.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-model-*` 段）
- **具体改造步骤**：
  1. `ModelManageTab`：工具栏换用 `Segmented` 切换 `☰ 列表 / 🕸 语义画布`；当处于画布视图时，容器改为 Mockup **`grid-template-columns: minmax(0, 1fr) 300px`**（左编辑器浅底画布区 + 顶角四色节点图例「域 / 模型 / 维度 / 指标」；右 `300px` 详情栏：未点选节点时展示当前域模型数与关系边数概览及 `＋ 新建模型关系` 按钮，点击任意模型/维度/指标节点时在右栏展示节点类型徽标、中英文名、归属模型及快捷「进入模型详情 →」按钮）。
  2. `ModelWizardModal`：弹窗头部右侧补齐步骤胶囊指示条（新建态 `① 选择类型 → ② 数据源与基本信息 → ③ 字段角色映射`，编辑态 `① 基本信息 → ② 字段角色映射`，当前步 `.s2-badge-primary`，已完成 `.s2-badge-success`）；新建类型选择卡美化为双列大图标悬停高亮卡片。
  3. **⚠️ E2E 兼容红线**：保留 `model-directory.spec.ts` 中全部 `model-*` / `model-wizard-*` `data-testid`。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/model-directory.spec.ts
  ```
- **建议 Commit**：`feat(console): add 300px node inspector to semantic canvas and step indicator to ModelWizardModal`

---

### Task `F20`：模型详情页（头卡 + 3 子页签计数）与指标/维度列表及编辑页布局对齐
- **目标**：对齐模型详情页头卡与计数徽标，并将指标编辑页、维度编辑页统一为 Mockup `左 220px Sticky 分区导航与编辑约定卡 + 右双列卡片表单`。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L1393–1501（Metric Edit 220px left sider）、L2362–2462（Model Detail & Metric/Dimension sub-tabs）。
- **文件白名单**：
  - `webapp/apps/console/src/features/model/model-detail-page.tsx`
  - `webapp/apps/console/src/features/metric/metric-list-tab.tsx`
  - `webapp/apps/console/src/features/dimension/dimension-list-tab.tsx`
  - `webapp/apps/console/src/features/metric/metric-editor-page.tsx`
  - `webapp/apps/console/src/features/dimension/dimension-editor-page.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-metric.ts`
  - `webapp/apps/console/src/shared/i18n/zh-CN-dimension.ts`
- **具体改造步骤**：
  1. `ModelDetailPage`：头部改为与主题域同款的统一圆角头卡（浅底上栏：`←` 返回方钮 + 模型标题 + 等宽 `bizName` + 绿/黄状态胶囊 + 右侧主操作按钮；白底下栏：`指标管理`、`维度管理`、`权限管理` 三子页签，前两项附带列表总数胶囊）。
  2. `MetricListTab` & `DimensionListTab`：筛选栏独立为圆角卡片，多选勾选后浮现主色浅底上下文批量操作条，敏感度列采用语义色胶囊（核心=红/重要=橙/普通=灰）。
  3. `MetricEditorPage` & `DimensionEditorPage`：顶部换用圆角头卡（`← 返回` + 标题 + 类型/敏感度胶囊 + 右侧取消/保存按钮）；主体采用 `grid-template-columns: 220px minmax(0, 1fr)`（左栏 Sticky 分区切换卡 `基本信息 / 表达式` + `ℹ️ 编辑约定` 提示卡；右栏圆角白卡双列表单，只读字段用浅灰底 `.s2-subtle` 呈现）。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/metric-editor.spec.ts e2e/dimension-permission.spec.ts
  ```
- **建议 Commit**：`feat(console): align ModelDetailPage header and 220px sider layout on Metric/Dimension editor pages`

---

### Task `F21`：术语管理、主题域权限与模型权限页签（含行级权限只读规划卡）对齐
- **目标**：对齐术语页快速添加条与批量条，统一主题域/模型权限双列分卡视觉，并在模型权限页补充明确禁用的「行级权限（规划中）」说明卡。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L2463–2610、L2727–2758。
- **文件白名单**：
  - `webapp/apps/console/src/features/domain/term-tab.tsx`
  - `webapp/apps/console/src/features/domain/permission-tab.tsx`
  - `webapp/apps/console/src/features/model/permission-tab.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-domain.ts`
  - `webapp/apps/console/src/shared/i18n/zh-CN-model.ts`
- **具体改造步骤**：
  1. `TermTab`：顶部白卡左展示业务说明 + 搜索框，右展示紧凑三联快速添加框（术语名 / 别名 / 口径说明 + `＋ 添加术语`）；勾选行后卡片下半部展开主色浅底批量删除条。
  2. `DomainPermissionTab`：改为左右双列圆角卡（左「主题域管理权限」蓝色竖条头；右「主题域访问权限」绿色竖条头 + 右上 `Switch` `设为公开` + 开启时绿底公开横幅 / 关闭时组织与个人胶囊选择区）。
  3. `ModelPermissionTab`：上方「成员与可见范围（资源级 ACL）」按同款双列卡片美化；下方保留既有「列/行资源授权组」完整 CRUD 表格的同时，附加 Mockup 的 **「行级权限（部门自动过滤） · `规划中 · 需后端支持`」黄底只读说明折叠/侧卡**（按铁律 4：卡片内示例控件一律 `disabled` 并醒目注明“当前版本由上方资源授权组承载过滤表达式，按部门自动行级过滤规划中”，绝不伪造可点开关）。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false npx playwright test e2e/domain.spec.ts e2e/dimension-permission.spec.ts
  ```
- **建议 Commit**：`feat(console): align TermTab, DomainPermissionTab, and ModelPermissionTab two-column cards with Mockup`

---

## 9. Phase 7 — 指标市场 `/metric` 与指标探索 `/metric/detail/:id` 对齐（`F22`–`F23`）

### Task `F22`：指标市场分段筛选条与**右侧 400px Sticky 指标详情台（`metInspector`）**
- **目标**：将指标市场筛选栏升级为分段胶囊组，并补齐此前 P5 遗留未做的 **右侧 `400px` Sticky 指标详情台（`metInspector`）**。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L1217–1302、L4886–4953（`renderMetInspector`）。
- **文件白名单**：
  - `webapp/apps/console/src/features/metric/metric-market-page.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-market.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-market-*` 段）
- **具体改造步骤**：
  1. 顶栏换用 `PageHeader`：标题 + `共 N 个指标` 主色胶囊 + 副标题；右侧依次为搜索框、主题域下拉、`Segmented` 敏感度筛选（`全部敏感度 / 普通 / 重要 / 核心`）、`Segmented` 归属筛选（`全部 / 我创建的 / 我收藏的`）、`Segmented` 视图切换（`☰ 列表 / ⊞ 卡片`）。
     - **⚠️ E2E 兼容红线**：`e2e/p5-market-explore.spec.ts` 直接调用 `metric-market-sensitive-filter` 与 `metric-market-show-filter` 的 `.selectOption(...)`！因此使用 `Segmented` 渲染分段筛选的同时，必须并存同步 `<select className="s2-sr-only" data-testid="...">`；点击表格内的指标名称按钮**继续直接跳转 `/metric/detail/${row.id}`**，且右栏按钮使用独立 `metric-inspector-*` 前缀避免与左表行按钮 `data-testid` 重复！
  2. 主体升级为 `grid-template-columns: minmax(0, 1fr) 400px`（`<1280px` 上下排列）：
     - 左栏：表格或卡片网格 + 分页条；点击表格行空白处（或卡片上的「预览详情」按钮）更新 `inspectedId`（默认选中当前页首行）。
     - 右栏 `400px` Sticky **指标详情台 `data-testid="metric-market-inspector"`**：头部展示 `指标详情` 主色标签 + 指标名 + `#id`；内容区展示业务口径描述、敏感度与发布状态双胶囊、2 列元信息网格（英文名 `bizName`、定义类型、所属主题域/模型、分类标签、创建人、更新时间）、等宽表达式预览，以及底栏快捷操作（「探索指标 →」主按钮、「编辑口径」）。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-market-explore.spec.ts
  ```
- **建议 Commit**：`feat(console): add segmented filters and 400px sticky MetricInspector panel to MetricMarketPage`

---

### Task `F23`：指标探索页 `/metric/detail/:id` 四段式与趋势图/明细表双栏对齐
- **目标**：对齐 Mockup §2.7b 的顶栏卡、4 列定义信息卡、胶囊下钻条件卡及「左趋势图 + 右 400px 查询结果表」双栏布局。
- **前置依赖**：`F02`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L1303–1392。
- **文件白名单**：
  - `webapp/apps/console/src/features/metric/metric-explore-page.tsx`
  - `webapp/apps/console/src/features/metric/trend-chart.tsx`
  - `webapp/apps/console/src/shared/i18n/zh-CN-market.ts`
  - `webapp/apps/console/src/styles/global.css`（仅 `.s2-explore-*` 段）
- **具体改造步骤**：
  1. 顶栏圆角卡：左放 `← 返回列表页`、指标标题、敏感度/类型/发布状态胶囊组与收藏星标按钮；右放有管理权时的「下钻配置」「编辑」及主操作「查询」「下载」按钮。
  2. 定义信息圆角卡（常驻可折叠或与探索工作区清晰分卡，保留既有 Tab/字段 `data-testid` 兼容 `e2e/p5-market-explore.spec.ts`！）：采用 `4 列` 紧凑定义网格展示中文名、英文名、别名、分类、所属模型、定义类型、数据格式化、创建人/更新时间、表达式与度量列表。
  3. 查询条件圆角卡：日期区间选择 + 胶囊式可点击维度下钻标签（激活态 `.s2-selected`）+ 维度筛选条件组。（**严禁**渲染 Mockup 的“查询条件仅改写演示数据”提示条！）
  4. 结果区改为 `grid-template-columns: minmax(0, 1fr) 400px` 双栏（`<1280px` 单列）：左侧圆角卡渲染 `TrendChart`（优化网格线、圆点与主题色渐变填充），右侧 `400px` Sticky 圆角卡渲染「查询结果」滚动明细表（`max-height: 420px`，固定表头）。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-market-explore.spec.ts
  ```
- **建议 Commit**：`feat(console): align MetricExplorePage 4-column definition card and chart/table split layout with Mockup`

---

## 10. Phase 8 — Chat / Copilot 方案 B 宽屏工作台与内嵌调试对齐（`F24`–`F25`）

### Task `F24`：Copilot 渐变悬浮球、方案 B 宽屏模态框、两栏合一侧边栏与居中悬浮输入坞
- **目标**：将 Copilot 与 `/chat` 升级为 Mockup §3.5 方案 B 视觉：渐变悬浮球、宽屏模态框、合并「助理切换 + 历史搜索列表」的 `276px` 可折叠左栏、单行顶栏及底部居中 `860px` 悬浮输入坞。
- **前置依赖**：`F01`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L142–157（`.s2-copilot-fab`）、L2858–2959（Copilot Chat Shell）。
- **文件白名单**：
  - `webapp/packages/chat-ui/src/copilot.tsx`
  - `webapp/packages/chat-ui/src/chat.tsx`
  - `webapp/packages/chat-ui/src/components/conversation.tsx`
  - `webapp/packages/chat-ui/src/components/footer.tsx`
  - `webapp/packages/chat-ui/src/chat.css`
  - `webapp/apps/console/src/features/shell/app-shell.tsx`（仅透传 `onConfigureAgent={(id) => navigate('/agent/' + id)}` 回调）
- **具体改造步骤**：
  1. 悬浮球 `.cu-copilot-fab`：对齐 `54×54` 青绿→玫红线性渐变圆球、白边与 hover 微抬升光晕，内嵌 Mockup 机器人 SVG 图标。
  2. Copilot 模态窗口尺寸升级为居中宽屏工作台：`width: min(1320px, calc(100vw - 104px)); height: min(840px, calc(100vh - 104px))`（窄屏 `<640px` 全屏）。
     - **⚠️ E2E 兼容红线（极重要）**：`e2e/p6-4-copilot.spec.ts:89` 执行 `page.locator('.cu-copilot-mask').click({ position: { x: 40, y: 40 } })` 测试遮罩点击关闭！因此桌面端窗口四周必须保留 `≥ 52px` 遮罩边距（即 `calc(100vw - 104px)` / `calc(100vh - 104px)`），确保 `(40, 40)` 落在 `.cu-copilot-mask` 上而非对话框内部！同时 100% 保留 `copilot-fab`、`copilot-popover`、`copilot-open-page`、`copilot-close` 四个 `data-testid`。
  3. **统一可折叠左侧栏（`276px`）**：合并原分离的助理列与历史列（窄屏为带遮罩滑出抽屉）：顶部品牌头 + 全宽主按钮 `＋ 新建对话`；中部紧凑「智能助理」点选列表（单助理模式如 `AgentChatTestModal` 时自动隐藏助理切换区！）；下部「历史对话」增加本地标题搜索框 + 会话列表。
  4. **单行顶栏 + 居中悬浮输入坞**：顶栏左放 `☰` 侧栏折叠钮 + 当前助理图标与名称 + `N 个数据集` 胶囊，右放 `精简模式` 开关 +（有回调时）`⚙ 配置此助理` 按钮 + `↗` 新页打开（`copilot-open-page`）+ `ESC` 键帽提示 + `✕` 关闭（`copilot-close`）；底部输入区升级为 `max-width: 860px` 居中 `rounded-2xl` 悬浮投影卡（含 `Enter 发送 · Shift+Enter 换行` 提示与圆角发送主按钮）。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false run size && pnpm --config.verify-deps-before-run=false npx playwright test e2e/p6-chat.spec.ts e2e/p6-4-copilot.spec.ts
  ```
- **建议 Commit**：`feat(chat-ui): upgrade Copilot and Chat to Mockup wide workspace, unified sidebar, and floating input dock`

---

### Task `F25`：内嵌全链路流水线调试视图（「与对话并排」对照栏 + 窄屏主从切换 + 场景直跳）
- **目标**：对齐 Mockup §3.5 Mode 2，在同一窗口内嵌展示全链路调试工作台，支持「⊞ 与对话并排」对照当前回答及窄屏 `执行树 / 节点详情` 切换。
- **前置依赖**：`F24`
- **Mockup 锚点**：`supersonic_redesign_mockup.html` L2960–3095。
- **文件白名单**：
  - `webapp/packages/chat-ui/src/components/debug-panel.tsx`
  - `webapp/packages/chat-ui/src/chat.tsx`
  - `webapp/packages/chat-ui/src/chat.css`
- **具体改造步骤**：
  1. 调试面板在 Copilot 模态或 `/chat` 容器内以 `position: absolute; inset: 0` 内嵌铺满当前聊天窗口（无第二层全屏暗色遮罩，保留 `data-testid="chat-debug-panel"`、`chat-debug-status`、`chat-debug-phase-bar`、`chat-debug-search` 全部既有选择器）。
  2. 调试顶栏：左放 `← 返回对话` + `🐞 全链路流水线调试` + 状态胶囊 + 总耗时等宽胶囊 + `N 次 LLM` 统计胶囊；右放 **`⊞ 与对话并排` 切换按钮**、刷新 `↻`、导出 `⬇ 日志`、导出 `JSON` 按钮。
  3. 开启「与对话并排」时，左侧 `34%`（`min-width: 300px, max-width: 420px`）渲染当前问答消息摘要对照栏（问题 + SQL/回答文本摘要），右侧渲染流水线瀑布比例条 + 筛选条（`全部 / 仅配置 / 仅 LLM / 异常降级` 分段按钮 + 搜索框 + `折叠全部` + `隐藏跳过` 胶囊开关）+ 执行树与节点详情双栏。
  4. `<1024px` 窄屏下自动显示 `🌲 执行树 | 🔍 节点详情` 分段切换条，点击树节点自动切入详情面板并支持 `← 节点列表` 返回。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run build && pnpm --config.verify-deps-before-run=false run size && pnpm --config.verify-deps-before-run=false npx playwright test e2e/p6-chat-debug.spec.ts e2e/p6-chat.spec.ts e2e/p6-4-copilot.spec.ts
  ```
- **建议 Commit**：`feat(chat-ui): add embedded side-by-side chat reference and responsive tree/inspector switcher to DebugPanel`

---

## 11. Phase 9 — URL 状态同步与双主题视觉总验收（`F26`–`F27`）

### Task `F26`：五大列表页搜索/筛选/视图模式 URL Search Params 无侵入同步
- **目标**：补齐 `/agent`、`/plugin`、`/metric`、`/database`、`/llm` 筛选条件与视图模式的 URL 查询参数同步（刷新与分享深链可恢复现场）。
- **前置依赖**：`F06`、`F07`、`F08`、`F11`、`F22`
- **文件白名单**：
  - 新增：`webapp/apps/console/src/shared/ui/use-url-state.ts`（及 `use-url-state.test.ts`）
  - `webapp/apps/console/src/features/agent/agent-list-page.tsx`
  - `webapp/apps/console/src/features/plugin/plugin-list-page.tsx`
  - `webapp/apps/console/src/features/metric/metric-market-page.tsx`
  - `webapp/apps/console/src/features/database/database-list-page.tsx`
  - `webapp/apps/console/src/features/llm/llm-list-page.tsx`
- **具体改造步骤**：
  1. 封装轻量 `useUrlParam(key, defaultValue)`（使用 `useSearchParams` + `{ replace: true }`，**当值等于 `defaultValue` 时从 URL 删除该参数**，保证默认进入页面时 URL 干净无尾巴，100% 兼容既有 E2E 对 `pathname + search` 的断言！）。
  2. 将上述 5 个列表页的 `view`、`status`、`type`、`sensitiveLevel`、`domainId`、`q` 等筛选状态迁移至 `useUrlParam`；补充单测验证深链初始化与重置回默认态时参数自动清除。
- **门禁命令**：
  ```bash
  cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && pnpm --config.verify-deps-before-run=false run lint && pnpm --config.verify-deps-before-run=false run test && pnpm --config.verify-deps-before-run=false run e2e
  ```
- **建议 Commit**：`feat(console): sync list filters and view modes with URL search params`

---

### Task `F27`：12 核心视图 Light / Dark 双主题 × 桌面/窄屏 Playwright 视觉与全栈总验收
- **目标**：新增独立视觉与布局回归套件 `e2e/mockup-visual.spec.ts`，完成全栈（后端 + 契约 + 前端 6 门禁 + 全量 E2E + 真机 H2 探针）收官验收。
- **前置依赖**：`B01`–`B05`、`F01`–`F26`
- **文件白名单**：
  - 新增：`webapp/apps/console/e2e/mockup-visual.spec.ts`
- **具体改造步骤**：
  1. 在 `e2e/mockup-visual.spec.ts` 中覆盖 12 个核心视图（`/login`、`/agent` 卡片+列表、`/agent/1` 横向流水线+分屏对照+记忆审核工作台、`/plugin` 双视图、`/model` 含图标树+画布右栏、`/model/dataset` 编号区块、`/metric` 右侧 `metInspector`、`/metric/detail/1` 双栏、`/database` + SQL 抽屉、`/llm` 8 列表、`/system` 浮动保存条、Copilot 宽屏 + 并排调试）：
     - 在 Light 与 Dark 双主题、`1440×900` 桌面与 `390×844` 窄屏视口下断言关键布局容器可见、**无横向页面溢出（`document.documentElement.scrollWidth <= window.innerWidth`）**、且无任何“原型演示”违禁字样。
  2. 执行全仓最终门禁总验收（后端单测 + 真机 H2 契约与冒烟探针 + 前端 `typecheck` / `lint` / `test` / 默认与 `inner` 双 `build` / `size` / `manifest` / `audit:ci` / 全量 Playwright `e2e`）。
- **门禁命令**：
  ```bash
  mvn -B -pl '!launchers/standalone' test && \
  mvn -B -pl launchers/standalone test -Dtest=OpenApiAuthConfigTest,S2DeptBudgetDemoMetricTest && \
  cd webapp/apps/console && \
  pnpm --config.verify-deps-before-run=false run typecheck && \
  pnpm --config.verify-deps-before-run=false run lint && \
  pnpm --config.verify-deps-before-run=false run test && \
  pnpm --config.verify-deps-before-run=false run build && \
  VITE_APP_TARGET=inner pnpm --config.verify-deps-before-run=false run build && \
  pnpm --config.verify-deps-before-run=false run build && \
  pnpm --config.verify-deps-before-run=false run size && \
  pnpm --config.verify-deps-before-run=false run manifest && \
  pnpm --config.verify-deps-before-run=false run e2e && \
  pnpm --dir ../.. run audit:ci
  ```
- **建议 Commit**：`test(console): add dual-theme Mockup visual alignment E2E suite`

---

## 12. 调度 `glm-5.3-flash` 的切片索引与标准派单提示词模板

全量 32 个任务已按 `AGENTS.md` 规范拆分为 `docs/plans/slices/va-*.md` 独立自包含切片包（总索引见 `docs/plans/slices/va-00-index.md`）。

> [!TIP]
> 每次向 `glm-5.3-flash` 派发任务时，**一次只派 1 个切片文件**（如 `va-b01-domain-persistence-counts.md` 或 `va-f02-ui-switch-segmented-header.md`），直接复制以下模板以锁定其上下文边界：

```text
请严格按照切片任务包 `docs/plans/slices/<填写切片文件名，如 va-f02-ui-switch-segmented-header.md>` 执行本单个切片任务。

执行要求：
1. 开工前先完整阅读该切片卡、`docs/plans/mockup-visual-alignment-plan.md` 中的「§1 八条执行铁律」以及 `webapp/apps/console/AGENTS.md`（前端任务），并只按切片卡标注的行号阅读 `docs/ui/supersonic_redesign_mockup.html` 对应片段（不要一次性通读 9000 行 HTML）。
2. 只允许修改切片卡「文件白名单」列出的文件（及必要的 i18n 字典与单测），严禁引入 Tailwind 类名、硬编码十六进制颜色、`!important` 或新 npm 依赖，严禁修改既有 `e2e/*.spec.ts` 或破坏切片卡列出的受保护选择器。
3. 完成后必须逐条运行该切片卡底部的「门禁命令」（Node >= 22.18，pnpm 带 `--config.verify-deps-before-run=false`），确认退出码为 0 后回填切片卡「状态」与「实施注记」，按建议 Commit Message 提交 1 个独立 commit，汇报改动文件与门禁结果后即停止，不要自行开始下一张切片。
```
