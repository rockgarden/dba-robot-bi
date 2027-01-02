# 跨数据集 DuckDB 联邦计算 P2 修复与 P3 实施计划

> **计划执行状态**：未实施（P2 修复项与 P3 均未开工）
>
> - **文档状态**：评审定稿 v2.0（已纳入最新代码走查修订与 §8 架构裁决；未实施）
> - **制定/修订日期**：2026-12-26 制定；2027-01-02 执行状态复核
> - **代码基线**：`webapp-refactor` @ `7c724b4de`（2027-01-02 复核；工作区另有与本计划无关的未提交下钻维度 Java 改动）
> - **当前基线指标**：首屏 JS 合计 `124.42 KB gzip`（预算 `145 KB`）；Vitest 单测 `41 文件 / 480 用例` 全绿；Playwright E2E `151 / 158`（7 条失败为行操作 MoreMenu 重构后旧 testid/点击路径未同步）
> - **范围**：P2 遗留缺陷修复与 P3「跨数据集 DuckDB 联邦计算」的契约、实现、验证和灰度方案
> - **约束**：本文为实施契约与评审定稿方案；除已说明的历史提交与驱动实测结论外，不代表下列事项已实施或已测试通过。制定时基线为 `refactor` @ `c5302d55f`
>
> **执行核对（2027-01-02）**：P3 契约、执行、流式、评测与灰度均无代码：`CROSS_DATASET_COMPUTE`、`CrossDataSetComputePlan`、`DuckDbFederationSession`、`FederatedSqlAstValidator`、`CrossDataSetComputeOrchestrator`、`CrossDataSetPostSqlCompiler`、`lock_configuration` 及 XDS-05+ 零命中。仅计划发布前已有的 P2 旧链路存在（`bdf4b5d90`，2026-12-24：`CrossDataSetSynthesisSpec`/`EntityBridge`/`FederationExecutor`/`GrainValidator`/`SqlGenerator`，`CROSS_DATASET_SYNTHESIS_ENABLE` 默认 `true`，路径固定 `CROSS_DATASET_SYNTHESIS`）；计划内 P2 修复项均未落地：`detectMissingTimeFilterHint` 仍只检查顶层 SQL、未联合 `relatedResults`，联邦结果仍经 `ExecutionFeedbackCorrector`，`executeSubQuestionGroups` 顶层 `saveQueryResult` 未补 `finally markQuerySaved`，`STREAM_CACHE` 写库竞态仍在，无 `DuckDbFederationSession` 及 DECIMAL/HUGEINT/TIMESTAMP 保真，PG CTE 分支保留，粒度仍用正则、3+ 表锚点未改、AST 校验未引入，前端拆解摘要轮询未接。另：计划 Phase 1A/5 指向的旧 `chat-sdk` 目标文件已随 P7 删除，实施前需按新 `chat-ui`/`console` 重新定稿。

### v1.0 → v2.0 评审定稿修订摘要

1. **锁死两段式（`/parse` → `/executeDecomposed`）职责边界（P0）**：源侧自治预聚合 S2SQL 生成、`@S2DataPermission` 翻译与 `GROUP BY` 结构校验必须在 `/parse` 阶段完成并持久化为标准 `SubQuestionGroup` + `SemanticParseInfo`（保持前端与 `run_eval.py` 现有协议零改动）；`/executeDecomposed` 只做并发物理执行、对齐收敛、DuckDB `Post-SQL` 与流式解读，杜绝二次 Text2SQL 调用。
2. **补齐解读规则层联邦兼容（P0）**：修复 `DataInterpretHelper.detectMissingTimeFilterHint` 仅扫无 `WHERE` 的顶层 `Post-SQL` 导致所有带时间约束的跨库题被误判 `STATUS: MISMATCH`（前端默认折叠隐藏主表）的问题，改为联合检查 `relatedResults[*].querySql`，且联邦结果跳过单表 `ExecutionFeedbackCorrector`。
3. **闭合顶层流式解读前后端与评测链路（P0）**：前端 `ChatItem` 抽出公共 `startSummaryPolling` 供单表 `onExecute` 与拆解 `executeDecomposed` 共用；后端 `executeSubQuestionGroups` 补齐 `finally { DataInterpretProcessor.markQuerySaved(queryId); }`，并修复 `STREAM_CACHE` 在 `persistStreamingOutcome` 写库完成前被轮询抢先驱逐的竞态；`run_eval.py` 同步识别 `CROSS_DATASET_COMPUTE`。
4. **独立 `DuckDbFederationSession` 并固化 `duckdb_jdbc:0.10.0` / `jsqlparser:4.9` 实测事实（P1）**：不接入存在 `Types.DECIMAL(3)` / `Types.TIMESTAMP_WITH_TIMEZONE(2014)` 静默吞行缺陷的 `DuckDbSource`；固化 `SET lock_configuration = true`、`LocalDate -> java.sql.Date` 绑定、`HUGEINT` 数值列识别，以及 AST 白名单自定义 `FromItemVisitor` 显式拦截 `TableFunction`（弥补 `TablesNamesFinder` 返回 `[]` 的盲区）。
5. **修正多轮追问靶点、预聚合归一化分层与前端历史回放细节（P1/P2）**：多轮改写 `NL2SQLParser.doRewriteMultiTurnIfNeeded` 实际读 `s2_chat_parse` 而非 `ChatContext`（禁止写 `dataSetId=null` 合成上下文）；源库只按 `GROUP BY raw_key` 预聚合，L1+L2 统一在 DuckDB 二次收敛，对 `COUNT DISTINCT` 采取「同源单射放行（保住 `XDS-02`）、同源碰撞回退」；修复前端 `initChatItem` 历史回放 `parseInfo=undefined` 丢 `queryId` 问题，并与 `webapp-refactor-plan.md` v3.1 对齐抽出纯 TS 联邦协议辅助模块；§8 五项设计决策全部锁定。

---

## 0. 执行摘要

P2 已有的规划、实体对齐、粒度分析、受管 SQL 生成和 DuckDB 执行能力是 P3 的起点，但 P2 的**编排方式和结果展示仍以 `CROSS_DATASET_SYNTHESIS` 为唯一形态**，不能原样扩展成 P3：

- P2 现流程先并发执行各数据集子查询，再在 JVM 侧做实体对齐和粒度判断，最后由 LLM 生成一条自由 `Post-SQL`。P3 要求在 `/parse` 阶段先把对齐键、度量和该库自己的预聚合写入 `CROSS_DATASET_COMPUTE` 计划并产出各源受控 S2SQL→物理 SQL，各物理库在 `/executeDecomposed` 阶段只返回按原始对齐键收敛的小结果表。
- P2 使用 `CrossDataSetFederationExecutor` 的内部私有连接管理；现有 `DuckDbSource` 既是默认关闭（`s2.accelerator.duckDb.enable=false`）的全局加速连接池，其 `buildResult` 又未处理 `Types.DECIMAL` 与 `Types.TIMESTAMP_WITH_TIMEZONE` 且会在异常时静默吞掉全部结果行。**P2 与 P3 统一收口到独立无状态的请求级会话 `DuckDbFederationSession`（`AutoCloseable`），绝不读写全局 `DuckDbSource` 连接池或复用其结果映射**。
- P2 顶层解读是同步完成的；P3 要求主表先返回，只对顶层结果做一次流式综合解读。展示层与后端流式缓存必须提前闭合 `executeDecomposed` 轮询、`markQuerySaved` 门闩和落库后驱逐时序，不能只为旧同步模式写临时页面。
- P2 的 1:N/M:N 粒度告警与 SQL 生成器是在对已取得的数据做事后判断。P3 要支持转化率、ROI 和排名，防护必须前移到**各数据集自治预聚合计划 + DuckDB 二次规范键收敛 + 确定性 `Post-SQL` 编译**，事后告警只作兜底校验。

按「P2/P3 共用底座修复 → P3 新规划与两段式预聚合执行 → 确定性联邦计算 → 流式解读与灰度」推进。P2 旧链路保留只读兼容与回退，不再加厚；PG CTE 下推彻底退出联邦引擎选项；不在本轮处理内网测试凭据问题。

## 1. 基线核对与范围

### 1.1 最新代码基线

