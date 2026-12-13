# 业务模块：助理问答全链路（Agent Q&A Pipeline）

**基线代码版本**：`refactor @ e59fc4ad9`

**核心入口**：[ChatQueryController.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/rest/ChatQueryController.java) → [ChatQueryServiceImpl.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/service/impl/ChatQueryServiceImpl.java) → [QueryPlanner.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/QueryPlanner.java) / [NL2SQLParser.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/NL2SQLParser.java) → [S2ChatLayerService.java](Volumes/mini/git/supersonic-en/headless/server/src/main/java/com/tencent/supersonic/headless/server/facade/service/impl/S2ChatLayerService.java) / [ChatWorkflowEngine.java](Volumes/mini/git/supersonic-en/headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/ChatWorkflowEngine.java) → [SqlExecutor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/executor/SqlExecutor.java) / [PlainTextExecutor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/executor/PlainTextExecutor.java) → [ExecutionFeedbackCorrector.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/execute/ExecutionFeedbackCorrector.java) / [DataInterpretProcessor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/execute/DataInterpretProcessor.java)

**SPI 注册表**：[spring.factories](Volumes/mini/git/supersonic-en/launchers/standalone/src/main/resources/META-INF/spring.factories#L1-L91)

---

## 1. 目标与范围

- **目标**：接收用户针对指定项目助理（`Agent`）发起的自然语言问题，完成授权校验、前置规划（澄清回复合并 / 意图识别 / 语义歧义追问 / 多数据集问题拆解）、插件或 Text2SQL 语义解析与翻译、执行（含受控自动修正）、结果增强解读与防污染持久化，以及全链路可观测调试追踪。
- **包含的 API 入口**（前缀 `/api/chat/query` 与 `/openapi/chat/query`，[ChatQueryController.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/rest/ChatQueryController.java#L26-L135)）：
  - **两段式交互主链路（Web 前端 `chat-sdk` 默认）**：`POST /parse` → `POST /execute`（普通/插件/闲聊）或 `POST /executeDecomposed`（多数据集拆解）→ `POST /getExecuteSummary`（流式解读轮询）。
  - **一段式合并主链路（OpenAPI / 批量封装）**：`POST /`（`parseAndExecute`）、`POST /parseAndExecute`（按字典 `queyChatAgent` 将 `theme` 映射 `agentId` 后并发执行）。
  - **辅助查询与运维接口**：`POST /search`、`POST /searchAllAgent`、`POST /queryData`（指标/筛选/时间调整重查）、`POST /queryDimensionValue`、`GET /export/{queryId}`（不限条数重查导 Excel）、`GET /{queryId}/debugTrace`（全链路追踪查看）。
- **不包含**：语义模型/数据集建模与字典构建、助理版本管理与发布审批、用户认证登录实现。

---

## 2. 术语表与核心配置注册表

### 2.1 领域术语

| 术语                                | 定义                                                                                                                                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Agent（项目助理）**               | 问答配置载体，绑定工具白名单（`toolConfig`）、能力开关与模型配置（`chatAppConfig`）、可视化与提示词套件配置（`visualConfig`）。                                                                       |
| **AgentTool（工具）**               | 仅两类（`AgentToolType`）：`DATASET`（数据集工具，`-1L` 代表全部模型）、`PLUGIN`（第三方插件工具）。**闲聊不是 Tool，而是 ChatApp**。                                                                 |
| **ChatApp（能力场景）**             | 挂载在 `Agent.chatAppConfig` 上的 LLM 场景单元，包含 `enable`、`chatModelId`、`prompt`、`intercept`、`selfConsistencyNumber`、`resultCorrectionEnabled` 等扩展开关。                                  |
| **S2SQL vs QuerySQL**               | `parsedS2SQL` / `correctedS2SQL` 为面向数据集语义名称的语义 SQL；`translatedQuerySQL` / `querySQL` / `correctedQuerySQL` 为翻译并修正后可直接提交 JDBC 执行的物理 SQL。                               |
| **短路解析（Short-Circuit Parse）** | `parse()` 命中业务拒答（`NON_DATA_QUERY` / `OUT_OF_SCOPE`）或主动澄清追问（`NEED_CLARIFICATION` 且携带 `clarification.question`），由 `ChatParseResp.isShortCircuit()`（权威标记 `shortCircuited` + 兼容 `bizStatus`）统一判定，不执行 SQL，并在 `parse()` 末尾直接持久化历史记录（`NON_DATA_QUERY` 同步兜底填充 `textResult`）。 |
| **澄清闭环（CLEAR Loop）**          | 第 N 轮由 `QUERY_CLARIFICATION` 主动发出结构化追问卡片（2~4 候选项）→ 第 N+1 轮由 `prepareClarificationFollowUp` 将用户点击/自由回复与原问题合并改写，同时阻止旧多轮 SQL 改写污染。                   |
| **执行反馈修正（P0 / P1）**         | `ExecutionFeedbackCorrector` 提供的有界 SQL 自愈机制：P0 在 `SqlExecutor` 后基于 0ms 确定性异常（报错/空结果/全 NULL/漏时间过滤）触发；P1 在同步 `DataInterpretProcessor` 判 `MISMATCH` 后触发。      |
| **Prompt Profile（提示词套件）**    | 通过 `Agent.visualConfig.promptProfile`（空=全局默认 / `auto`=按 Schema 语言自动检测 `zh-cn`/`en-us` / 显式指定）在请求线程开启 `PromptScopeContext`，跨线程必须通过 `PromptScopeContext.wrap` 传递。 |

### 2.2 ChatApp 能力与配置继承表

| App Key                     | 默认启用                  | 所属阶段                        | 关键继承 / 联动规则                                                                                                                                                                               | 代码位置                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------- | ------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `QUERY_PLANNER`             | `true` (`intercept=true`) | Planning 主控                   | **开启后作为主规划总开关**，子步骤 `INTENT_ANALYSIS` / `QUERY_DECOMPOSE` 继承其模型（各自保留内置 Prompt，仅在子步骤显式 `enable=true` 且配置非空时覆盖 Prompt/模型）；`intercept` 优先于子步骤。 | [NL2SQLParser.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/NL2SQLParser.java#L131-L158)、[QueryPlanner.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/QueryPlanner.java#L149-L193)                                                    |
| `INTENT_ANALYSIS`           | `false`                   | Planning Step 1                 | 旧独立入口；`QUERY_PLANNER` 开启时由其托管。                                                                                                                                                      | [QueryPlanner.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/QueryPlanner.java#L1647-L1802)                                                                                                                                                                                                       |
| `QUERY_CLARIFICATION`       | `true`                    | Planning Step 2.5               | **仅在自身显式 `enable=true` 时生效**（不因 `QUERY_PLANNER` 开启而自动强制启用）；模型留空时继承 `QUERY_PLANNER` 模型。                                                                           | [QueryPlanner.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/QueryPlanner.java#L1806-L1828)                                                                                                                                                                                                       |
| `QUERY_DECOMPOSE`           | `false`                   | Planning Step 3                 | 旧独立入口；`QUERY_PLANNER` 开启时由其托管。                                                                                                                                                      | [QueryPlanner.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/QueryPlanner.java#L1412-L1645)                                                                                                                                                                                                       |
| `QUERY_DECOMPOSE_NECESSITY` | `false`                   | Planning Step 3.1               | 仅在显式 `enable=true` 时覆盖必要性判定的 Prompt/模型，否则使用 `QUERY_DECOMPOSE` 的模型与内置 Prompt。                                                                                           | [QueryPlanner.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/QueryPlanner.java#L1313-L1371)                                                                                                                                                                                                       |
| `REWRITE_MULTI_TURN`        | `true`                    | Planning / Parsing              | 意图节点或普通解析阶段按需调用，整轮最多尝试一次（由 `skipRewriteMultiTurn` 防重入）。                                                                                                            | [NL2SQLParser.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/NL2SQLParser.java#L577-L675)                                                                                                                                                                                                         |
| `SMALL_TALK`                | `true`                    | Executing (`PlainTextExecutor`) | 承接无工具助理及被 `INTENT_ANALYSIS` 条件路由的 `NON_DATA_QUERY`（含能力/数据范围咨询）。                                                                                                         | [PlainTextExecutor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/executor/PlainTextExecutor.java#L46-L62)                                                                                                                                                                                               |
| `S2SQL_PARSER`              | `true`                    | Headless Parsing                | 支持助理级 `selfConsistencyNumber` 覆盖全局 `s2.parser.self-consistency.number`（默认 1）。                                                                                                       | [OnePassSCSqlGenStrategy.java](Volumes/mini/git/supersonic-en/headless/chat/src/main/java/com/tencent/supersonic/headless/chat/parser/llm/OnePassSCSqlGenStrategy.java#L50-L98)                                                                                                                                                                             |
| `S2SQL_CORRECTOR`           | —                         | Headless Correcting / Execute   | 语义 SQL 修正模型；也是 `ExecutionFeedbackCorrector` 首选修正模型。                                                                                                                               | [ExecutionFeedbackCorrector.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/execute/ExecutionFeedbackCorrector.java#L996-L1000)                                                                                                                                                                 |
| `UNIT_COMPLETION_PARSER`    | `true`                    | Execute Post-Process            | 仅对缺失 `unit` 的 `NUMBER` 列先查 6h 缓存与 0ms 确定性规则，未命中时按严格助理配置调 LLM 补全（拒绝回退 demo 模型）。                                                                            | [UnitCompletionSqlGenStrategy.java](Volumes/mini/git/supersonic-en/headless/chat/src/main/java/com/tencent/supersonic/headless/chat/parser/llm/UnitCompletionSqlGenStrategy.java#L106-L165)                                                                                                                                                                 |
| `REWRITE_ERROR_MESSAGE`     | `true`                    | Parse Post-Process              | 仅在存在 `errorMsg` 且**非短路状态**（`NON_DATA_QUERY` / `OUT_OF_SCOPE` / 主动澄清）时改写错误提示。                                                                                              | [ErrorMsgRewriteProcessor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/parse/ErrorMsgRewriteProcessor.java#L46-L59)                                                                                                                                                                          |
| `DATA_INTERPRETER`          | `true`                    | Execute Post-Process            | 在线相关性/一致性校验与解读；同时承载助理级 `resultCorrectionEnabled`（`null`/跟随、`true`/强制开、`false`/强制关）。                                                                             | [DataInterpretProcessor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/execute/DataInterpretProcessor.java#L71-L79)、[ExecuteCorrectionConfig.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/config/ExecuteCorrectionConfig.java#L166-L172) |
| `MEMORY_REVIEW`             | `false`                   | 异步后台定时任务                | 每 60s 单线程评估冷却 30s 后的 `PENDING` 未审记忆，`POSITIVE` 自动置 `ENABLED`。                                                                                                                  | [MemoryReviewTask.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/memory/MemoryReviewTask.java#L108-L221)                                                                                                                                                                                                 |

### 2.3 核心系统参数（System Parameters）

| 参数名                                          | 默认值                         | 含义                                                                                                                           |
| ----------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `self-config.is-agent`                          | `true`                         | 控制 `NL2SQLParser` 走 Agent 模式（`QueryPlanner` + `parseAgent` + `AgentDataSetMapper`）还是传统规则模式（`parseOriginal`）。 |
| `s2.parser.intent-analysis.intercept`           | `false`                        | 意图拦截全局兜底开关（助理级 `QUERY_PLANNER.intercept` / `INTENT_ANALYSIS.intercept` 未显式设置时生效）。                      |
| `s2.parser.no-match-dataset.reject.enable`      | `true`                         | `AgentDataSetMapper` 确认真实无匹配时是否直接分流 `OUT_OF_SCOPE` 拒答。                                                        |
| `s2.mapper.agent.top1-fallback.enable`          | `false`                        | 遗留应急开关：多数据集召回失败时是否代码兜底首个可用数据集（默认关闭，不建议开）。                                             |
| `s2.parser.subquestion.max-concurrency`         | `3`                            | 多需求覆盖评估、无依赖子问题解析、无依赖子问题执行的有界并发上限（设为 1 退化为串行）。                                        |
| `s2.parser.candidate.strategy`                  | `LAZY_FALLBACK`                | Headless 多候选策略：`LAZY_FALLBACK`（仅修正翻译 Top-1，失败按序回退晋升）或 `ALL_PARALLEL`（最多 Top-3 并行）。               |
| `s2.parser.s2sql.schema-validate-retry.enable`  | `true`                         | `LLMSqlParser` 生成 S2SQL 后是否校验 Schema 列名并携带反馈重试（相同错误重试时将 `temperature=0` 提升至 `0.5`）。              |
| `s2.translator.parent-grain-fanout-guard.enable` | `true`                        | 翻译层 1:N 父粒度半连接防扇出守卫（`ParentGrainFanOutRewriter`，Type A 单父表指标 + 子表过滤场景）开关。                     |
| `s2.execute.result-correction.mode`             | `OFF`                          | 执行反馈修正三态总控：`OFF`（全局熔断）/ `AGENT_OPT_IN`（仅显式 `true` 助理灰度）/ `ON`（全局开启，显式 `false` 助理除外）。   |
| `s2.execute.result-correction.max-rounds`       | `1`                            | 单次执行最大自动修正轮次（`<=0` 等价关闭）。                                                                                   |
| `s2.execute.result-correction.triggers`         | `EXECUTION_ERROR,EMPTY_RESULT` | P0 触发白名单，可选：`EXECUTION_ERROR`, `EMPTY_RESULT`, `ALL_NULL_METRICS`, `MISSING_TIME_FILTER`。                            |
| `s2.execute.result-correction.mismatch.enabled` | `false`                        | P1 同步解读 `MISMATCH` 语义纠偏开关（须同时满足 `isEffectiveEnabled(agent)`）。                                                |

---

## 3. 角色、权限与数据安全边界

| 角色 / 主体    | 允许操作                                                                              | 强约束与安全边界                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 代码位置                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **普通用户**   | 发起问答、查自己的历史、查自己发起的 `debugTrace`、执行自己发起的 `executeDecomposed` | 1. 请求显式指定 `dataSetId` 或 `selectedParse.dataSetId` 必须在 `Agent` 的 `DATASET` 工具白名单内（非 `-1L`），否则在 `parse()` 入口即抛 `InvalidArgumentException`，**严禁交集为空时退化成空集合（全库权限）**。<br>2. `executeDecomposed` 强制校验 `storedQuery` 的 `userName`、`chatId`、`agentId`、`queryText` 与请求完全一致。<br>3. `AgentCapabilityContextBuilder` 构建能力介绍时，未配置数据集直接返回空说明（禁止传空集合调用 `getSemanticSchema`）；`-1L` 全部模型时按 `getDomainDataSetTree(user)` 过滤用户可见数据集并截断上限 `MAX_ALL_MODEL_DATASETS=20`。 | [QueryReqConverter.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/util/QueryReqConverter.java#L49-L88)、[ChatQueryServiceImpl.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/service/impl/ChatQueryServiceImpl.java#L524-L533)、[AgentCapabilityContextBuilder.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/executor/AgentCapabilityContextBuilder.java#L117-L162) |
| **助理管理员** | 除普通用户能力外，可查看所管理助理下他人的 `debugTrace`、配置助理工具与 ChatApp       | `DebugTraceService.checkViewPermission` 校验：`superAdmin` 或 `chatQueryDO.userName == user.name` 或 `agentVersionPermissionService.requireAdmin(agentId, user)`，否则返回 `403 Forbidden`。                                                                                                                                                                                                                                                                                                                                                                             | [DebugTraceService.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/service/DebugTraceService.java#L108-L120)                                                                                                                                                                                                                                                                                                                                                                |
| **系统管理员** | 全局系统参数（`ParserConfig` / `ExecuteCorrectionConfig`）热配置、全局熔断            | `s2.execute.result-correction.mode=OFF` 拥有最高熔断优先级，无视任何助理级开关。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | [ExecuteCorrectionConfig.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/config/ExecuteCorrectionConfig.java#L144-L160)                                                                                                                                                                                                                                                                                                                                                     |

---

## 4. 领域实体与核心不变量（Invariants）

| 实体                            | 关键字段                                                                                                                                                                                                                            | 约束 / 不变量（修改代码时不可违背）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Agent`                         | `toolConfig`, `chatAppConfig`, `visualConfig`, `enableFeedback`                                                                                                                                                                     | - `isDebugEnabled()` 解析优先级：`visualConfig.enableSimpleMode==true` 或 `toolConfig.simpleMode==true` 强制关 → `visualConfig.showDebugInfo` → `toolConfig.debugMode` → 默认 `true`；`agent == null` 时 `isAgentDebugEnabled` 与 `DataInterpretProcessor` 统一返回 `false`。<br>- `enableFeedback` 已在 UI 隐藏，仅当 `agent!=null && agent.enableFeedback() && !decompositionChild && selectedParse==null && selectedParses.size()>1 && subQuestionGroups.isEmpty()` 才返回 `true`。 |
| `ParseContext`                  | `request.queryText`, `rewrittenQueryText`, `resolvedCaliberHint`, `skipRewriteMultiTurn`, `planUncertain`, `suppressBusinessRejection`, `noMatchingDataSet`, `routeToPlainText`, `intentMapResp`, `decomposeMatchedParse`, `consecutiveClarificationCount` | - **文本分离不变量**：`request.queryText` **永远保持用户原始输入**（用于展示、审计、`executeDecomposed` 校验），任何澄清合并或多轮改写**只能**写入 `rewrittenQueryText`，下游通过 `resolveEffectiveQueryText()` 读取。<br>- **防重入不变量**：多轮改写整轮最多执行一次，由 `skipRewriteMultiTurn` 守护。<br>- **缓存一致性不变量**：复用 `intentMapResp` 必须通过 `matchesIntentMapCache(queryText, allowedDataSetIds)` 校验；改写问题后必须 `clearIntentMapCache()`。<br>- **拒答单调不变量**：一旦置 `planUncertain=true` 或 `suppressBusinessRejection=true`，下游 `applyOutOfScopeRejection` **严禁**再将其转为 `OUT_OF_SCOPE`。<br>- **口径消歧透传不变量**：`resolvedCaliberHint` 仅由 `QueryClarification` 放行时经 Schema 白名单校验写入，单步经 `QueryDecomposition` 时保持（仅在多轮改写变更问句文本时清空），由 `QueryReqConverter` 仅对 `!decompositionChild` 透传至 `QueryNLReq.priorExts`。<br>- **解析链终结不变量**：`isParsingCompleted()` 等价于 `response.isShortCircuit() \|\| !response.getSelectedParses().isEmpty()`，命中后 Parser SPI 循环立即 `break`。 |
| `QueryPlan`                     | `type`, `detectedBizStatus`, `blocked`, `intercepted`, `subQuestions`, `clarification`                                                                                                                                              | - `PlanType` 枚举：`SKIPPED / NON_DATA_QUERY / OUT_OF_SCOPE / CLARIFICATION / SINGLE_STEP / MULTI_STEP / FALLBACK`。<br>- 仅为内存内部规划结果，不改变 `ChatParseResp` 与历史库序列化结构。                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `IntentDecision`                | `IntentType`, `CoverageState`, `BizStatus`, `ClarificationInfo`                                                                                                                                                                     | - `Requirement.source` 必须是原文中**唯一出现一次**的连续子串，否则置 `uncertain=true`（防模型编造）。<br>- 候选满足 `fallback=true` 或最高分 `<60` 归入 `UNCERTAIN`；无候选且 `!recallFailed` 或真实候选最高分 `<=20` 归入 `UNSUPPORTED`；多数据集范围且需求含跨库计算关键词（对比/比例/交叉/关联计算/join/之比）归入 `UNSUPPORTED`。<br>- `ClarificationInfo.options` 必须 `>=2` 且 `<=4` 条，每条必须同时具备非空 `label` 与 `value`，否则解析为 `null` 安全放行。                                                                                                                                                                |
| `ExecuteContext`                | `parseInfo`, `previousChatContextParseInfo`, `isLimit`, `resultCorrectionRounds`                                                                                                                                                    | - `SqlExecutor` 更新 `ChatContext` 前必须先将旧上下文快照写入 `previousChatContextParseInfo`，供 `DataInterpretProcessor` 发生 `MISMATCH` 时精确回滚。<br>- `resultCorrectionRounds` 必须在调外部 LLM/DB **之前**递增，保证绝对有界。                                                                                                                                                                                                                                                                                                                                                                                                |
| `ChatParseResp` / `QueryResult` | `bizStatus`, `detectedBizStatus`, `shortCircuited`, `clarification`, `subQuestionGroups`, `relatedResults`, `interpretStatus`, `interpretRelevance`, `interpretWarning`, `interpretStreaming` | - `bizStatus` 为兼容前端渲染的对外生效状态（旁路或路由 `SMALL_TALK` 时为 `NONE`）；`detectedBizStatus` 始终保留原始意图判定结论、永不被覆写为 `NONE`；`shortCircuited` 为是否触发前置拦截短路的权威控制标志。<br>- `isShortCircuitParse(resp)` 统一委托 `resp.isShortCircuit()`（优先认 `shortCircuited`，兼容直接设 `bizStatus` 的调用方）。<br>- `interpretStatus ∈ {PASS, WARNING, MISMATCH}`，`interpretRelevance ∈ {HIGH, PARTIAL, LOW}`；当 `status==PASS` 时 `warning` 必须为 `null`。 |

---

## 5. 状态机

### 5.1 解析与规划路由状态机（`QueryPlanner` → `ChatParseResp`）

| 触发阶段 / 条件               | 判定条件                                                                                                                      | `QueryPlan.type`                                   | `ChatParseResp.bizStatus`                                   | `ParseState`                                                            | 后续动作                                                                                        |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Agent 无任何 `DATASET` 工具   | `isAgentEnabled && rawDatasetIds.isEmpty()`                                                                                   | `OUT_OF_SCOPE`（若 `intercept=true`）或 `FALLBACK` | `OUT_OF_SCOPE`（若拦截）或 `NONE`                           | `PENDING`（拦截）或 `FAILED`                                            | 直接返回，不进入 `QueryPlanner`                                                                 |
| 不满足规划前置条件            | `!agentEnabled \|\| !enableLLM \|\| decompositionChild \|\| dataSetId!=null \|\| selectedParse!=null \|\| 四能力均未启用`     | `SKIPPED`                                          | `NONE`                                                      | 继续                                                                    | 跳过规划，直接进入 `parseAgent` / `parseOriginal`                                               |
| Step 1 `IntentAnalysis`       | `intent==NON_DATA_QUERY && intercept && SMALL_TALK启用`                                                                       | `NON_DATA_QUERY` (`intercepted=true`)              | **`NONE`**（`detectedBizStatus=NON_DATA_QUERY`, `shortCircuited=false`, `routeToPlainText=true`） | 交由 `PlainTextParser` 置 `COMPLETED`                                   | **跳过 SQL**，因未置 `shortCircuited`，在 `ChatQueryServiceImpl.parse()` 循环中进入第 3 个 SPI `PlainTextParser` |
| Step 1 `IntentAnalysis`       | `intent==NON_DATA_QUERY && intercept && !SMALL_TALK启用`                                                                      | `NON_DATA_QUERY` (`intercepted=true`)              | `NON_DATA_QUERY`（`shortCircuited=true`）                   | 短路                                                                    | 返回 `agentIntro` 并兜底填充 `textResult`，Parser 循环立即中断，`parse()` 末尾落库，不执行 SQL |
| Step 1 `IntentAnalysis`       | 全需求 `UNSUPPORTED` && `intercept=true`                                                                                      | `OUT_OF_SCOPE` (`intercepted=true`)                | `OUT_OF_SCOPE`（`shortCircuited=true`）                     | 短路                                                                    | 返回 `agentIntro` + `dataScopeIntro`，Parser 循环立即中断，`parse()` 末尾落库                   |
| Step 1 `IntentAnalysis`       | 命中拒答条件 && `intercept=false`                                                                                             | 继续向下                                           | `NONE`（`detectedBizStatus` 保留原判定、`shortCircuited=false`、`suppressBusinessRejection=true`） | 继续                                                                    | 仅观测记日志；若 `OUT_OF_SCOPE && genuinelyNoMatch` 置 `noMatchingDataSet=true`                 |
| Step 1 `IntentAnalysis`       | 含 `UNCERTAIN` 或解析失败                                                                                                     | 继续（`planUncertain=true`）                       | `NEED_CLARIFICATION`（无 `clarification` 对象，`shortCircuited=false`） | 继续                                                                    | 附加提示 warning，放行原有解析路径                                                              |
| Step 1 `IntentAnalysis`       | 部分 `SUPPORTED` + 部分 `UNSUPPORTED`                                                                                         | 继续                                               | `PARTIAL`                                                   | 继续                                                                    | 进入 Step 2.5 / Step 3，支持部分需求拆解 + 不可答子问题展示                                     |
| Step 2.5 `QueryClarification` | `QUERY_CLARIFICATION` 启用 && 连续追问 `<2` && 真实非兜底候选非空 && LLM 输出 `>=2` 有效选项 && 非多需求假 `DATASET_CONFLICT` | `CLARIFICATION` (`intercepted=true`)               | `NEED_CLARIFICATION`（`shortCircuited=true` 且携带 `clarification`） | `COMPLETED`                                                             | **主动拦截追问**，Parser 循环立即中断，`parse()` 末尾落库（`textResult=clarification.question`），等待用户下一轮回复 |
| Step 3 `QueryDecomposition`   | 真实无匹配数据集 && `shouldRejectNoMatchingDataset`                                                                           | `OUT_OF_SCOPE` (`intercepted=true`)                | `OUT_OF_SCOPE`（`shortCircuited=true`）                     | 短路                                                                    | 写入 `OUT_OF_SCOPE` 与简介并短路                                                                |
| Step 3 `QueryDecomposition`   | 产出子问题清单（多数据集拆解 或 单数据集部分覆盖拆解）                                                                        | `MULTI_STEP`                                       | 保持（`NONE` / `PARTIAL`）                                  | `COMPLETED`（至少 1 条可执行）或 `FAILED`（有 `queryFilters` 且全失败） | 由 `NL2SQLParser.parseSubQuestions` 并发解析无依赖子问题                                        |
| Step 3 `QueryDecomposition`   | 必要性判定 `false` 或单数据集单子问题折叠                                                                                     | `SINGLE_STEP`                                      | 保持                                                        | 继续                                                                    | 复用 `decomposeMatchedParse` 进入 `parseAgent`                                                  |
| Step 3 `QueryDecomposition`   | 拆解跳过或异常回退                                                                                                            | `FALLBACK`                                         | 保持                                                        | 继续                                                                    | 附 warning 回退 `parseAgent` / `parseOriginal`                                                  |

### 5.2 Headless 语义工作流状态机（`ChatWorkflowEngine`）

| 当前状态                  | 动作                                                                                                                                                                                  | 失败 / 终止条件                                                                                                    | 下一状态                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| `MAPPING`                 | 顺序执行 7 个 `SchemaMapper`（`Embedding → AgentDataSet → Keyword → QueryFilter → PartitionTime → TermDesc → AllField`）                                                              | `noMatchingDataSet==true` → `FAILED`（置 `parseResult.noMatchingDataSet=true`）；`mapInfo.isEmpty()` → `FAILED`    | `PARSING`（或失败→`FINISHED`） |
| `PARSING`                 | `fillLatestDataTime`（仅 `TimeMode.NEWRECENT`）→ 顺序执行 `LLMSqlParser → RuleSqlParser → QueryTypeParser`                                                                            | `candidateQueries.isEmpty()` → `FAILED`；`!queryCtx.needSQL()`（如 `Text2SQLType.NONE`）→ `COMPLETED` + `FINISHED` | `S2SQL_CORRECTING`             |
| `S2SQL_CORRECTING`        | 按 `s2.parser.candidate.strategy` 修正 Top-1（`LAZY_FALLBACK`）或最多 Top-3 并行（`ALL_PARALLEL`），执行 `RuleSqlCorrector` + `LLMSqlCorrector`（**跳过 `LLMPhysicalSqlCorrector`**） | 异常记录日志继续                                                                                                   | `TRANSLATING`                  |
| `TRANSLATING`             | `SemanticLayerService.translate` 翻译 S2SQL 为物理 SQL 并透传 `multiFactRewritten`；`LAZY_FALLBACK` 模式下 Top-1 失败记录 `warn` 日志并自动对下一候选补跑修正+翻译并晋升为 Top-1 | 全部候选翻译失败 → `FAILED`；成功至少 1 条 → `COMPLETED`                                                           | `PHYSICAL_SQL_CORRECTING`      |
| `PHYSICAL_SQL_CORRECTING` | 仅在 `COMPLETED` 时执行 `LLMPhysicalSqlCorrector`；若 `SqlInfo.multiFactRewritten == true`（由 `OntologyQueryParser` 标记的多事实表分治预聚合 SQL）则**跳过** | 无                                                                                                                 | `FINISHED`                     |
| `null` / 未支持状态（防御） | `ChatWorkflowState` 已清理全部废弃死状态；若进入 `null` 或 `default` 分支，记录 `error` 日志并写明不支持状态错误，禁止静默标为 `COMPLETED` | 强制置 `FAILED`                                                                                                    | `FINISHED`                     |

### 5.3 记忆审核生命周期（`ChatMemory`）

| 当前状态                         | 触发事件                                                                    | 新状态                                                    | 附加动作                                      |
| -------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------- |
| （无）                           | `SqlExecutor` 执行成功且 `queryMode == LLM_S2SQL` 且存在 `Text2SQLExemplar` | `PENDING`                                                 | 写入 `s2sql`（优先取 `correctedS2SQL`）       |
| `PENDING`                        | `ExecutionFeedbackCorrector` 采纳修正 SQL                                   | `PENDING`（不变）                                         | 同步更新 `ChatMemory.s2sql = candidateSql`    |
| `PENDING`                        | `DataInterpretProcessor` 判 `MISMATCH`（且未被 P1 修正收敛）                | **`DISABLED`**                                            | 写 `llmReviewRet=NEGATIVE`，防止污染 few-shot |
| `PENDING`（未审且超过 30s 冷却） | `MemoryReviewTask` 每 60s 评估返回 `POSITIVE`                               | **`ENABLED`**                                             | 写入向量库供后续 `addDynamicExemplars` 召回   |
| `PENDING`（未审且超过 30s 冷却） | `MemoryReviewTask` 评估返回 `NEGATIVE`                                      | `PENDING`（已标记 `llmReviewRet=NEGATIVE`，不再重复评估） | 等待人工复核或丢弃                            |

---

## 6. 核心业务规则（Business Rules）

### A. 入口与 Parser / Executor SPI 调度规则

| 规则ID     | 条件                                                        | 动作                                                                                                                                                                                                                                                                    | 例外                                                        | 优先级 |
| ---------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------ |
| **BR-001** | `parse()` 入口收到 `dataSetId` 或 `selectedParse.dataSetId` | 强制校验其属于 `Agent` 的 `DATASET` 工具白名单；若 Agent 配置了非 `-1L` 白名单且不在其中，或两者不一致，直接抛 `InvalidArgumentException`。                                                                                                                             | Agent 配置 `-1L`（全部模型）                                | 极高   |
| **BR-002** | `parse()` 遍历 `ChatQueryParser` SPI                        | 严格按 `NL2PluginParser` → `NL2SQLParser` → `PlainTextParser` 顺序执行，每步前检查 `parseContext.isParsingCompleted()`（已有 `selectedParses` 或 `response.isShortCircuit()`），命中即显式 `break` 中断。`NL2SQLParser` 仅在 `containsDatasetTool && !isParsingCompleted()` 时进入；`PlainTextParser` 在 `!isParsingCompleted() && (!containsAnyTool() \|\| routeToPlainText)` 时进入。 | 插件命中候选或 `NL2SQLParser` 主动拦截短路后，立即跳过后续 Parser | 极高   |
| **BR-003** | `execute()` 遍历 `ChatQueryExecutor` SPI                    | 严格按 `PluginExecutor` → `SqlExecutor` → `PlainTextExecutor` 顺序执行，首个返回**非 `null`** 的 `QueryResult` 即 `break`。`SqlExecutor.accept()` 显式排除 `PLAIN_TEXT` 与插件模式并校验 `correctedS2SQL` 非空（不再靠返回 `null` 穿透）；`PluginExecutor.accept()` 含空指针保护。 | `PlainTextExecutor` 未开启 `SMALL_TALK` 时返回 `null`       | 极高   |
| **BR-004** | `parse()` 与 `execute()` 开启作用域                         | 外层必须依次打开 `PipelineTrace`（当 `!isActive && isAgentDebugEnabled(agent) && !decompositionChild`，其中 `agent == null` 返回 `false`）和 `PromptScopeContext`（通过 `AgentPromptProfileResolver`）；任何异步线程池任务必须用 `PromptScopeContext.wrap` + MDC 透传。 | `decompositionChild=true` 不新开 Root Trace，挂在父 Span 下 | 高     |

### B. 规划器（`QueryPlanner`）与意图 / 澄清 / 拆解规则

| 规则ID     | 条件                                                         | 动作                                                                                                                                                                                                                                                                                                                                                                                           | 例外                                                                                                            | 优先级 |
| ---------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------ |
| **BR-005** | Step 0.5 检测到紧邻上一轮是系统主动澄清卡片                  | ① 统计 `consecutiveClarificationCount` 并记录 `clarificationHistory`；② 置 `skipRewriteMultiTurn=true`（防旧历史 SQL 污染）；③ 若本轮等于选项 `value` 保持原文本；若等于选项 `label` 直接映射为 `value`；否则调 LLM 将原问题+追问+用户回复改写为完整自包含问句（模型失败且回复 `<=40` 字时兜底拼接 `原问题（回复）`）。                                                                        | 用户完全切换无关新话题时由改写 Prompt 仅输出新问题                                                              | 极高   |
| **BR-006** | Step 1 意图分析判 `NON_DATA_QUERY` 且 `intercept=true`       | 始终保留 `detectedBizStatus=NON_DATA_QUERY`。若 `SMALL_TALK` 已开启且配置了有效模型：置 `routeToPlainText=true`、`bizStatus=NONE`、`shortCircuited=false` 并跳出 `NL2SQLParser`，交由后续 `PlainTextParser` → `PlainTextExecutor`（携 `AgentCapabilityContextBuilder` 元数据）生成自然语言能力/闲聊回复；否则置 `bizStatus=NON_DATA_QUERY`、`shortCircuited=true` 静态拒答（`buildBlockedResult` 以 `agentIntro → errorMsg → 默认提示` 兜底填充 `textResult`）。 | `intercept=false` 时不路由至 `SMALL_TALK`，保留 `detectedBizStatus=NON_DATA_QUERY`，置 `bizStatus=NONE`、`shortCircuited=false`、`suppressBusinessRejection=true` | 极高   |
| **BR-007** | Step 1 识别为多条原子需求（`2 <= requirements.size() <= 8`） | 并发对每条原子需求分别执行 `chatLayerService.map`（Agent 模式下 `skipEmbeddingMapper=true` 轻量路由），分别做三态覆盖判定，并将各需求候选与映射合并缓存到 `parseContext.intentMapResp` 供后续复用。                                                                                                                                                                                            | 超过 8 条需求直接置 `uncertain=true`                                                                            | 高     |
| **BR-008** | Step 2.5 `QUERY_CLARIFICATION` 拦截护栏与口径消歧透传         | 以下任一条件满足时**禁止**发起澄清追问：① `consecutiveClarificationCount >= 2`（防死循环）；② `planUncertain` / `noMatchingDataSet` / `intentResult.blocked`；③ 无非兜底候选数据集；④ LLM 返回不足 2 个有效选项；⑤ 多原子需求中每条已支持需求各自仅命中唯一数据集却被判 `DATASET_CONFLICT`（抑制假冲突，放行给拆解）。当 `needs_clarification=false` 且模型返回 `resolved_fields` 时，经候选 Schema 白名单校验且排除问句已显式提及的字段后写入 `parseContext.resolvedCaliberHint`，透传至单步解析 `SideInfo`（`PriorKnowledge=[...]`），仅在后续多轮改写变更问句文本时清空。 | 拆解子问题（`decompositionChild=true`）不继承父问题 `priorExts`                                                 | 极高   |
| **BR-009** | Step 3 拆解必要性与短路规则                                  | ① 命中多问句或各已支持需求候选数据集交集为空 → **跳过必要性 LLM 调用**，直接进入拆解计划；② 单数据集 + 部分不支持需求（`hasPartialUnsupportedIntent`）→ 直接走 `decomposePartialSingleCandidate` 拆分可答/不可答子问题；③ `QUERY_PLANNER` 开启且单候选但必要性判定为 `true` → 允许单数据集多步拆解，若拆解结果仍是无依赖单子问题且无追加不可答项，折叠回 `SINGLE_STEP`。                       | 原始请求含 `queryFilters` 且全部子问题解析均失败时，**禁止回退常规解析**，直接置 `decompositionStatus="FAILED"` | 高     |
| **BR-010** | 任何位置触发真实无匹配数据集（`noMatchingDataSet=true`）     | ① `AgentDataSetMapper` 清除前置 `EmbeddingMapper` 残留；② 若无待执行的 `REWRITE_MULTI_TURN`，按 `shouldRejectNoMatchingDataset` 优先级（`QUERY_PLANNER.intercept` → `INTENT_ANALYSIS.intercept` → `QUERY_DECOMPOSE.intercept` → `NO_MATCH_DATASET_REJECT_ENABLE` → `INTENT_ANALYSIS_INTERCEPT` → 默认 `true`）决定是否分流 `OUT_OF_SCOPE`；③ **严禁触发 `MapModeEnum.ALL` 全量字段兜底重试**。 | `planUncertain=true` 或 `suppressBusinessRejection=true` 或 `bizStatus==PARTIAL` 时，不得覆盖为 `OUT_OF_SCOPE`  | 极高   |

### C. 多轮改写与常规 NL2SQL / Headless 解析规则

| 规则ID     | 条件                                           | 动作                                                                                                                                                                                                                                                                                                                                                      | 例外                                                           | 优先级 |
| ---------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------ |
| **BR-011** | `REWRITE_MULTI_TURN` 执行                      | ① 仅在历史存在成功且含 `correctedS2SQL` 的查询时触发；② 历史问题优先取 `parseInfo.properties["rewrittenQueryText"]` → `exemplar.question` → 原始 `queryText`；③ 历史 Schema 经 `generateHistorySchemaPrompt` 过滤，仅保留历史 SQL 中实际出现的字段，防止无关映射噪声污染；④ 若改写结果退化为复读历史问题（`isDegenerateHistoryEcho`），拦截并保留原问题。 | `INTENT_ANALYSIS` 判 `NON_DATA_QUERY` 或上一轮为澄清卡片时跳过 | 高     |
| **BR-012** | `NL2SQLParser.parseAgent()` 阶段 1 & 2         | ① 若规划阶段已命中 `decomposeMatchedParse`，阶段 1 直接复用其映射，阶段 2 锁定该单一 `dataSetId` 避免重复路由；② 常规 `LLM_OR_RULE` 解析在 `state==FAILED` 且 `!noMatchingDataSet` 时，以 `MapModeEnum.ALL` 全量字段重试一次；③ 保留意图相关字段（`newRespPreservingIntent`），禁止新建 `ChatParseResp` 时丢失 `bizStatus/detectedBizStatus/shortCircuited/clarification/coverages`。 | `disableLLM=true` 时仅执行阶段 1 的 `ONLY_RULE`                | 高     |
| **BR-013** | Headless `LLMSqlParser` + `ChatWorkflowEngine` | ① `LLMRequestService` 对候选指标/维度按匹配相似度降序 + 名称/ID 确定性排序，并透传 `priorExts` 到 `SideInfo: PriorKnowledge=[...]`；`s2sql_parser.md` 与 `s2sql_corrector.md` 对称约束须横向比对指标 `COMMENT`、严禁借口 `COMMENT` 省略或删除用户显式要求的 `WHERE` 时间过滤，且严禁无故剥离合法聚合写法或改写正确数值常量；② 生成 S2SQL 后若开启 `PARSER_SCHEMA_VALIDATE_RETRY_ENABLE`，逐条校验列名，全失败时带反馈重试（最多 `recallMaxRetries` 轮，相同错误复现且 `temperature==0` 时提温至 `0.5`）；③ `LAZY_FALLBACK` 仅对 Top-1 做修正+翻译，失败时记录 `warn` 日志并依次补跑备选候选晋升 Top-1；④ 翻译层 `SqlReplaceHelper.moveAggregatedMetricsFromWhereToHaving` 将顶层 `AND` 聚合指标条件确定性提升至 `HAVING`；`OntologyQueryParser` 依次执行 `MultiFactSqlRewriter` 与 `ParentGrainFanOutRewriter`（Type A 1:N 父粒度半连接防扇出，生成 `s2_fan_keys` + `s2_parent_base`），并通过 `QueryStatement → SemanticTranslateResp → SqlInfo.multiFactRewritten` 结构化标记跳过 `LLMPhysicalSqlCorrector`。 | `CANDIDATE_STRATEGY_ALL_PARALLEL` 并行处理最多 Top-3 候选      | 高     |

### D. 拆解子问题执行规则

| 规则ID     | 条件                                                              | 动作                                                                                                                                                                                                                                                                                                                                                                          | 例外                                                               | 优先级 |
| ---------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------ |
| **BR-014** | `parseAndExecute` 或 `executeDecomposed` 存在 `subQuestionGroups` | 直接 `return executeSubQuestionGroups(...)`，**严禁再落入外层单次 `execute()`**。无依赖 `SUCCEEDED` 子问题按 `SUBQUESTION_MAX_CONCURRENCY`（默认 3）有界并发调用 `execute(decompositionChild=true)`；完成后以首个 `SUCCESS` 分支为主结果 `primary`，其余挂 `relatedResults`，由最外层（`dependencyDepth==0`）统一更新 `ChatContext` 并调用一次 `saveQueryResult(parseId=1)`。 | `maxConcurrency <= 1` 时顺序执行                                   | 极高   |
| **BR-015** | 上游子问题成功且携带 `pendingSubQuestions`                        | 校验 `dependencyDepth < MAX_DEPENDENCY_DEPTH(2)` 且上游结果 `<=1` 行，按列名/归一化列名提取 `dependencySlot` 替换 `{{slot}}`（长度 `<=512`，展开问题 `<=2000`），构造 `decompositionChild=true` 且锁定 `dataSetId` 的子请求递归调用 `parseAndExecute(..., dependencyDepth + 1)`。                                                                                             | 上游返回多行 → 标 `FAILED`；slot 为空或超长 → 标 `SKIPPED (EMPTY)` | 高     |

### E. 执行后处理、自动修正、解读与落库规则

| 规则ID     | 条件                                              | 动作                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 例外                                                                                                                                                  | 优先级 |
| ---------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| **BR-016** | `execute()` 执行后处理流水线顺序                  | 必须严格保持：**① 回填 `similarDataSets` / `decompositionWarning` → ② `ExecutionFeedbackCorrector.tryHealPreInterpret`（P0）→ ③ `UnitCompletion`（字段单位补全）→ ④ `ExecuteResultProcessor` 链（`MetricRecommend → DimensionRecommend → MetricRatioCalc → DataInterpret`）→ ⑤ `saveQueryResult` → ⑥ `finally: DataInterpretProcessor.markQuerySaved(queryId)`**。                                                                                                                                                                                                                                                                                                                                                                                                              | `UnitCompletion` 必须在 `DataInterpretProcessor` **之前**运行，确保解读看到正确单位；`markQuerySaved` 必须在 `saveQueryResult` 之后触发流式持久化闩锁 | 极高   |
| **BR-017** | `ExecutionFeedbackCorrector` 开关、护栏与原子提交 | ① 仅对 `!decompositionChild && parseId<=1 && !PLAIN_TEXT && 非空 S2SQL && rounds < maxRounds` 且三态开关生效（`OFF` 必关；`AGENT_OPT_IN` 需助理 `true`；`ON` 除助理 `false` 外皆开）执行；② 未来时间筛选豁免 `EMPTY_RESULT` / `ALL_NULL_METRICS`；③ 候选 SQL 须通过四层护栏（只读 SELECT、非等价 SQL、同基表集、无新增幻觉列/语义违规）+ 意图护栏（不可改显式 4 位年份；空/全 NULL 触发不可删 WHERE、不可将日期比较改写为 `YEAR()/MONTH()`）；④ 隔离重执行与采纳提交时**必须清空 `translatedQuerySQL/querySQL/correctedQuerySQL` 并重置 `multiFactRewritten=false`** 强制重新翻译；在 `TRIGGER_EXECUTION_ERROR` 场景下，若修正后执行成功、返回非空列结构且未缺失时间过滤条件，允许采纳合法 0 行结果；⑤ P1（`MISMATCH`）仅在重执行非空且二次解读收敛为 **`PASS`** 时采纳，采纳后清空旧 `aggregateInfo` 并重跑 `UnitCompletion`；⑥ 采纳后原子同步 5 处：`parseInfo.sqlInfo`、`exemplar.sql`、`QueryResult`、`ChatContext`、`ChatMemory.s2sql`。 | 模型输出 `NONE`、护栏拒绝、重执行失败或未达标时，**保留原始结果不变** | 极高   |
| **BR-018** | `DataInterpretProcessor` 校验与防污染保护         | ① `PLAIN_TEXT` 模式不执行解读；② 0 行表格结果 0ms 规则短路，直接产出 `WARNING / PARTIAL` 摘要，不消耗 LLM Token；③ 流式模式下通过 `STREAM_CACHE` 缓存并通过 `savedLatch`（最多等 5s）等待主线程 `saveQueryResult` 后再把解读结果写回 `ChatQueryDO`；④ 当解读判定 `MISMATCH`（同步模式且未被 P1 修正收敛，或流式模式完成时），必须执行 `handleMismatchProtection`：将该 `queryId` 对应 `ChatMemory` 置为 `DISABLED / NEGATIVE`，并将 `ChatContext` 回滚到 `previousChatContextParseInfo`。                                                                                                                                                                                                                                                                                       | 拆解子查询（`decompositionChild=true`）或 `parseId > 1` 不写回主历史记录、不回滚主 `ChatContext`                                                      | 极高   |
| **BR-019** | 问答历史持久化规则                                | ① 短路解析（`ChatParseResp.isShortCircuit()`）在 `parse()` 返回前即调用 `persistBlockedResult` 落库（避免两段式前端不调 `/execute` 时刷新页面丢失拒答/澄清卡片）；② `saveQueryResult` 仅持久化 `!decompositionChild && parseId <= 1` 的结果；③ `ErrorMsgRewriteProcessor` 统一基于 `resp.isShortCircuit()` 跳过所有短路状态，禁止改写拒答/澄清文案。 | `decompositionChild=true` 或 `queryId==null` 不持久化 | 极高   |

---

## 7. 端到端主流程

```mermaid
flowchart TB
    U["用户提问 (queryText, agentId, chatId)"] --> VAL["1. parse() 入口<br/>加载 Agent & 校验 dataSetId 白名单 (BR-001)<br/>创建 queryId · 开启 PipelineTrace & PromptScopeContext"]

    VAL --> SPI1{"SPI-1: Agent 含 PLUGIN 工具?"}
    SPI1 -- 是 --> PLUG["NL2PluginParser 召回插件"]
    SPI1 -- 否 --> SPI2
    PLUG --> SPI2{"SPI-2: 含 DATASET 工具<br/>且 selectedParses 为空?"}

    SPI2 -- 否 --> SPI3{"SPI-3: 无任何工具<br/>或 routeToPlainText?"}
    SPI2 -- 是 --> PLAN["QueryPlanner.plan()<br/>Step 0.5 澄清回复合并 → Step 1 意图与覆盖判定<br/>→ Step 2.5 Schema 歧义澄清 → Step 3 拆解计划"]

    PLAN --> PTYPE{"规划结果"}
    PTYPE -- "NON_DATA_QUERY + intercept<br/>+ SMALL_TALK启用" --> RTPT["置 routeToPlainText=true<br/>bizStatus=NONE, detected=NON_DATA_QUERY<br/>shortCircuited=false → 跳出 NL2SQL"]
    RTPT --> SPI3
    PTYPE -- "NON_DATA_QUERY(无闲聊) /<br/>OUT_OF_SCOPE / CLARIFICATION" --> PPROC
    PTYPE -- "MULTI_STEP" --> SUBP["parseSubQuestions<br/>无依赖子问题有界并发解析<br/>有依赖项挂 pendingSubQuestions"]
    PTYPE -- "SKIPPED / SINGLE_STEP / FALLBACK" --> NORM["parseAgent / parseOriginal<br/>复用单候选或规则映射 → 多轮改写 + 动态示例<br/>→ Headless ChatWorkflowEngine<br/>(S2SQL生成/校验重试→修正→翻译→物理修正)<br/>失败且非 noMatchingDataSet 时 ALL 重试"]

    SUBP --> PPROC
    NORM --> PPROC
    SPI3 -- 是 --> PTP["PlainTextParser<br/>queryMode=PLAIN_TEXT"]
    SPI3 -- 否 --> PPROC
    PTP --> PPROC

    PPROC["ParseResultProcessor 链<br/>QueryRecommend → TimeCostCalc → ErrorMsgRewrite → ParseInfoFormat<br/>!needFeedback 时 batchAddParse 落库"] --> SC{"resp.isShortCircuit()?<br/>(NON_DATA_QUERY / OUT_OF_SCOPE<br/>/ 主动 CLARIFICATION)"}

    SC -- 是 --> BLOCK["persistBlockedResult 落库<br/>直接返回 INVALID（简介+textResult / 追问卡片）"]
    SC -- 否 --> CHK{"selectedParses 非空?"}

    CHK -- "空 + FAILED/拆解失败" --> FAIL["返回 INVALID (默认或原始 errorMsg)"]
    CHK -- "空 (非 FAILED)" --> EMPTYRES["返回 EMPTY (无匹配候选提示)"]

    CHK -- "非空 + 有 subQuestionGroups" --> SUBEXEC["executeSubQuestionGroups<br/>无依赖子问题并发 execute(child=true)<br/>有依赖子问题提取 slot 递归 parseAndExecute(≤2层)<br/>聚合 primary + relatedResults → 统一更新上下文 & 落库"]
    SUBEXEC --> RET["返回 QueryResult"]

    CHK -- "非空 (单查询)" --> EXEC["execute(): 按 SPI 顺序遍历 Executor<br/>PluginExecutor → SqlExecutor(显式校验SQL) → PlainTextExecutor"]
    EXEC --> P0["P0: ExecutionFeedbackCorrector.tryHealPreInterpret<br/>(三态开关生效时：报错/空结果/全NULL/漏时间过滤)"]
    P0 --> UNIT["UnitCompletion<br/>缓存/规则/LLM 补全 NUMBER 列单位"]
    UNIT --> EPR["ExecuteResultProcessor 链<br/>MetricRec → DimRec → MetricRatio → DataInterpret<br/>(0行短路 / 流式缓存 / 同步MISMATCH触发P1修正或防污染回滚)"]
    EPR --> SAVE["saveQueryResult(!child && parseId≤1)<br/>finally: markQuerySaved(queryId) 唤醒流式落库"]
    SAVE --> RET
```

### 两段式前端调用与一段式调用的对齐契约

1. **两段式（Web 前端）**：
   - 前端调 `POST /api/chat/query/parse` → 收到 `ChatParseResp`。
   - 若 `isShortCircuitParse(resp)`，直接渲染拒答简介或澄清追问卡片（历史记录已在 `parse()` 末尾落库），**不调用 `/execute`**；用户点击澄清选项或自由回复后发起新一轮 `/parse`，自动进入 Step 0.5 闭环。
   - 若 `subQuestionGroups` 非空，前端调 `POST /api/chat/query/executeDecomposed`；否则调 `POST /api/chat/query/execute`（流式解读开启时轮询 `POST /api/chat/query/getExecuteSummary`）。
2. **一段式（`POST /api/chat/query/`）**：
   - 服务端内部串联 `parse()` → 检查 `isShortCircuitParse` → 检查 `selectedParses` → 分流 `executeSubQuestionGroups` 或单次 `execute()`（`streamingResult` 默认 `false`，走同步解读与可选 P1 修正）。

---

## 8. 异常、降级与补偿矩阵

| 异常 / 边界场景                                               | 系统确定性处理与补偿机制                                                                                                                                                           | 代码位置                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 请求 `dataSetId` 越权或 Agent 无数据集配置                    | 入口抛 `InvalidArgumentException`；若在 `NL2SQLParser` 发现无数据集且开启拦截，返回 `OUT_OF_SCOPE` 简介，否则 `FAILED`。                                                           | [QueryReqConverter.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/util/QueryReqConverter.java#L49-L77)、[NL2SQLParser.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/NL2SQLParser.java#L283-L303)                                                |
| 意图分析 / 澄清 / 拆解模型配置缺失、超时、输出非法 JSON       | **宁可放行也不误拒答**：意图失败置 `planUncertain=true` + 警告并放行；澄清失败直接返回 `false` 走正常 SQL 解析；拆解失败回退常规解析（除携带 `queryFilters` 且全失败的保护场景）。 | [QueryPlanner.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/QueryPlanner.java#L1655-L1802)、[L2219-L2222](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/QueryPlanner.java#L2219-L2222)                                                        |
| 多轮改写退化为复读上一轮问题（域外问题常见）                  | `isDegenerateHistoryEcho` 归一化比对命中后拦截，保留用户本轮原始问题。                                                                                                             | [NL2SQLParser.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/NL2SQLParser.java#L656-L666)、[L1581-L1595](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/parser/NL2SQLParser.java#L1581-L1595)                                                          |
| `LLMSqlParser` 生成幻觉列名 / 非法翻译列                      | 开启 `schema-validate-retry` 时收集 `unmatchedFields` 构造反馈重试；连续相同错误且 `temperature==0` 时临时升至 `0.5`；耗尽重试回退最后一次候选。                                   | [LLMSqlParser.java](Volumes/mini/git/supersonic-en/headless/chat/src/main/java/com/tencent/supersonic/headless/chat/parser/llm/LLMSqlParser.java#L114-L176)                                                                                                                                                                                                   |
| `TRANSLATING` 阶段 Top-1 候选翻译失败                         | `LAZY_FALLBACK` 模式下记录 `warn` 日志并自动对候选 #2/#3 补跑语义修正与翻译，首个成功者晋升为 Top-1（`id=1`）。                                                                     | [ChatWorkflowEngine.java](Volumes/mini/git/supersonic-en/headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/ChatWorkflowEngine.java#L317-L386) |
| `parseAndExecute` 无候选结果或 `executeDecomposed` 元数据异常 | `selectedParses` 为空时按解析状态区分返回 `QueryState.INVALID`（失败）或 `QueryState.EMPTY`（合法无候选），不再返回 `null` 抛参数异常；`executeDecomposed` 遇到损坏的持久化 `subQuestionId` / `bizStatus` 输出 `warn` 日志并安全降级。 | [ChatQueryServiceImpl.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/service/impl/ChatQueryServiceImpl.java#L562-L611)、[L655-L674](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/service/impl/ChatQueryServiceImpl.java#L655-L674) |
| `SMALL_TALK` 模型缺失或调用失败                               | `AgentCapabilityContextBuilder.buildFallbackAnswer` 输出结构化助理能力与可查数据范围兜底摘要，保证返回 `SUCCESS`。                                                                 | [PlainTextExecutor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/executor/PlainTextExecutor.java#L95-L105)                                                                                                                                                                                                |
| `ExecutionFeedbackCorrector` 修正候选不合规或重执行未改善     | 隔离重执行不污染原 `SqlInfo`，直接放弃并保留原 `QueryResult`。                                                                                                                     | [ExecutionFeedbackCorrector.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/execute/ExecutionFeedbackCorrector.java#L302-L378)                                                                                                                                                                    |
| `DataInterpretProcessor` 流式完成早于主线程 `saveQueryResult` | 通过 `StreamingInterpretState.savedLatch.await(5s)` 同步等待主线程 `markQuerySaved`，防止写库丢失或读到空 `queryResult`。                                                          | [DataInterpretProcessor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/execute/DataInterpretProcessor.java#L317-L321)、[ChatQueryServiceImpl.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/service/impl/ChatQueryServiceImpl.java#L362-L366) |
| `DataInterpretProcessor` 判 `MISMATCH` 且未修正收敛           | 将 `ChatMemory` 标 `DISABLED/NEGATIVE`，并将 `ChatContext` 回滚至 `previousChatContextParseInfo`，防止污染后续多轮和 few-shot。                                                    | [DataInterpretProcessor.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/processor/execute/DataInterpretProcessor.java#L425-L491)                                                                                                                                                                            |
| `ChatDebugTraceDO` 数据表尚未建表或 JSON 超 512KB             | 写表失败自动降级内存 LRU 缓存（最多 500 条、1h TTL）；超 512KB 自动剥离 `llm_io` 大文本保留节点骨架。                                                                              | [DebugTraceService.java](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/service/DebugTraceService.java#L52-L82)、[L186-L213](Volumes/mini/git/supersonic-en/chat/server/src/main/java/com/tencent/supersonic/chat/server/service/DebugTraceService.java#L186-L213)                                               |

---

## 9. 核心决策伪代码

### 9.1 `parse()` 与 `QueryPlanner` + Parser SPI 协同

```text
function parse(req):
    agent = agentService.getAgent(req.agentId)
    validateRequestDataSetId(req, agent, isAgentEnabled)  // BR-001: 越权直接抛异常
    queryId = req.queryId ?? chatManageService.createChatQuery(req)
    ctx = buildParseContext(req, new ChatParseResp(queryId), agent)

    with PipelineTrace("PARSE"), PromptScopeContext(agent, req.dataSetId):
        // SPI 顺序循环 (BR-002): 命中候选或前置拦截短路即显式 break
        for parser in [NL2PluginParser, NL2SQLParser, PlainTextParser]:
            if ctx.isParsingCompleted():
                break
            // SPI-1: NL2PluginParser (插件优先)
            // SPI-2: NL2SQLParser (仅当含 DATASET 工具且未完成解析):
            //   plan = QueryPlanner.plan(ctx):
            //     Step 0.5: 澄清闭环合并（上一轮是澄清卡片时设置 skipRewriteMultiTurn=true）
            //     Step 1: 意图识别 + 按需多轮改写 + 逐需求/单需求覆盖判定
            //       - 始终写 detectedBizStatus；仅实际拒答时置 shortCircuited=true
            //       - NON_DATA_QUERY && intercept && SMALL_TALK开启 -> routeToPlainText=true, bizStatus=NONE, shortCircuited=false
            //       - 否则拒答 -> bizStatus=NON_DATA_QUERY/OUT_OF_SCOPE, shortCircuited=true
            //     Step 2.5: Schema 语义歧义追问（连续<2次，非假多需求冲突）-> shortCircuited=true
            //     Step 3: 必要性判定 + 拆解计划（或真实无匹配拒答 -> shortCircuited=true）
            //   if not plan.intercepted:
            //     parsed = (plan.type == MULTI_STEP) and parseSubQuestions(ctx, plan)
            //     if not parsed: parseAgent(ctx) if isAgentEnabled else parseOriginal(ctx)
            //     attachPendingSubQuestions(ctx); propagateProperties(ctx)
            // SPI-3: PlainTextParser (无工具或 routeToPlainText，且未完成解析) -> queryMode = "PLAIN_TEXT"

        runParseResultProcessors(ctx) // QueryRecommend -> TimeCost -> ErrorRewrite(跳过 isShortCircuit) -> ParseInfoFormat

    if not ctx.needFeedback():
        batchAddParse(req, ctx.response)
        updateParseCostTime(ctx.response)
    if ctx.response.isShortCircuit():
        persistBlockedResult(req, buildBlockedResult(ctx.response)) // BR-019
    return ctx.response
```

### 9.2 `execute()` 后处理与执行反馈修正（P0 / P1）+ 解读防污染

```text
function execute(execReq):
    ctx = buildExecuteContext(execReq)
    with PipelineTrace("EXECUTE"), PromptScopeContext(ctx.agent, ctx.parseInfo?.dataSetId):
        // SPI 执行器循环 (BR-003): PluginExecutor -> SqlExecutor -> PlainTextExecutor
        for executor in [PluginExecutor, SqlExecutor, PlainTextExecutor]:
            if executor.accept(ctx): // SqlExecutor.accept 显式排除 PLAIN_TEXT/插件并校验非空 correctedS2SQL
                res = executor.execute(ctx)
                if res != null:
                    ctx.response = res
                    break

        if ctx.response != null:
            backfillSimilarDataSetsAndWarning(ctx)

            // P0: 0ms 异常检测与同步自愈 (BR-017)
            if executionFeedbackCorrector != null:
                executionFeedbackCorrector.tryHealPreInterpret(ctx)
                // 仅在三态总控生效 && !child && parseId<=1 && rounds<maxRounds && 命中白名单异常时运行
                // 未来时间豁免 EMPTY_RESULT / ALL_NULL_METRICS
                // 四层护栏 + 意图护栏 -> 隔离清空物理SQL重执行 -> 采纳后原子同步5处

            // 单位补全必须早于 DataInterpretProcessor (BR-016)
            completeQueryColumnUnits(ctx.response, ctx.agent)

            // ExecuteResultProcessor 链: MetricRec -> DimRec -> MetricRatio -> DataInterpret
            for processor in executeResultProcessors:
                if processor.accept(ctx):
                    processor.process(ctx)
                    // DataInterpretProcessor:
                    //   - PLAIN_TEXT 跳过; 0行表格 0ms 短路 WARNING
                    //   - 同步模式判 MISMATCH:
                    //       若 P1 开关开启 -> tryCorrectOnMismatch(..., reInterpret)
                    //       仅重执行非空 && 二次解读==PASS 采纳(清空aggregateInfo并重补单位)
                    //       否则 handleMismatchProtection (ChatMemory=DISABLED, 回滚 ChatContext)
                    //   - 流式模式: 写 STREAM_CACHE; onComplete 等 savedLatch 后回写 DB; MISMATCH 同样防污染

            try:
                saveQueryResult(execReq, ctx.response) // 仅 !decompositionChild && parseId <= 1
            finally:
                DataInterpretProcessor.markQuerySaved(execReq.queryId)

    return ctx.response
```

---

## 10. 关键示例场景（验收与回归契约）

### 场景 1：非数据查询 / 询问助理能力（开启 `SMALL_TALK` + 拦截）

- **Given**：助理配置了 `DATASET` 工具、`QUERY_PLANNER(enable=true, intercept=true)`、`SMALL_TALK(enable=true, 有效模型)`。
- **When**：用户提问“你能查哪些数据？支持什么指标？”。
- **Then**：`QueryPlanner` Step 1 判 `NON_DATA_QUERY` → 置 `routeToPlainText=true`、`detectedBizStatus=NON_DATA_QUERY`、`bizStatus=NONE`、`shortCircuited=false` 并跳出 `NL2SQLParser` → `PlainTextParser` 接管生成 `PLAIN_TEXT` → `SqlExecutor.accept()` 返回 `false` 显式跳过 → `PlainTextExecutor` 通过 `AgentCapabilityContextBuilder` 组装授权数据集元数据生成回答；`DataInterpretProcessor` 不介入。

### 场景 2：语义歧义澄清 → 下一轮自由回复闭环

- **Given**：助理开启 `QUERY_PLANNER` 与 `QUERY_CLARIFICATION`，数据集同时存在“含税金额”与“实付金额”。
- **When**：第 1 轮问“上个月销售金额”；第 2 轮自由回复“按实付金额”。
- **Then**：
  - 第 1 轮：`QueryPlanner` Step 2.5 返回 `CLARIFICATION`，`bizStatus=NEED_CLARIFICATION` 且携带 2~4 个候选项，`parse()` 末尾落库，不执行 SQL，`ErrorMsgRewriteProcessor` 不改写文案。
  - 第 2 轮：Step 0.5 识别紧邻上一轮为澄清卡片，置 `skipRewriteMultiTurn=true`（不拿更早历史 SQL 污染），合并改写为 `rewrittenQueryText="上个月实付金额"`（保持 `request.queryText="按实付金额"` 不变），若再次触发澄清达到连续 2 轮上限则强制放行 SQL 解析。

### 场景 3：域外问题且多轮改写防复读 + 禁止 `MapModeEnum.ALL` 兜底

- **Given**：上一轮成功查询“华东区 2025 年销售额”；助理数据集不含天气数据。
- **When**：本轮用户提问“明天上海天气怎么样？”。
- **Then**：即使 `REWRITE_MULTI_TURN` 尝试改写，若模型退化复读“华东区 2025 年销售额”会被 `isDegenerateHistoryEcho` 拦截；`AgentDataSetMapper` 确认 `noMatchingDataSet=true` 并清除 `EmbeddingMapper` 残留；若拒答开启返回 `OUT_OF_SCOPE` 简介，若拒答关闭返回 `FAILED`，**绝不触发 `MapModeEnum.ALL` 全量兜底**。

### 场景 4：多数据集拆解含串行依赖与部分超范围需求

- **Given**：用户提问包含 3 个诉求：诉求 1（数据集 A 查 Top1 部门）、诉求 2（依赖诉求 1 的部门查数据集 B 的预算）、诉求 3（超出数据范围的股票行情）。
- **When**：`parseAndExecute` 或 `/parse` + `/executeDecomposed` 执行。
- **Then**：Step 1 逐需求并发映射得到 `PARTIAL`；Step 3 生成 3 个子问题（#1 绑定 A、#2 绑定 B 且 `dependsOn=1, {{slot}}`、#3 显式标 `cannotAnswerReason`）；`executeSubQuestionGroups` 并发执行无依赖子问题，#1 返回单行后提取 slot 递归执行 #2（`dependencyDepth=1`），汇总主结果与 `relatedResults`，标记 `decompositionStatus=PARTIAL`，仅主结果落库一次。

### 场景 5：执行反馈 P0 自动修正与未来时间豁免

- **Given**：`s2.execute.result-correction.mode=AGENT_OPT_IN`，助理 `DATA_INTERPRETER.resultCorrectionEnabled=true`，白名单含 `EMPTY_RESULT`。
- **When**：
  - (a) 用户问“2025年3月营收”，S2SQL 误写日期格式 `20250301` 导致 0 行；
  - (b) 用户问“2099年营收”，SQL 忠实过滤 `>= '2099-01-01'` 导致 0 行。
- **Then**：
  - (a) 触发 P0 `EMPTY_RESULT` → 模型修正日期格式 → 四层护栏 + 显式年份 `2025` 保留校验通过 → 清空物理 SQL 隔离重执行得非空数据 → 原子更新 `SqlInfo / Exemplar / QueryResult / ChatContext / ChatMemory` → 继续单位补全与数据解读。
  - (b) `isFutureTimeFilter` 命中直接豁免 P0 修正 → 进入 `DataInterpretProcessor` 0 行规则短路输出 `WARNING`。

### 场景 6：同步解读判 `MISMATCH` 触发 P1 纠偏失败后的防污染回滚

- **Given**：`DataInterpretProcessor` 同步模式判定 `STATUS: MISMATCH`（且 P1 未开启或 P1 重执行二次解读未收敛为 `PASS`）。
- **When**：`DataInterpretProcessor.process()` 完成。
- **Then**：原结果保留并标记 `interpretStatus=MISMATCH`，同时触发 `handleMismatchProtection`：将本次 `ChatMemory` 置为 `DISABLED / NEGATIVE`，并将 `ChatContext` 回滚至 `previousChatContextParseInfo`。

---

## 11. AI Coding 修改护栏清单（防逻辑矛盾 Checklist）

后续对问答模块做功能新增或 Bug 修复时，**必须逐项核对以下铁律**：

1. **禁止直接修改 `ChatParseReq.queryText`**：改写/澄清合并结果只能写 `ParseContext.rewrittenQueryText`，否则会破坏 `executeDecomposed` 的文本一致性校验、前端展示和审计日志。
2. **新增或修改 Parser / Executor 时严守 SPI 顺序与显式准入/短路契约**：
   - Parser 顺序固定 `NL2PluginParser → NL2SQLParser → PlainTextParser`；循环在 `parseContext.isParsingCompleted()`（已有候选或 `response.isShortCircuit()`）时显式 `break`，新增 Parser 亦须在 `accept()` 中尊重该条件。
   - Executor 顺序固定 `PluginExecutor → SqlExecutor → PlainTextExecutor`；各 Executor 必须在 `accept()` 中显式校验可执行模式与前置字段（如 `SqlExecutor` 排除 `PLAIN_TEXT`/插件并校验非空 `correctedS2SQL`），禁止靠返回 `null` 隐式穿透。
3. **两段式（`/parse` + `/execute` / `/executeDecomposed`）与一段式（`parseAndExecute`）必须双端对齐**：
   - 任何新短路状态必须同步维护 `detectedBizStatus` 与 `shortCircuited`，统一由 `ChatParseResp.isShortCircuit()` 判定（影响 Parser 循环中断、`parse()` 落库、`parseAndExecute()` 短路、`ErrorMsgRewriteProcessor` 跳过、`PipelineTrace` 状态）。
   - 任何需要跨 `/parse` → `/executeDecomposed` 传递的元数据必须写入 `SemanticParseInfo.properties`，并在 `executeDecomposed()` 反序列化恢复。
4. **修改 `QueryPlanner` 不可破坏拒答单调性与防循环护栏**：
   - `planUncertain=true` 或 `suppressBusinessRejection=true` 时禁止后续再写 `OUT_OF_SCOPE`。
   - `noMatchingDataSet=true` 时禁止触发 `MapModeEnum.ALL` 兜底重试。
   - 任何修改 `ChatParseResp` 重建的地方必须使用 `newRespPreservingIntent(...)`，防止丢失 `bizStatus/detectedBizStatus/shortCircuited/clarification/requirementCoverages`。
5. **修改 `execute()` 后处理严禁打乱相对顺序**：
   - 必须保证：`SqlExecutor`（记录 `previousChatContextParseInfo`）→ `ExecutionFeedbackCorrector (P0)` → `UnitCompletion` → `ExecuteResultProcessor`（含 `DataInterpretProcessor` 及 P1）→ `saveQueryResult` → `finally: markQuerySaved`。
   - P1 修正采纳后必须清空旧 `aggregateInfo` 并重新执行 `UnitCompletion`。
6. **隔离重执行与原子同步**：任何基于执行反馈重跑 SQL 的逻辑，重执行前必须构造独立 `SqlInfo` 并清空 `translatedQuerySQL / querySQL / correctedQuerySQL` 同时重置 `multiFactRewritten=false`；仅在采纳决定做出后，才一次性同步 `SqlInfo`、`Text2SQLExemplar`、`QueryResult`、`ChatContext`、`ChatMemory`。
7. **跨线程任务必须传递上下文**：新增任何异步/并发任务（`CompletableFuture` / 线程池）都必须包装 `PromptScopeContext.wrap(...)` 并透传 MDC，且受有界并发限制（`SUBQUESTION_MAX_CONCURRENCY`）。
8. **数据集白名单零降级**：空集合 `Collections.emptySet()` 在 Headless 层代表“不限制数据集（查全库）”，因此当 Agent 实际未配置数据集或白名单交集为空时，**必须显式拦截/抛异常，严禁向下游传递空集合**。