| 项目 | 当前事实（`HEAD: c5302d55f`） | 对本计划的影响 |
|---|---|---|
| P2 主体 | `bdf4b5d90` 已提交 `CROSS_DATASET_SYNTHESIS` 相关代码；`14afb8a81` 又加固了需求状态和前端拆解提示 | P2 不是待提交工作区，后续修复必须是新的、可独立回滚的提交 |
| P1-3 指标串写 | `0d25fc0a1` 已修复 `getMetric(modelId, bizName)` 精确匹配，并在 Demo 中定向修复已知污染；已有新增单测 | 不再列为待修复项，保留现有行为回归即可 |
| P3 新模式/编排 | 当前代码没有 `CROSS_DATASET_COMPUTE` 规划类型或对应结果构造；Web 端与 `run_eval.py` 均以 `subQuestionGroups.length > 0` 触发 `executeDecomposed` | P3 是新增链路，但其 `/parse` 输出必须兼容 `SubQuestionGroup` + `SemanticParseInfo` 持久化契约 |
| DuckDB 0.10.0 实测 | 每次 `DriverManager.getConnection("jdbc:duckdb:")` 内存 Catalog 完全隔离；`SET lock_configuration = true` 原生支持；`ps.setObject(idx, LocalDate)` 不支持（须转 `java.sql.Date`）；`SUM(BIGINT)` 返回 `HUGEINT(2000)`；而 `DuckDbSource.buildResult` 遇 `Types.DECIMAL(3)` / `2014` 会抛错并静默返回 0 行 | 新建独立 `DuckDbFederationSession`，禁止复用 `DuckDbSource.query/buildResult`，在会话层一次性固化沙箱锁定与类型绑定规范 |
| P2 遗留问题 | Web 只展示子表且历史回放 `initChatItem` 丢 `queryId`、`DataInterpretHelper` 对带时间跨库题误判 `MISMATCH` 隐藏主表、`TablesNamesFinder` 漏检 `TableFunction` 且现有正则误判 `EXTRACT(... FROM ...)`、`AUTO` 与 PG 下推说明不符、粒度告警漏报、数值/日期退化为 DOUBLE/VARCHAR、3+ 表锚点池与失败缓存问题 | 全部在 Phase 1 共用底座解决，避免把旧漏洞带入 P3 |
| 前端重构协同 | `c5302d55f` 已定稿 `docs/plans/webapp-refactor-plan.md` v3.1：旧 `supersonic-fe` 与 `chat-sdk` 进入维护冻结（仅接 P0 修复），P6 将新建 React 19 内部包 `chat-ui` | Phase 1A 修复旧 `chat-sdk` 属准入的 P0 修复，须把联邦判定、主/子表拆分、流式合并、CSV 提取抽成零 UI 依赖纯 TS 工具模块，供未来 `chat-ui` 直接对齐契约 |
| 凭据 | 公司内网测试用途，已明确不关注 | 从修复清单、阻断项和验收范围中完全移除 |

### 1.2 本次要交付的用户能力

1. 用户提出跨 2～3 个数据集的对比、转化率、ROI、差值/比值、联合排名等分析问题时，规划器在 `/parse` 阶段产出可验证的 `CROSS_DATASET_COMPUTE` 计划及各数据集按真实对齐键预聚合的子查询解析。
2. `/executeDecomposed` 阶段各数据集在自身物理库内并行执行已注入过滤条件与行级权限（RLS）的预聚合 SQL；只把按键收敛后的低基数结果写入请求隔离的 DuckDB 内存表，并按合并策略完成同源规范键唯一化。
3. DuckDB 内优先通过确定性编译执行关联、四则运算和排名等 `Post-SQL`，返回一张带业务列名、单位、格式和来源解释的综合结果表。
4. 表格产生后先返回首屏，只对顶层综合结果启动一次流式综合解读，前端在拆解链路复用统一轮询机制增量接收内容；原始子表只作折叠溯源。
5. 普通查询、单数据集查询、普通拆解、依赖子问题、普通导出和原有失败语义不回归。

### 1.3 明确不做

- **不处理 P0-2 凭据问题**：不改模型默认配置、不轮换密钥、不迁移环境变量、不清理 Git 历史。
- **不修复或继续优化 PG CTE 下推**：P2/P3 统一用请求级 DuckDB 内存联邦；按 Phase 1B 收敛现有配置项与系统设置候选值，不保留半可用且二次扫库的 PG CTE 路径。
- **不改变普通查询的规划行为**：没有 `CROSS_DATASET_COMPUTE` 计划或新开关关闭时不进入新联邦链路；普通 `SINGLE_STEP`、`MULTI_STEP`、拒答、澄清及依赖执行保持原语义。
- **不修改共享 `ReadOnlySqlValidator` 公共语义、全局指标接口、全局 `DuckDbSource` 加速池或 `DecompositionResults` 的普通子问题收集逻辑**；**不向 `ChatContext` 写入 `dataSetId == null` 的合成 `SemanticParseInfo`**。
- **不做新的数据库表结构迁移**：计划对象以独立版本化字段存放在 `SemanticParseInfo.properties["crossDataSetComputePlan"]`，与旧 `crossDataSetSynthesisSpec` 严格隔离。
- **不把非聚合明细级跨库 JOIN 作为 P3 第一版能力**：先支持按对齐键聚合后的关联分析，无法保证粒度的计划显式回退，不输出看似成功的假数。
- **不增加逐子表解读**：综合结果只有一次顶层解读；子表 `skipDataInterpret=true`。

## 2. 目标架构与不变条件

### 2.1 目标链路（严格对齐 `/parse` → `/executeDecomposed` 两段式协议）

```mermaid
flowchart TD
    subgraph S1["阶段一：POST /api/chat/query/parse"]
        Q["用户问题"] --> P0["QueryPlanner: 授权、覆盖、候选与跨库计算判定"]
        P0 -->|"不具备条件/无需跨库联算"| OLD["原有单步 / 普通拆解 / 拒答 / 澄清路径不变"]
        P0 -->|"形成结构化计算计划"| PLAN["CrossDataSetComputePlan<br/>数据源步骤 + 真实对齐键 + 度量/三级合并策略 + 联合算子"]
        PLAN --> V1{"计划与预聚合结构校验<br/>键在白名单、度量归属正确、<br/>各源 S2SQL->物理 SQL 含权限/RLS 且按 raw_key GROUP BY"}
        V1 -->|"校验不通过"| DEG1["无损降级：旧 P2 兼容Spec（若可用）或普通并列 SubQuestionGroups"]
        V1 -->|"通过"| SAVE1["持久化 SubQuestionGroups + SemanticParseInfo<br/>properties 独立保存 crossDataSetComputePlan"]
    end

    subgraph S2["阶段二：POST /api/chat/query/executeDecomposed"]
        SAVE1 --> PAR["CrossDataSetComputeOrchestrator<br/>有界并发执行各源已翻译物理 SQL（0 次额外 Text2SQL 调用）"]
        PAR --> MAP["L1 确定性规整 + L2 低基数残余对齐（等价簇合并）"]
        MAP --> MERGE{"同源 raw_key -> _join_key 是否碰撞?"}
        MERGE -->|"无碰撞（1:1 单射）"| DUCK["DuckDbFederationSession（独立匿名连接 + lock_configuration）<br/>类型保真建表写入，断言每源每 _join_key 至多 1 行"]
        MERGE -->|"有碰撞：按三级合并策略"| M2{"度量可安全二次合并?"}
        M2 -->|"可合并（SUM/MIN/MAX/子分母）"| REAGG["DuckDB 内显式 GROUP BY _join_key 二次聚合"] --> DUCK
        M2 -->|"不可合并（如碰撞下的 COUNT DISTINCT）"| DEG2["保留已成功源结果，回退并列展示 + PARTIAL 告警"]
        POST["Post-SQL 确定性编译器（优先，0 LLM）<br/>或 CUSTOM_EXPR 受控生成 + AST 表/表函数白名单"] --> DUCK
        DUCK --> ROOT["唯一顶层 QueryResult（queryMode=CROSS_DATASET_COMPUTE）<br/>+ relatedResults 挂载原始子表溯源"]
        ROOT --> OUT["saveQueryResult + markQuerySaved<br/>立即返回主表，后台异步流式顶层解读（getExecuteSummary 轮询）"]
    end
```

### 2.2 两条链路的关系

- **旧 P2 链路（保留只读兼容与回退，§8 裁决 1）**：保持 `CROSS_DATASET_SYNTHESIS` 和已有 `CrossDataSetSynthesisSpec`，用于历史消息回放与 P3 计划未命中/关闭时的兼容路径。Phase 1 修复后，P2 共享新的前端展示、安全 AST 校验、`DuckDbFederationSession`、等价簇实体桥接与解读时间规则豁免，不再加厚新功能。
- **新 P3 链路**：使用 `CROSS_DATASET_COMPUTE` 与独立版本化 `CrossDataSetComputePlan`。新开关 `s2.parser.planner.cross-dataset-compute.enable` 开启且在 `/parse` 阶段产出通过校验的计划与预聚合子解析时，只执行 P3；若计划校验未通过，在 `/parse` 阶段直接退化为旧 P2（若其开关与条件满足）或普通并列子问题，**绝不在同一请求内重复解析或重复扫库执行同一批子查询**。
- **前端与评测统一判定**：前端与 `run_eval.py` 均通过统一的联邦模式集合 `{"CROSS_DATASET_SYNTHESIS", "CROSS_DATASET_COMPUTE"}` 识别顶层综合结果，禁止在多个组件中硬编码散落的字符串分支。

### 2.3 不可破坏的业务边界

1. **零侵入普通业务**：`CrossDataSetComputePlan` 只由 `QueryPlanner` 在新开关开启且命中多数据集联合计算时产生；单数据集、普通多数据集并列、闲聊、澄清、依赖子问题均不进入新编排器。
2. **权限不降级**：每个数据源的预聚合查询继续在 `/parse` 走既有 `ChatWorkflowEngine` → `SemanticLayerService.translate`（`@S2DataPermission`）并在执行期走 `SqlExecutor` → `SemanticLayerService.queryByReq`（`@S2DataPermission`），确保列级敏感度校验、时间范围与行级权限（RLS）在物理源库生效。
3. **失败不丢已有数据**：`/executeDecomposed` 期间某源失败、行数超限、同源非可加键碰撞、DuckDB 执行失败时，绝不抛异常吞掉已成功的子表结果；统一退回并列多子结果并标 `PARTIAL` 与明确 `decompositionWarning`。
4. **严控模型调用次数**：普通路径调用次数不变；P3 在 `/executeDecomposed` 阶段 **0 次源侧 Text2SQL 调用**，首批标准联合计算 **0 次 `Post-SQL` LLM 调用**（确定性编译），仅低基数残余对齐最多 1 次百 token L2 确认（带作用域缓存）与顶层 1 次流式综合解读。
5. **结果只解读一次**：子查询全部 `skipDataInterpret=true`，仅顶层最终结果触发 1 次 `DataInterpretProcessor`。
6. **先保真值再谈速度**：无法确认对齐键、度量归属或发生不可合并键碰撞时宁可退回并列结果，也不做猜测式 `JOIN` 或把 `AVG` / `COUNT DISTINCT` 强行二次 `SUM`。

## 3. 核心数据与执行契约

### 3.1 `QueryPlan`、计算计划 DTO 与两段式契约

在 `chat/api/.../QueryPlan.java` 增加可选的 `PlanType.CROSS_DATASET_COMPUTE`，并在 `headless/api` 新增独立版本化 DTO `CrossDataSetComputePlan`（与 `CrossDataSetSynthesisSpec` 并存，绝不混用反序列化）。

#### 两段式接口契约（必守）

- **`/parse` 阶段**：`NL2SQLParser.parse` 同时处理 `MULTI_STEP` 与 `CROSS_DATASET_COMPUTE`。对 `CROSS_DATASET_COMPUTE`，按计划中的每个数据源步骤生成受控重写子问题并调用 `parseSubQuestions` 并发产出 `SemanticParseInfo`（含已翻译的 `querySQL`），校验每步 SQL 确实输出对齐键并具备外层按对齐键聚合结构；通过后组装标准 `ChatParseResp.subQuestionGroups`（确保前端与 `run_eval.py` 原生路由到 `/executeDecomposed`），并将 `crossDataSetComputePlan` 独立写入 `ChatParseResp` 及 `SemanticParseInfo.properties["crossDataSetComputePlan"]`。
- **`/executeDecomposed` 阶段**：从持久化 `properties` 优先恢复 `CrossDataSetComputePlan`（若存在且版本受支持，则忽略同条记录上的旧 Spec，走 `CrossDataSetComputeOrchestrator`），并发执行已翻译好的源侧查询，不再触发任何 S2SQL 生成。

#### `CrossDataSetComputePlan` 必备结构

| 字段组 | 契约要求 |
|---|---|
| `version` | 整数版本号（初版 `1`），未知版本拒绝并安全回退旧逻辑 |
| 原问题与目标 | 保存用户原话 `originalQuestion` 与结构化计算目标，不丢失时间/筛选语义 |
| 数据源步骤 `steps` | 稳定 `stepId`、`subQuestionId`、`tableAlias`（`t_1..t_k`）、`dataSetId`、`dataSetName`、限定子问题文本 |
| 对齐键 `joinKeys` | 每步真实维度 `bizName` / `name`、标准化逻辑键名、`entityCategory`、值类型 |
| 聚合输出与三级合并策略 | 输出列内部标识 `bizName`、显示名 `name`、来源指标、单位 `unit`、源侧聚合方式及**同源多键碰撞时的合并策略**（见下表） |
| 联合算子 `joinSpec` & `projections` | 关联键配对与连接类型（默认 `FULL OUTER JOIN` + `COALESCE` 对齐键展示）；派生四则/比值/差值/转化率/ROI AST 节点仅引用已声明步骤输出列（或显式标记 `CUSTOM_EXPR` 兜底） |
| 排序与排名 `orderBy` / `ranking` | 明确排序列、升降序、`NULLS LAST/FIRST` 及排名函数（精确区分 `ROW_NUMBER` / `RANK` / `DENSE_RANK`）与 `LIMIT` |

#### 三级度量可合并白名单（§8 裁决 3，已锁定）

| 等级 | 覆盖度量类型 | 源库预聚合输出 | 同源多 `raw_key` 归一化碰撞时的 DuckDB 处理 |
|---|---|---|---|
| **Tier 1：无条件可二次合并** | `SUM`、`COUNT`、`MIN`、`MAX` | 按 `raw_key` 输出 `SUM/COUNT/MIN/MAX` | 在 DuckDB 内按 `"_join_key"` 自动执行对应 `SUM`（`COUNT` 二次汇总用 `SUM`）/`MIN`/`MAX` 收敛至每键 1 行 |
| **Tier 2：拆分子分母可二次合并** | 均值 `AVG`、比率、转化率、ROI、客单价/人均等派生比值 | 源库拆解输出可加分子 `SUM(num)` 与分母 `SUM(den)` / `COUNT(den)`（拒绝把单源算完的比率直接送入二次平均） | DuckDB 内先按 `"_join_key"` 分别 `SUM(num)`、`SUM(den)` 收敛，再在 `Post-SQL` 执行 `CAST(num AS DOUBLE PRECISION) / NULLIF(den, 0)` |
| **Tier 3：单射放行、碰撞回退** | `COUNT(DISTINCT ...)`（如 UV/去重用户数）、分位数等非可加度量 | 源库按 `raw_key` 输出精确 `COUNT(DISTINCT ...)` | 若 L1+L2 归一化后**该源内部** `raw_key -> _join_key` 为 1:1 单射（无同源多键合并，如 `XDS-02` 的 `'HR' -> '人力资源部'`），数学真值 100% 精确，直接放行；**一旦该源内部出现 ≥2 个 `raw_key` 归并到同一 `_join_key`，严禁相加，立即回退并列展示并告警** |

计划强校验规则：
- 至少包含 2 个**不同且当前 Agent 授权**的 `dataSetId`；每步对齐键必须真实存在于该 `DataSetSchema` 维度白名单中。
- 对齐键必须共享同一语义实体类别/时间粒度或用户显式指定的可映射维度；「公司利润 vs 歌手流派」类无共享键问题继续在门禁层判 `OUT_OF_SCOPE` 拒答。
- 所有基础度量必须唯一归属到单一步骤的数据集，严禁在单步子问题中虚构跨库指标。

### 3.2 自治预聚合与值对齐的先后关系

1. **源库预聚合保持纯净方言兼容**：**不向源侧 S2SQL 的 `GROUP BY` 注入跨方言正则/CASE 字符串清洗或后缀剥离表达式**（防止破坏 Calcite 语义翻译、物理索引及 `validateFinalS2Sql` Schema 列校验）。各物理源库统一按其真实对齐维度 `GROUP BY raw_key` 完成过滤、RLS 与预聚合，返回行数收敛至该维度的原始去重基数（通常十余行至数百行），从根源消除源内明细级 M:N 扇出。
2. **统一在 DuckDB 会话内完成归一化与碰撞收敛**：
   - 源结果返回后，统一运行 `CrossDataSetEntityBridge`（L1 确定性规整 + `DimValueMaps` 双向别名 + 类别安全后缀 → L2 低基数残余确认），得到每张表 `raw_key -> canonical _join_key` 映射。
   - 检查每张源表映射后的 canonical `_join_key` 是否唯一：
     - 已唯一（1:1 单射）：直接建表写入参与跨源 `JOIN`；
     - 存在同源多行落入同一 `_join_key`：若该表所有度量均属 Tier 1 / Tier 2，则在 DuckDB 内生成确定性预收敛视图/表 `GROUP BY "_join_key"` 按声明策略二次聚合；若含 Tier 3（如 `COUNT DISTINCT`）不可合并度量，拒绝联算并退回并列结果；
     - 映射自身出现歧义冲突（同一原始值指向多个不同标准簇）时，保持未对齐或回退，绝不静默任选其一。
3. **跨表连接前硬断言**：进入最终 `Post-SQL` 的每张源表（或二次收敛表）必须满足 `totalRows == distinct(_join_key)`（每键至多 1 行）。跨源存在缺键且需保留全量实体时默认使用 `FULL OUTER JOIN` 与 `COALESCE(t_1."_join_key", t_2."_join_key", ...)`。
4. 旧 P2 链路在 Phase 1D 修复后同样共享「同源重复 `_join_key` 检测」保护，不再把同一源表的重复标准键裸暴露给 `JOIN`。

### 3.3 实体桥接（P2 与 P3 共用）

- **L1（0ms 确定性）**：空白/全半角/大小写规整、`SchemaValueMap`（`DimValueMaps`）双向字典、`DEPARTMENT` / `COMPANY` 受限安全后缀剥离（剥离后长度 `>= 2`）。
- **L2（低基数残余确认）**：仅当残余未匹配基数 `<= s2.parser.cross-dataset.bridge-l2-max-cardinality`（默认 `50`）时触发最多一次批量 LLM 等价确认；绝不凭向量相似度直接拍板等价。
- **3+ 表增量等价簇（修复 P2 锚点池缺陷）**：以并查集/等价簇（Equivalence Cluster）维护跨 2～3+ 表的实体归并，取代仅索引 `tables.get(0)` 的固定锚点池，确保只在 `t_2` 与 `t_3` 出现的同一实体（如 `t_2="市场部"`、`t_3="marketing"`）也能正确对齐；同一表内或跨表出现多簇冲突时保持隔离不误合。
- **缓存状态机**：L2 解析结果严格区分 `VALID_PAIRS`、`VALID_EMPTY`、`INVALID_FORMAT`、`CALL_FAILED` 四态；**仅 `VALID_PAIRS` 与明确的 `VALID_EMPTY`（合法空 JSON `{}`）允许写入 Caffeine 30 分钟缓存**，模型超时或非 JSON 乱码绝不缓存。缓存使用结构化不可变 Key 对象（含 `agentId`、`entityCategory`、左右 `dataSetId`、真实维度 `bizName`、排序去重值列表及配置版本），淘汰分隔符字符串拼接。

### 3.4 请求级 `DuckDbFederationSession` 与沙箱（§8 裁决 2，已结合 `0.10.0` 实测锁定）

**代码与驱动实测前提**：
- `headless/core` 中的 `DuckDbSource` 是默认关闭的全局加速池，且 `DuckDbSource.buildResult` 未处理 `Types.DECIMAL(3)` 与 `Types.TIMESTAMP_WITH_TIMEZONE(2014)`，报错后会在 `catch` 中吞掉异常静默返回 0 行。
- 实测项目内置 `duckdb_jdbc:0.10.0`：① 每次 `DriverManager.getConnection("jdbc:duckdb:")` 均创建完全隔离的私有内存数据库，关闭连接即释放全部内存；② 原生支持 `SET lock_configuration = true`，执行后任何 `SET memory_limit` / `SET enable_external_access` 均被拒绝；③ `ps.setObject(idx, java.time.LocalDate)` 会抛 `Unsupported parameter type`；④ `SUM(BIGINT)` 返回 `HUGEINT`（`sqlType = 2000` / `BigInteger`）。

**定稿方案**：
- **独立会话组件**：新增无状态的请求级会话 `DuckDbFederationSession`（实现 `AutoCloseable`），**不修改、不继承、不注入 `DuckDbSource`，严禁调用 `DuckDbSource.query/buildResult`**。P2 `CrossDataSetFederationExecutor` 与 P3 `CrossDataSetComputeOrchestrator` 共用该会话层。
- **强制沙箱初始化与配置锁定**：会话打开 `jdbc:duckdb:` 连接后立即按顺序执行：
  ```sql
  SET memory_limit = '128MB';
  SET threads = 2;
  SET enable_external_access = false;
  SET lock_configuration = true;
  ```
  任何一条执行失败立即 `conn.close()` 并抛受检异常触发优雅回退。
- **类型保真与 `0.10.0` 参数绑定契约**：
  - **高精度小数**：含 `BigDecimal`（或 `BigDecimal` 与整数混排且无 `Double/Float` NaN/Infinity）的列，按实际数据最大有效位数与标度动态推导 `DECIMAL(p, s)`（上限 `p <= 38`，超出或含浮点科学计数时显式退化为 `DOUBLE`），使用 `ps.setBigDecimal` 与 `ps.setNull(idx, Types.DECIMAL)` 绑定，杜绝金额精度丢失或静默置空；
  - **日期与时间**：仅当列全量非空值均为 `java.sql.Date` / `java.time.LocalDate` 时建为 `DATE`，**绑定时统一将 `LocalDate` 转为 `java.sql.Date.valueOf(localDate)` 调用 `ps.setDate`**（规避 `0.10.0` `setObject(LocalDate)` 异常）；全量非空值为 `Timestamp` / `LocalDateTime` / `Instant` 时建为 `TIMESTAMP` 并用 `ps.setTimestamp` 绑定；普通字符串列哪怕形如日期也保持 `VARCHAR` 不擅自改型；
  - **整数与结果集读取**：整数列建为 `BIGINT`；结果集构建 `QueryColumn` 时，除标准 JDBC 数值类型外，**必须将 `HUGEINT`（`sqlType == Types.JAVA_OBJECT` 且值为 `BigInteger` / 类型名含 `INT`）识别为 `showType = "NUMBER"`**，将 `Types.DECIMAL`、`Types.TIMESTAMP_WITH_TIMEZONE`、`LocalDate` 正常映射为 JSON 友好值，严禁吞异常返回空表。
- **资源门禁**：入库前同时检查单表最大行数（`s2.parser.cross-dataset.max-fetch-rows`，默认 `5000`）与估算内存字节上限，并设置 Statement 查询超时；超限保留源表结果并降级告警。

### 3.5 SQL AST 白名单校验与两档 `Post-SQL` 生成（§8 裁决 4，已锁定）

- **作用域感知的 AST 表与表函数白名单**：
  - 保留 `ReadOnlySqlValidator.validate(sql, "postgresql")`（基于 Druid `1.2.24`）做通用只读语句级预检（不改动其公共语义），并在联算模块新增基于 `JSqlParser 4.9` 的专用 `FederatedSqlAstValidator`。
  - **必须自定义 `SelectVisitor` / `FromItemVisitor` 递归遍历作用域**，维护当前查询块可见的 `WithItem`（CTE）名称栈，只允许引用本次会话实际加载的源表别名（`t_1..t_k`）及当前作用域内已定义的 CTE。
  - **封堵 `TablesNamesFinder` 表值函数盲区**：实测 `JSqlParser 4.9` 的 `TablesNamesFinder.findTables` 对 `FROM duckdb_tables()`、`FROM pragma_database_list()`、`FROM read_parquet(...)` 等 `TableFunction` 返回空列表 `[]`！专用校验器必须显式覆盖 `visit(TableFunction)` **默认一律拒绝所有表值函数**，并校验所有 `Table` 节点的 `schemaName == null && database == null`（拦截 `pg_catalog.*`、`information_schema.*`）；正确支持引号标识符、逗号连接 `FROM t_1, secret`、子查询嵌套、`EXTRACT(YEAR FROM col)`、`SUBSTRING(col FROM 1 FOR 3)`、`TRIM('x' FROM col)`、`IS DISTINCT FROM` 与 `::DOUBLE PRECISION`。
  - AST 解析失败、命中未知 `FromItem` 子类或未授权表源时**直接拒绝并回退**，绝不退回正则放行；`EXPLAIN` 与实际执行必须使用校验后的**同一条 SQL 字符串**，校验后禁止二次改写。
- **两档 `Post-SQL` 生成（§8 裁决 4）**：
  1. **第一档：确定性模板/AST 编译器（首批标准场景 100% 覆盖，0 LLM 调用）**——覆盖 2～3 表 `FULL OUTER / LEFT / INNER JOIN`、`COALESCE` 对齐键展示、四则运算、差值、比值、转化率、ROI（统一生成 `CAST(num AS DOUBLE PRECISION) / NULLIF(CAST(den AS DOUBLE PRECISION), 0)` 防整数截断与除零）、多列 `ORDER BY ... NULLS LAST`、`ROW_NUMBER / RANK / DENSE_RANK` 排名及 `LIMIT`。
  2. **第二档：受控 LLM 生成兜底**——仅当计划显式标记第一档无法表达的 `CUSTOM_EXPR`（或旧 P2 路径）时触发；输入严格限制为已加载表结构与计划列，经 `FederatedSqlAstValidator` + `EXPLAIN` 校验，最多允许 **1 次**带精确报错的纠偏重试，耗时计入总预算，失败即降级并列结果。
- **输出列键值强一致契约**：构造顶层 `QueryColumn` 时（显示名 `name`、内部标识 `bizName`、单位 `unit`、`showType`），`queryResults` 每行 `Map<String, Object>` 的 key **必须严格等于 `QueryColumn.bizName`**（即序列化后的前端 `column.nameEn`），同时满足前端表格渲染、CSV 导出（`item[column.nameEn]`）与后端 `DataInterpretHelper.findAllNullMetricColumns`（`row.get(column.getBizName())`）的一致取值。

### 3.6 顶层结果、解读规则兼容、流式闭环与多轮改写

- **顶层结果结构**：成功主结果设置 `queryMode = "CROSS_DATASET_COMPUTE"`，`relatedResults` 挂载各数据源原始 `QueryResult` 供折叠溯源；保留 `RequirementOutcome`、`overallStatus` 与实体对齐说明摘要。
- **解读规则层联邦适配（修复时间条件误判 `MISMATCH`）**：
  - 修改 `DataInterpretHelper.detectMissingTimeFilterHint`：当 `response.queryMode` 属于联邦模式（`CROSS_DATASET_SYNTHESIS` 或 `CROSS_DATASET_COMPUTE`）时，联合检查顶层 `Post-SQL` **以及 `response.relatedResults[*].querySql`（各源实际执行的物理 SQL）**；只要源侧 SQL 已包含对应年份/时间 `WHERE` 条件，不得误报「缺少时间 WHERE」的 `CRITICAL ... STATUS: MISMATCH` 提示（防止前端 `ExecuteItem` 将正确的联算主表折叠隐藏）。
  - `DataInterpretProcessor` 对联邦模式结果跳过单数据集 `ExecutionFeedbackCorrector.tryCorrectOnMismatch`。
- **顶层单次流式解读闭环**：
  1. 复用 `DataInterpretProcessor` 的 `STREAM_CACHE`、`interpretStreaming = true` 与 `/api/chat/query/getExecuteSummary` 接口，不另建第二套摘要服务；P2 旧路径保持同步解读不变，P3 顶层结果开启 `streamingResult = true`，主表落库后立即返回首屏。
  2. **修复后端落盘门闩与缓存驱逐竞态**：`executeSubQuestionGroups` 在调用 `saveQueryResult(saveReq, synthesized)` 时，必须在 `finally` 中调用 `DataInterpretProcessor.markQuerySaved(queryId)` 唤醒 `savedLatch`（消除 5 秒空等）；同时修改 `DataInterpretProcessor.getStreamingSnapshot(queryId)`——当流已完成但后台 `persistStreamingOutcome` **尚未写完数据库前，严禁在轮询读取时抢先从 `STREAM_CACHE` 移除状态**，统一由持久化完成点（或无需持久化分支 / TTL 过期）标记并清理，彻底消除轮询/刷新读回空摘要的窗口期。
  3. **补齐前端拆解流式轮询**：将 `ChatItem/index.tsx` 单表 `onExecute` 中的 `getExecuteSummary` 轮询提取为公共函数 `startSummaryPolling(baseData, queryId)`，在 `executeDecomposed` 返回 `interpretStreaming === true` 时同样启动轮询；增量快照只更新 `textSummary`、`interpretStatus`、`interpretRelevance`、`interpretWarning`、`interpretStreaming` 五个字段，绝不覆盖已渲染的 `queryColumns`、`queryResults`、`relatedResults`、`requirementOutcomes`。
- **多轮追问改写兼容（对齐真实源码机制）**：
  - 源码核查确认：`NL2SQLParser.doRewriteMultiTurnIfNeeded` 读取的是 `getHistoryQueries(chatId, 1)`（即 `s2_chat_query` + `s2_chat_parse` 的 `lastQuery.getParseInfos().get(0)`），**并不读取 `ChatContextService`**；而 `ChatContext` 仅供单表规则态继承使用。
  - 因此：**禁止向 `ChatContext` 写入 `dataSetId == null` 的合成 `SemanticParseInfo`**；在 `NL2SQLParser.doRewriteMultiTurnIfNeeded` 中识别上一轮 `lastQuery.getQueryResult().getQueryMode()` 属于联邦模式时，改用上一轮原始跨库问题文本 + `lastQuery.getParseInfos()` 中全部参与子问题的 `dataSetIds` 联合映射 Schema 与子查询摘要构造改写 Prompt，防止追问「只看市场部和销售部」时丢失第二个数据集。

## 4. 分阶段实施任务

各阶段单独提交、单独验收。Phase 1 各子项可独立提交；Phase 2～6 须在前序阶段契约通过单测后推进。

### Phase 0：基线、开关与特征化测试（0.5～1 个工作日）

**目标**：在最新 `HEAD (c5302d55f)` 固化现状回归与计时探针。

1. 运行并记录 `common`、`headless/core`、`headless/chat`、`headless/server`、`chat/server`、前端 `chat-sdk`（`ChatItem` / `DecompositionResults` / `ExecuteItem`）及 `evaluation/agent_eval/test_agent_eval.py` 现有测试结果。
2. 补齐特征化回归测试（锁定现状不退化）：
   - 无跨库计划时普通单数据集、普通并列拆解、拒答、澄清、依赖子问题完全不触发联邦组件；
   - 联邦失败时退回并列子结果并标 `PARTIAL` 警告；
   - 旧 `crossDataSetSynthesisSpec` 两段式 `/parse` → `/executeDecomposed` 持久化恢复；
   - 单表 `getExecuteSummary` 流式轮询及普通查询 Excel/CSV 导出行为。
3. 建立分段耗时埋点口径：`parseTotalMs`（含规划与源侧预聚合 S2SQL 翻译）、各数据源物理执行耗时（并行墙钟 vs 单源耗时）、`entityBridgeMs`、`duckDbLoadAndReaggMs`、`postSqlCompileOrGenMs`、`postSqlExecMs`、`tableReadyMs`、`interpretFirstTokenMs`、`interpretCompleteMs`。
4. 明确开关约定：Phase 2 注册 `s2.parser.planner.cross-dataset-compute.enable`（**初始默认 `"false"`**）；P2 既有 `s2.parser.planner.cross-dataset-synthesis.enable` 保持原名兼容。

**退出条件**：基线全绿记录可复现；普通路径回归集与分段计时埋点就绪。

### Phase 1：P2 正确性修复与 P2/P3 公共底座（3～5 个工作日，拆分为独立提交）

#### 1A. 通用联邦结果展示、历史回放修复与解读时间规则适配

涉及前端 [ChatItem/index.tsx](../../webapp/packages/chat-sdk/src/components/ChatItem/index.tsx)、[DecompositionResults.tsx](../../webapp/packages/chat-sdk/src/components/ChatItem/DecompositionResults.tsx)（及纯 TS 协议辅助模块）与后端 [DataInterpretHelper.java](../../chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/execute/DataInterpretHelper.java)。

- **抽出零 UI 依赖的纯 TS 协议模块**（如 `federationResultUtils.ts`，对齐 `webapp-refactor-plan.md` v3.1）：统一维护 `isFederatedQueryMode(mode)`（同时覆盖 `CROSS_DATASET_SYNTHESIS` 与 `CROSS_DATASET_COMPUTE`）、主表与折叠溯源子表提取、流式摘要快照增量合并、根表 CSV 导出列提取逻辑，供当前 `chat-sdk` 修复和后续 P6 新 `chat-ui` 直接复用同一契约。
- **前端联邦主视图**：当顶层 `data` 命中联邦模式且 `queryState === 'SUCCESS'` 时，主区域直接渲染顶层综合结果的表格/图表、业务列名、单位、总结读以及 `RequirementOutcome` / `decompositionWarning`，下方以默认折叠的「数据来源明细」面板渲染 `relatedResults`（展开复用 `ExecuteItem`）；绝不掉入只收集 `subQuestionId != null` 的 `DecompositionResults` 普通列表。普通无根拆解、部分失败降级展示保持不变。
- **修复历史回放 `queryId` 丢失**：`initChatItem` 对含 `relatedResults` 的消息会将 `parseInfo` 置为 `undefined`；联邦主视图渲染 `<ExecuteItem>`、`<SimilarQuestionItem>` 及底部 `<Tools>` 时，必须统一传入 `effectiveQueryId`（`parseInfo?.queryId || data?.queryId || questionId`）与 `data?.queryMode || parseInfo?.queryMode`，保证刷新后图表切换、点赞反馈与重跑正常。
- **导出门禁**：联邦模式下放行顶层主表 CSV 前端直出（仅导出顶层根表列与行，不含折叠子表）；Excel 导出（`/api/chat/query/export/{queryId}` 因服务端按单 `parseId` 重跑无法重建联邦结果）继续明确提示暂不支持。
- **后端解读时间规则修复**：按 3.6 节修复 `DataInterpretHelper.detectMissingTimeFilterHint`（联合检查 `relatedResults[*].querySql`）并在 `DataInterpretProcessor` 中对联邦模式跳过单表 `ExecutionFeedbackCorrector`，消除带年份/相对时间跨库题被误标 `MISMATCH` 隐藏主表的缺陷。
- **测试**：新旧联邦模式顶层渲染、历史消息 `initChatItem` 回放 `queryId` 完整、无根普通拆解不回归、带年份跨库题不被标 `MISMATCH`、CSV 仅含根表列、Excel 友好拦截、流式摘要中间态到完成态过渡。

#### 1B. 停用 PG CTE 下推并收敛系统设置选项

- 在 `CrossDataSetFederationExecutor` 中移除 `executeViaPostgresCte` 执行分支；对历史已持久化 `s2.parser.cross-dataset.execution-mode = PG_CTE_PUSHDOWN` 的环境打印一次受控降级日志并统一走请求级 DuckDB 会话，彻底杜绝物理库二次扫表。
- 在 [ParserConfig.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/parser/ParserConfig.java) 中更新 `CROSS_DATASET_EXECUTION_MODE` 参数描述，并从下拉 `candidateValues` 中移除 `PG_CTE_PUSHDOWN`，防止管理后台继续勾选已停用项。
- **测试**：显式传入 `AUTO` / `DUCKDB_MEMORY` / 历史遗留 `"PG_CTE_PUSHDOWN"` 均只走 DuckDB 会话且 0 次调用 `DatabaseService.executeSql` 二次下推。

#### 1C. `DuckDbFederationSession`、类型保真与 `FederatedSqlAstValidator`

- 按 3.4 节实现独立 `DuckDbFederationSession`（含 `memory_limit`、`threads`、`enable_external_access = false`、**`lock_configuration = true`**、动态 `DECIMAL(p,s)`、`LocalDate -> java.sql.Date` 参数绑定、`TIMESTAMP`、`HUGEINT` `showType="NUMBER"` 映射及行数/字节/超时门禁），将 P2 `CrossDataSetFederationExecutor` 切换至该会话层。
- 按 3.5 节实现基于 `JSqlParser 4.9` 作用域遍历的 `FederatedSqlAstValidator`，替换 `CrossDataSetSqlGenerator` 中的 `CTE_ALIAS_PATTERN` 与 `TABLE_REF_PATTERN` 正则。
- **测试（全部基于真实 DuckDB 0.10.0 驱动）**：
  - `lock_configuration = true` 生效后篡改 `memory_limit` / `enable_external_access` 报错、`read_csv_auto` 在 SQL 校验与引擎双层拦截、并发双会话同名表 `t_1` 互不可见；
  - `BigDecimal` 精确小数计算不退化为浮点误差、`java.time.LocalDate` 与 `java.sql.Date` 批量写入及 `DATE_TRUNC` / `EXTRACT` 正常、`SUM(BIGINT)` 产出的 `HUGEINT` 列 `showType` 为 `"NUMBER"`、混合脏字符串列安全退化为 `VARCHAR` 不静默置空；
  - AST 放行 `EXTRACT(YEAR FROM col)`、`SUBSTRING(col FROM 1 FOR 3)`、`TRIM('x' FROM col)`、`IS DISTINCT FROM`、`::DOUBLE PRECISION`、合法局部 CTE；精准拒绝 `FROM t_1, secret_table`、`FROM duckdb_tables()`、`FROM pragma_database_list()`、`FROM pg_catalog.pg_tables`、子查询遮蔽越权表及非只读语句。

#### 1D. 粒度 AST 校验与实体桥接等价簇修正

- 将 [CrossDataSetGrainValidator](../../chat/server/src/main/java/com/tencent/supersonic/chat/server/executor/cross/CrossDataSetGrainValidator.java) 改为基于 JSqlParser 查询块 AST 检查：多行基表 `t_k` 在与其他表 `JOIN` 前，是否已在单表 CTE / 派生子查询内对 `"_join_key"` 完成 `GROUP BY` 收敛（消除 `"t_1"` 子串误匹配 `"t_1_agg"` 及主查询裸连后外层 `GROUP BY` 的漏报）。
- 按 3.3 节升级 [CrossDataSetEntityBridge](../../chat/server/src/main/java/com/tencent/supersonic/chat/server/executor/cross/CrossDataSetEntityBridge.java)：改为 3+ 表并查集/等价簇增量对齐 + 四态解析结果（失败/乱码不入缓存）+ 结构化 Cache Key。
- 增加「同源多原始键归一化后碰撞」的检测与回归测试（P2 路径对安全可加列收敛或明确告警拒绝，不留重复 `_join_key` 裸 `JOIN`）。

**Phase 1 退出条件**：P2 所有已知展示、时间规则误杀、表函数漏检、精度退化、3+ 表对齐与粒度漏报缺陷全部修复且单测全绿；普通查询零行为差异。

### Phase 2：`CROSS_DATASET_COMPUTE` 计划契约与 `/parse` 阶段预聚合生成（3～4 个工作日）

**目标**：在 `/parse` 阶段一次性产出经过 Schema 白名单与聚合结构验证的 `CrossDataSetComputePlan` 及各源预聚合 `SemanticParseInfo`。

1. **规划门禁与结构化产出**：在 `QueryPlanner` 已授权高分候选（`>= 2` 个不同数据集）与可对齐维度门禁通过后，仅当 `s2.parser.planner.cross-dataset-compute.enable=true` 且问题需要跨库聚合联算（对比/差值/比值/转化率/ROI/联合排名）时产出 `CrossDataSetComputePlan (version=1)`。普通并列提问（「分别查询 A 和 B」）保持原有 `MULTI_STEP` 并列拆解。
2. **独立计划校验器 `CrossDataSetComputePlanValidator`**：校验数据集授权、真实对齐键存在于对应 `DataSetSchema`、实体类别一致、度量归属不跨库冒名、Tier 1/2/3 合并策略合法（均值/比率类必须拆为可加分子/分母步骤输出，不得直接请求二次平均）、联合表达式仅引用已声明列、排序/排名参数完整、未知版本/算子拒绝。
3. **`/parse` 阶段同步生成并校验各源预聚合 SQL**：在 `NL2SQLParser` 中将计划步骤转为带明确对齐键分组要求的子问题，复用 `parseSubQuestions` 并发完成 S2SQL 生成、语义修正与 `@S2DataPermission` 物理 SQL 翻译；对产出的每条源 SQL 做只读与结构校验（投影必含对齐键，且具备按对齐键收敛的分组聚合结构）。任一步骤不满足结构要求时，在 `/parse` 阶段即安全退化为旧 P2 或普通并列 `SubQuestionGroups`。
4. **两段式持久化与恢复**：在 `ChatParseResp` 与 `SemanticParseInfo.properties["crossDataSetComputePlan"]` 独立保存版本化计划（与 `crossDataSetSynthesisSpec` 互不覆盖），并在 `ChatQueryServiceImpl.executeDecomposed` 中按优先级恢复。
5. **测试**：计划校验正反例单测（无共享键拒连、越权数据集、跨库冒名指标、Tier 2 拆分子分母、Tier 3 `COUNT DISTINCT` 标记、普通并列不误触）、真实 `/parse` → `/executeDecomposed` 两段式序列化恢复测试、`QueryPlannerTest` 全量既有回归。

**退出条件**：所有进入 `executeDecomposed` 的 P3 请求均已具备合法的 `CrossDataSetComputePlan` 和已翻译的源侧预聚合 SQL；开关关闭时 100% 走原路径。

### Phase 3：数据源有界并发执行与 DuckDB 二次收敛（4～6 个工作日）

**目标**：在 `/executeDecomposed` 中由独立编排器高效拿回各源按键收敛结果，并在进入跨表 `JOIN` 前完成实体对齐与同源键唯一化。

1. **独立编排器 `CrossDataSetComputeOrchestrator`**：从 `ChatQueryServiceImpl` 抽离，只通过清晰接口被 `executeSubQuestionGroups` 调用。复用 `s2.parser.subquestion.max-concurrency` 信号量有界并发执行各源已翻译查询（走既有 `SqlExecutor` / `SemanticLayerService.queryByReq`，**0 次额外 Text2SQL 调用**，完整保留源库查询缓存与 `@S2DataPermission` 行列权限拦截）。
2. **单源异常收敛与溯源保留**：每源独立超时与异常捕获；原始 `QueryResult` 原样保留用于挂载 `relatedResults` 溯源；任一必需源失败或超 `max-fetch-rows` 时不抛异常，直接退回已成功子表并列展示（`PARTIAL` + 明确原因）。
3. **L1+L2 实体对齐与同源碰撞二次收敛**：
   - 调用 Phase 1D 升级后的 `CrossDataSetEntityBridge` 获取各表 `raw_key -> _join_key` 映射；
   - 通过 `DuckDbFederationSession` 写入原始收敛表后，检查各表 `_join_key` 唯一性：
     - 无碰撞（`totalRows == distinct(_join_key)`）：直接作为关联输入（含 Tier 3 `COUNT DISTINCT` 单射放行，确保 `XDS-02` 等 UV 场景 100% 精确通过）；
     - 有碰撞：若全部度量属 Tier 1 / Tier 2，由编译器自动在 DuckDB 内执行 `SELECT "_join_key", SUM(...) ... GROUP BY "_join_key"` 生成唯一键视图；若包含 Tier 3 不可合并度量，立即中止联算并退回并列结果 + 告警。
4. **测试**：双源/三源跨异构库（真实 DuckDB + PostgreSQL + MySQL/H2 本地可复现夹具）并发预聚合与 RLS 权限生效测试；同源大小写/别名碰撞下 Tier 1/2 二次聚合精确对账；同源碰撞下 `COUNT DISTINCT` 安全拒绝回退；单射异名下 `COUNT DISTINCT`（`XDS-02` 模型）精确放行；单源超时/失败优雅降级测试。

**退出条件**：任何进入 Phase 4 跨源 `JOIN` 的 DuckDB 表 100% 满足每源每个 `_join_key` 至多一行，且零额外源库全表重扫。

### Phase 4：DuckDB 确定性 `Post-SQL` 联邦计算与结果封装（4～5 个工作日）

1. **确定性 `Post-SQL` 编译器 `CrossDataSetPostSqlCompiler`（主力路径，0 LLM）**：将 `CrossDataSetComputePlan` 编译为标准 DuckDB/PG SQL——支持 2～3 表 `FULL OUTER / LEFT / INNER JOIN`、`COALESCE` 主键列、加减乘除/差值/比值/转化率/ROI（统一浮点转换 + `NULLIF(den, 0)`）、`ROUND` 保留计算精度、多列 `ORDER BY ... NULLS LAST`、`ROW_NUMBER / RANK / DENSE_RANK` 窗口排名及 `LIMIT`。
2. **受控生成兜底（仅 `CUSTOM_EXPR`）**：仅在计划包含编译器未覆盖的显式 `CUSTOM_EXPR` 时调用受控生成器，强制经 `FederatedSqlAstValidator` + `EXPLAIN` 校验，最多 1 次语法/列名报错重试。
3. **标准 `QueryResult` 与列键一致性封装**：产出 `queryMode = "CROSS_DATASET_COMPUTE"` 的顶层 `QueryResult`，填充业务列名 `name`、内部标识 `bizName`、指标 `unit`、`showType`、`textResult`、`relatedResults`、`RequirementOutcome` 及 `PipelineTrace` 结构化诊断字段；**强制断言每行 Map key 与 `QueryColumn.bizName` 完全一致**。
4. **评测器同步适配**：更新 [run_eval.py](../../evaluation/agent_eval/run_eval.py) 与 [test_agent_eval.py](../../evaluation/agent_eval/test_agent_eval.py)，将联邦顶层模式判断扩展为 `{"CROSS_DATASET_SYNTHESIS", "CROSS_DATASET_COMPUTE"}`，仅对顶层主表做行数与 GT 对账，不重复计入 `relatedResults`。
5. **测试**：2～3 数据集比值、差值、转化率、ROI、并列排名（`RANK` vs `DENSE_RANK`）、缺键保留（`FULL OUTER JOIN`）、零分母返回 `NULL`、`BigDecimal` 金额精度、列名 `bizName/nameEn` 与前端 CSV 导出对齐、`run_eval.py` 新模式单测全绿。

**退出条件**：P3 顶层结果表与独立数学真值 100% 对账一致；所有标准场景 `Post-SQL` 阶段 LLM 调用次数为 `0`。

### Phase 5：顶层单次流式综合解读与多轮追问兼容（3～4 个工作日）

1. **后端流式触发与门闩/缓存竞态修复**：
   - P3 顶层结果调用 `DataInterpretProcessor` 时启用 `streamingResult = true`，主表持久化后立即返回接口响应；
   - 在 `ChatQueryServiceImpl.executeSubQuestionGroups` 保存顶层联邦结果的 `finally` 块补齐 `DataInterpretProcessor.markQuerySaved(queryId)`；
   - 修复 `DataInterpretProcessor` 缓存驱逐时序：仅在 `persistStreamingOutcome` 完成数据库更新后（或无需持久化时）才从 `STREAM_CACHE` 移除条目，确保并发轮询与页面刷新在任何时刻都能拿到一致摘要，且同一 `queryId` 顶层解读幂等只触发 1 次。
2. **前端拆解流式轮询接入**：在 [ChatItem/index.tsx](../../webapp/packages/chat-sdk/src/components/ChatItem/index.tsx) 抽出公共 `startSummaryPolling(baseData, queryId)`，在 `executeDecomposed` 返回 `interpretStreaming === true` 时自动轮询 `getExecuteSummary`，复用 Phase 1A 纯函数增量合并摘要状态，不抖动主表与折叠溯源区，组件卸载/重跑时清理定时器。
3. **多轮追问改写适配**：按 3.6 节修改 [NL2SQLParser.java](../../chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/NL2SQLParser.java) 的 `doRewriteMultiTurnIfNeeded`——当历史上一轮 `queryResult.queryMode` 属于联邦模式时，提取上一轮原跨库问题及全部参与子问题的 `dataSetIds` 联合 Schema 供 `REWRITE_MULTI_TURN` 改写，且不向 `ChatContext` 写入 `dataSetId == null` 的合成对象。
4. **测试**：主表先返回 + 轮询流式增量补齐摘要 + 刷新后从 DB 完整回放；`onComplete` 写库前并发轮询不丢摘要；流式模型报错/超时不损坏已展示主表；跨库查询后追问「只看销售部和市场部」「按预算升序排」不丢第二个数据集。

**退出条件**：表格首屏返回不再等待解读 LLM；同一请求顶层解读调用严格 `= 1`；流式轮询、刷新回放与多轮追问回归全绿。

### Phase 6：性能基准、GT 评测集扩充、灰度与文档收尾（3～4 个工作日）

1. **双档性能压测（按 §8 裁决 5 口径）**：在约定基准环境（固定内网/本地评测模型 + PostgreSQL 数据源）分别测量**冷缓存（含 L2 对齐）**与**热缓存（Caffeine 命中）**下的分段耗时（P50 / P95）：
   - **表就绪耗时（`parse` + `executeDecomposed` 返回主表 JSON）**：目标 P50 ≤ 5.0s、P95 ≤ 10.0s；
   - **流式解读耗时**：单独报告 `interpretFirstTokenMs` 与 `interpretCompleteMs`，以及每请求总 LLM 调用次数。
2. **GT 评测集验收**：
   - P2 既有 `XDS-01`～`XDS-04` 100% 通过（含 `XDS-02` `COUNT DISTINCT`）；
   - 新增 P3 专项评测题：带显式年份/相对时间的跨异构库转化率/ROI、3 数据集联合排名（含某实体仅出现在第 2/3 源）、源内 M:N 明细预聚合防扇出、同源多键碰撞下 Tier 1/2 二次合并真值与 Tier 3 `COUNT DISTINCT` 安全回退、无共享键拒连与 `TableFunction` 注入拦截负例。
3. **灰度与一键回退验证**：`s2.parser.planner.cross-dataset-compute.enable` 默认关闭 → 指定测试 Agent 验证 → 小流量灰度 → 评估默认开启；验证关闭开关可秒级无损退回修复后的 P2 / 并列拆解链路。
4. **文档收尾**：补充运维配置、监控诊断字段、支持边界与回退手册；更新 `docs/todo.md` 引用本定稿计划。

## 5. 验证矩阵与发布门槛

### 5.1 分层测试

| 层级 | 必须覆盖 | 通过标准 |
|---|---|---|
| 契约/单测 | `CrossDataSetComputePlan` 版本与三级度量白名单、自定义 `FromItemVisitor` AST 表/表函数/CTE 作用域校验、等价簇合并与四态缓存、`DuckDbFederationSession` 类型绑定、纯 TS 联邦展示/合并工具函数 | 正例精确通过；越权表、`TableFunction`（`duckdb_tables()`）、同源碰撞 `COUNT DISTINCT`、非法版本等负例 100% 明确拒绝，绝不静默返回 0 行冒充成功 |
| 组件集成 | 真实 DuckDB 0.10.0 会话隔离与 `lock_configuration`、`DECIMAL/DATE(LocalDate)/TIMESTAMP/HUGEINT` 读写、确定性 `Post-SQL` 编译器数学真值与排名、流式摘要写库竞态防护 | 真实 DuckDB 0.10.0 驱动执行对账，不以 Mock SQL 字符串代替 |
| 后端回归 | 普通单表查询、普通拆解、依赖子问题、拒答/澄清、两段式 `/parse` → `/executeDecomposed` 恢复、带时间条件跨库解读不误判 `MISMATCH`、多轮跨库追问改写、P2 兼容降级 | 与 Phase 0 基线一致；普通路径 0 新增 LLM 调用、0 新增分支副作用 |
| 前端回归 | 联邦主表 + 折叠溯源渲染、`initChatItem` 历史回放 `effectiveQueryId`、`executeDecomposed` 流式摘要轮询、RequirementOutcome、根表 CSV 导出与 Excel 拦截 | 主表/总结正常展示，刷新不丢 `queryId`，流式空摘要中间态不闪烁回退子表 |
| 端到端评测 | `XDS-01`～`XDS-04` + 新增 2～3 源跨库 ROI/转化率/排名/带年份过滤/碰撞回退 GT 题 | `run_eval.py` 顶层 GT 行列数值、排序、单位与解读状态全绿，顶层解读调用计数 `= 1` |

### 5.2 必跑场景清单

- 普通单数据集查询：只走原单步路径，无联邦计划、无 DuckDB 会话创建。
- 普通并列多数据集查询（「分别列出各部门预算和各歌手播放量」）：保持原 `MULTI_STEP` 并列卡片展示，不强行 `JOIN`。
- 跨库比值（`XDS-01`）：中英文部门名经一次 L2 确认对齐为 4 行精确比值，无 4+4=8 行未合并。
- 跨库含 `COUNT DISTINCT` 排序（`XDS-02`）：单射异名对齐下 Tier 3 放行，4 行有序真值完全匹配。
- 带明确年份/相对时间的跨库 ROI / 转化率（如「2025年各渠道投放预算与近30天转化订单比值」）：源侧预聚合下推时间 `WHERE`，顶层无 `WHERE` 的 `Post-SQL` **不被 `DataInterpretHelper` 误标 `MISMATCH`**，主表正常直接展示。
- 3 数据集联合计算且某实体仅在第 2、3 数据集出现：等价簇正确对齐后续表，`FULL OUTER JOIN` 完整保留缺键实体，分母为 0 输出 `NULL`。
- 1:N / M:N 防扇出：各源按 `raw_key` 预聚合后再入 DuckDB，指标零扇出膨胀；P2 旧路径若生成未预聚合裸连 SQL 能被 AST 粒度校验器准确检出。
- 同源多 `raw_key` 碰撞（如同一表内同时含 `'HR'` 与 `'hr '` / `'人事部'`）：Tier 1/2 度量在 DuckDB 内二次聚合精确合并为 1 行；Tier 3 `COUNT DISTINCT` 度量明确拒绝合并并回退并列展示。
- 无共享键防乱连（`XDS-04`）：门禁层直接判 `OUT_OF_SCOPE` 拒答，不进 DuckDB。
- SQL 与沙箱安全：`EXTRACT(YEAR FROM col)`、`TRIM('x' FROM col)`、`IS DISTINCT FROM` 合法通过；`FROM t_1, secret`、`FROM duckdb_tables()`、`FROM pg_catalog.pg_tables`、`read_csv('/etc/passwd')`、写操作及 `SET` 篡改全部拦截。
- 状态、并发与多轮：单源超时降级并列结果、L2 非法响应不污染 30 分钟缓存、并发请求同名 `t_1` 内存完全隔离、`executeDecomposed` 流式轮询与刷新回放无空窗、跨库后第二轮追问过滤条件不丢数据集。

### 5.3 发布门槛

- Phase 1 全部退出条件达成且单测全绿后，方可合入 Phase 2+ 代码。
- Phase 4 确定性真值对账与 AST 安全负例 100% 通过是开启内部灰度的硬门槛。
- 普通业务全量回归全绿、P2 回退链路可用、带时间跨库题无 `MISMATCH` 误杀、顶层解读严格单次调用且表就绪延迟达标后，方可进入默认开启评估。

## 6. 风险与应对

| 风险 | 预防与发现手段 | 发生后的降级处理 |
|---|---|---|
| 模型虚构跨库字段或冒名指标 | 结构化计划 + `DataSetSchema` 维度/指标白名单 + 度量单源归属强校验 | `/parse` 阶段拒绝计划，无损退回旧 P2 或普通并列拆解 |
| `/executeDecomposed` 重复跑 Text2SQL 击穿 10s 预算 | 两段式契约锁死：源侧预聚合 S2SQL 与翻译仅在 `/parse` 完成并落库；编译优先 0 LLM 生成 `Post-SQL` | 监控每阶段 LLM 调用计数，超预算直接回退已得子表 |
| 带时间约束跨库题被 `DataInterpretHelper` 误标 `MISMATCH` 隐藏主表 | `detectMissingTimeFilterHint` 识别联邦模式并联合检查 `relatedResults[*].querySql`；跳过单表 `ExecutionFeedbackCorrector` | 专项回归覆盖年份与相对时间跨库用例 |
| 误用 `DuckDbSource` 导致串表或 `DECIMAL/TIMESTAMP_TZ` 静默 0 行 | 独立 `DuckDbFederationSession`，严禁调用 `DuckDbSource`；真实 `0.10.0` 驱动覆盖 `DECIMAL`、`LocalDate`、`HUGEINT` 与 `lock_configuration` | 会话初始化或绑定异常立即关闭连接并退回并列结果 |
| `JSqlParser` `TablesNamesFinder` 放行 `TableFunction` | 自定义 `FromItemVisitor` 显式拒绝一切 `TableFunction` 与非空 `schemaName/database`，按作用域栈管理 CTE | AST 校验不通过直接中止 `EXPLAIN` 与执行，退回并列结果 |
| 预聚合后同源多键归一化导致重复行或 `COUNT DISTINCT` 错加 | 三级度量合并白名单 + DuckDB 二次聚合 + 进入 `JOIN` 前 `_join_key` 唯一性硬断言；Tier 3 同源碰撞即早退 | Tier 3 碰撞不强算，保留各源精确子表并提示原因 |
| 流式摘要阻塞 5s、写库前缓存被删或前端拆解不轮询 | `executeSubQuestionGroups` 补 `markQuerySaved`；`STREAM_CACHE` 写库完成后再驱逐；`ChatItem` 共用 `startSummaryPolling` | 摘要异常/超时仅标记摘要状态，绝不覆盖或清空已返回主表 |
| 多轮追问只按第 1 个子数据集改写丢表，或写脏 `ChatContext` | 不写 `dataSetId=null` 的 `ChatContext`；在 `NL2SQLParser.doRewriteMultiTurnIfNeeded` 聚合联邦历史全部参与数据集 Schema | 改写失败时回退原问题，不覆盖历史解析记录 |
| 旧 `chat-sdk` 修复与 `webapp-refactor-plan` v3.1 新 `chat-ui` 脱节 | 联邦协议判断、主/子表拆分、流式合并、CSV 提取抽成零 UI 依赖纯 TS 工具模块并锁定契约测试 | 新 `chat-ui` P6 切片直接复用纯函数契约与验收用例 |

## 7. 实施顺序与提交划分

每个提交保持单一职责、可独立测试与独立回滚；第 7 项起新开关默认关闭，不在功能实现提交中直接默认开启：

1. `test(chat): establish cross-dataset regression and stage timing baseline`（Phase 0 基线测试与分段计时探针）
2. `fix(chat): support federated root presentation, history replay, and time-filter interpret rule`（Phase 1A 前端纯 TS 协议模块 + 主表/折叠溯源 + `initChatItem` `effectiveQueryId` + 后端 `DataInterpretHelper` 联邦时间规则适配）
3. `refactor(chat): retire PG CTE pushdown for cross-dataset federation`（Phase 1B 移除 PG CTE 执行分支并收敛 `ParserConfig` 候选值）
4. `refactor(chat): introduce isolated DuckDbFederationSession with lock_configuration and type fidelity`（Phase 1C 独立 DuckDB 会话、沙箱锁定、`DECIMAL/LocalDate/HUGEINT` 保真，接入旧 P2）
5. `fix(chat): enforce scoped AST table and table-function allowlist for federated SQL`（Phase 1C `FederatedSqlAstValidator` 替代正则校验）
6. `fix(chat): upgrade cross-dataset grain AST check and equivalence-cluster entity bridge`（Phase 1D 粒度 AST 检查、3+ 表等价簇、四态缓存与同源重复键保护）
7. `feat(planner): add versioned CrossDataSetComputePlan contract and parse-stage preaggregation`（Phase 2 `/parse` 阶段计划生成、独立校验器、预聚合子解析校验与持久化，新开关默认 `false`）
8. `feat(chat): add CrossDataSetComputeOrchestrator with parallel execution and DuckDB key convergence`（Phase 3 有界并发物理执行、L1+L2 对齐及三级度量二次收敛/碰撞回退）
9. `feat(chat): compile and execute deterministic DuckDB post-sql federation`（Phase 4 确定性编译器、`CUSTOM_EXPR` 受控兜底、列键一致性断言与 `run_eval.py` 模式适配）
10. `feat(chat): enable single top-level streaming interpretation and federated multi-turn rewrite`（Phase 5 `markQuerySaved` 与 `STREAM_CACHE` 竞态修复、前端 `executeDecomposed` 共用流式轮询、`doRewriteMultiTurnIfNeeded` 多数据集历史改写）
11. `test(eval): add P3 cross-dataset GT benchmark, performance report, and rollout docs`（Phase 6 GT 评测扩充、冷/热缓存性能报告与运维回退文档）

## 8. 评审已锁定架构裁决（实现契约基准）

以下 5 项设计选择已完成评审锁定，各阶段编码与代码审查一律以此为准，不在实现中临时变更：

| # | 决策项 | 已锁定裁决结论 |
|---|---|---|
| 1 | **旧 P2（`CROSS_DATASET_SYNTHESIS`）去留** | **保留作为只读兼容与自动回退路径（只修缺陷、不加新特性）**。P3 开关开启且在 `/parse` 产出合法 `CrossDataSetComputePlan` 时只走 P3；计划未命中或新开关关闭时按原条件回退修复后的 P2 或并列子结果；历史消息零迁移。 |
| 2 | **请求级 DuckDB 会话形态** | **新建独立无状态的 `DuckDbFederationSession`（`AutoCloseable`），不修改、不继承、不调用 `DuckDbSource`**。每次会话独占 `jdbc:duckdb:` 匿名内存连接，固定依次执行 `memory_limit`、`threads`、`enable_external_access = false`、`lock_configuration = true`，关闭即销毁。 |
| 3 | **第一版可合并度量白名单** | **采用三级白名单**（详见 §3.1）：① Tier 1（`SUM/COUNT/MIN/MAX`）无条件支持 DuckDB 二次合并；② Tier 2（均值/比率/转化率/ROI）必须在源库拆为可加分子与分母输出后再合并相除；③ Tier 3（`COUNT DISTINCT` 等非可加度量）执行**「同源单射放行（兼容 `XDS-02` 等 UV 场景）、同源多键碰撞拒绝回退」**。 |
| 4 | **`Post-SQL` 确定性编译与 LLM 边界** | **首批标准算子（2～3 表关联、`COALESCE`、四则/差值/比值/转化率/ROI、多列排序、`ROW_NUMBER/RANK/DENSE_RANK`、`LIMIT`）100% 走确定性编译（0 LLM 调用）**；仅计划显式标记 `CUSTOM_EXPR` 缺口时允许受控 LLM 生成（上限：1 次生成 + 最多 1 次 `EXPLAIN` 报错纠偏），失败直接回退并列展示。 |
| 5 | **性能基准与验收口径** | 在固定评测模型与 PostgreSQL 基准库上，按**冷缓存（含 L2 对齐）**与**热缓存（Caffeine 命中）**双档分别报告 P50/P95：① **表就绪耗时**（`parse` + `executeDecomposed` 返回主表 JSON）目标 P50 ≤ 5.0s、P95 ≤ 10.0s（不设人为延迟下限）；② **流式解读**单独统计 `interpretFirstTokenMs` 与 `interpretCompleteMs`；③ 顶层解读 LLM 调用次数严格 `= 1`。 |

满足各阶段退出条件后依次推进；当前状态：**评审定稿完成，待按 Phase 0 启动实施**。
