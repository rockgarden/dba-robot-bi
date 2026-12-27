# 能力/接口矩阵（AI 初稿，供后端评审与人工确认）

- 日期：2026-12-26
- 抽取基线：`webapp-refactor` @ `c34c07ae6`
- 抽取方法：`grep -n "export ...function"` 全量列出前端 service 定义（含 file:line），按业务域归组。
- **重要前提**：现有 service 返回类型几乎全为 `Promise<any>`（全仓 `any`/`as any` 约 797 处，计划 §1.3）。下表「用途」列为从函数名与调用处推断的语义，**不能作为接口字段的可信来源**；字段级契约以 P1 springdoc 生成结果为准（计划 §3.2）。

状态图例：`已有` = 前端已定义且有调用；`已有待确认语义` = 有接口但字段/行为需后端书面确认；`缺口` = Mockup/计划要求但前端无对应接口；`演示行为` = Mockup 中的原型逻辑，未确认前不得实现（计划 §0 约束 1）。

## 1. 助理域（P3）

| 交互 | 接口（证据） | 状态 | 备注 |
|---|---|---|---|
| 助理列表 | `getAgentList` Agent/service.ts:4 | 已有 | 返回类型 `AgentType[]`，唯一有类型的列表接口 |
| 助理保存 | `saveAgent` :17 | 已有待确认语义 | 代审（§7）：更新即自动同步激活版本（AgentServiceImpl:131-143），版本边界以后端 sync 为准；**P3 摸底补充（2026-12-27）**：PUT 还连带 `executeAgentExamplesAsync` 示例 LLM 执行副作用（:272-277），启停类小改必须走 updateNonVersionedFields——P3-1 已签采纳 |
| 版本列表/详情/diff | `listAgentVersions` :68、`getAgentVersionDetail` :74、`diffAgentVersions` :86 | 已有 | P3 版本化 UI 的基础；**P3 摸底（2026-12-27）**：版本五接口全部 requireAdmin（AgentVersionPermissionServiceImpl:29-35），非 admin 访问 403，P3-2 版本 UI 需呈现无权限态 |
| 创建版本/激活版本 | `createAgentVersion` :95、`activateAgentVersion` :102 | 已有（2026-12-27 修订：候选版本备注载体成立） | `AgentVersionCreateReq.remark`（:23，实验备注）入库 ≤500 字（AgentVersionServiceImpl:387-397）；activate=false 存候选快照（:171-198）；整包不可变：快照内容永不更新、仅 status 翻转（promote/demote :247-269）；contentHash 去重+`created` 标志（:156-163）；并发创建 selectByIdForUpdate+DuplicateKey→409（:185-190）；回滚=激活旧版本（P3-2 定交互） |
| 非版本化字段更新 | `updateAgentNonVersionedFields` :112 | 已有 | patch 语义：null 字段跳过（AgentServiceImpl:147-211），不持久化 promptProfile；带 requireAdmin；**P3-1 启停/基本信息保存走此接口（签字采纳）** |
| 删除助理 | `deleteAgent` :119 | 已有；**确认流程缺口成立** | 代审（§7）：无引用检查的级联删除（AgentServiceImpl:257-264）；**P3 摸底补充（2026-12-27）：无权限校验（AgentController.java:45-49 无 UserHolder）且级联仅删 versions+chatAppConfig，`chat_memory` 成孤儿——记后端整改清单（鉴权+级联补记忆）** |
| 模型/指标引用 | `getModelList` :125、`getMetricList` :134 | 已有 | |
| 记忆列表/保存/删除/新建 | `getMemeoryList` :148、`saveMemory` :170、`batchDeleteMemory` :177、`createMemory` :190 | 已有 | Mockup「记忆审核」流程与此的映射待确认 |
| 工具类型 | `getToolTypes` :184 | 已有待确认语义 | Mockup 工具面板所需元数据（§8：场景/工具清单不能前端写死） |
| 问答流水线场景元数据/系统提示词/变量/依赖 | `/chat/prompt/catalog\|preview\|reload`（PromptController，超管专用）、`getToolTypes` Agent/service.ts:184 | 已有，**前端未接入** | 代审（§7）修订：非后端缺口；P3 接入时确认超管专用语义与流水线需求的匹配 |
| 评测对比 | — | 不做（D4 已决 2026-12-26） | 只做版本管理与实验备注存档 |
| 并发编辑冲突/发布失败回滚 | — | **缺口（范围收窄 2026-12-27）** | 版本创建并发已有 409；缺的是并发编辑期望版本校验（createVersion 无 baseVersion 参数，A/B 双开互覆盖）——P3-2 开工前定方案（计划 §8 专项） |

## 2. 插件域（P3）

| 交互 | 接口（证据） | 状态 | 备注 |
|---|---|---|---|
| 插件列表 | `getPluginList` ChatPlugin/service.ts:11（`filters?: any`） | 已有待确认语义 | 筛选服务端承载（PluginServiceImpl.java:90-120 读 dataSet）；**P3 摸底（2026-12-27）：旧前端发 `model` 字段（ChatPlugin/index.tsx:32）后端读 `dataSet`（PluginQueryReq.java:14）——主题域筛选从未生效；query 无服务端分页（全量返回，小表）；`authCheck` 空壳（PluginServiceImpl.java:174-176）、`deletePlugin` 无鉴权（PluginController.java:46-50）——P3-4 修订项** |
| 保存/删除 | `savePlugin` :4、`deletePlugin` :18 | 已有 | |
| 模型列表/数据集 schema | `getModelList` :24、`getDataSetSchema` :30 | 已有 | |

## 3. 语义建模域（P2/P4/P5，接口集中在 `SemanticModel/service.ts`）

| 交互 | 接口（证据） | 状态 | 备注 |
|---|---|---|---|
| 主题域 CRUD | `getDomainList` :6、`getDomainDetail` :10、`createDomain` :14、`updateDomain` :20、`deleteDomain` :230 | 已有 | |
| 数据源(模型) CRUD | `createDatasource` :26、`updateDatasource` :32、`deleteDatasource` :212 | 已有 | P2/P4b 模型创建向导的字段映射需求 → 缺口确认（§8） |
| 维度 CRUD | `getDimensionList` :38、`saveCommonDimension` :52、`deleteCommonDimension` :64、`getDimensionInModelCluster` :70、`createDimension` :74、`updateDimension` :80、`deleteDimension` :218 | 已有 | 枚举取值（§8）需与 Mockup 对齐确认 |
| 维度别名 AI mock | `updateDimensionAliasValue` :86、`mockDimensionAlias` :92、`mockDimensionDescription` :98、`mockDimensionValuesAlias` :104、`getDictData` :110 | 已有 | |
| 指标 CRUD | `queryMetric` :116、`createMetric` :130、`updateMetric` :136、`deleteMetric` :224 | 已有 | 指标类型枚举（原子/衍生；普通/重要/核心）→ §8 确认 |
| 指标批量操作 | `batchUpdateMetricStatus` :142、`batchUpdateDimensionStatus` :148、`batchDownloadMetric` :154 | 已有待确认语义 | 批量部分失败如何回滚（§8） |
| 指标别名 AI mock | `mockMetricAlias` :164、`mockMetricDescription` :170 | 已有 | |
| 数据备注 | `queryRemarks` :180、`deleteMetricDataRemark` :186、`insertOrUpdateMetircDataRemark` :192 | 已有 | |
| 指标探索数据 | `getMetricData` :198（代审：实为 `getMetric/{id}` 指标详情，非探索查询）、`getDrillDownDimension` :202、`getMeasureListByModelId` :208 | **缺口确认** | 探索页的聚合查询/日期区间/维度下钻/筛选/下载仍无承载接口（§8 专项；Mockup 前端改写数据是演示行为，不能照搬） |
| 指标标签 | `getMetricTags` :176 | 已有 | |
| 资源授权 | `getGroupAuthInfo` :236、`createGroupAuth` :243、`updateGroupAuth` :250、`removeGroupAuth` :257 | 已有待确认语义 | 行级权限后端不支持，本期仅规划态说明（§8） |
| 领域扩展配置 | `addDomainExtend` :264、`editDomainExtend` :271、`getDomainExtendConfig` :278 | 已有 | |
| 数据源连接 rela | `getDatasourceRelaList` :285、`createOrUpdateDatasourceRela` :291、`deleteDatasourceRela` :340 | 已有 | |
| 模型关系 | `createOrUpdateModelRela` :298、`deleteModelRela` :305、`getModelRelaList` :314 | 已有 | 概览画布只读 + 关系表单编辑够用；节点/边数量上限 → §8 确认 |
| 数据集(view) | `createOrUpdateViewInfo` :321、`getViewInfoList` :328、`deleteViewInfo` :334 | 已有 | 关闭公开后按组织/个人授权的字段载体 → 确认 |
| 领域 schema | `getDomainSchemaRela` :346 | 已有 | |
| 数据库连接 | `getDatabaseList` :364、`deleteDatabase` :370、`saveDatabase` :376、`testDatabaseConnect` :383、`executeSql` :397、`getCatalogs` :402 | **整改完成（2026-12-27，切片 p2-fix-secrets-masking）** | 原「现状问题」已修：REST 返回点 password 统一脱敏为 "******"（DatabaseController 三出口），内部 SqlUtils 链保持真实密文；写路径补沿用语义（编辑留空/占位 → 沿用库内密文，新建空密码拒）。SQL 编辑入口的执行权限另确认（仍开放） |
| 术语/标签对象管理 | 前端组件存在（`components/Term/`、DomainManagerTab.tsx:65,71），**service 函数未在 grep 中出现** | **缺口/待补** | AI 下一步从组件内 fetch 调用处补齐（对照表 #4c/4d） |

## 4. 系统与账户域（P5）

| 交互 | 接口（证据） | 状态 | 备注 |
|---|---|---|---|
| 当前用户 | `queryCurrentUser` services/user.ts:7 | 已有 | |
| 用户管理 | `getUserList` :22、`addUser` :28、`updateUser` :40、`deleteUser` :53 | 已有 | |
| 系统配置 | `getSystemConfig` :59、`saveSystemConfig` :65 | 已有待确认语义 | Mockup「设置元数据（类型/默认值/依赖）由后端下发」→ 缺口确认（§8） |
| 修改密码 | `changePassword` :72 | 已有 | |
| 访问令牌 | `getUserAccessTokens` :83、`generateAccessToken` :87、`removeAccessToken` :94 | 已有；**后端脱敏整改项** | 代审（§7）：现状 `getUserTokens`/`getUserToken` 均回传 token 值（DefaultUserAdaptor:312）——前端仍不回显，后端整改为仅创建时返回一次 |
| 登录/注册 | `postUserLogin` Login/services.ts:24、`userRegister` :17 | 已有 | Mockup「任意账号密码可登录」是**演示行为**；CSRF/token 过期刷新策略 → §8 |
| LLM 连接 | `testLLMConn` system.ts:3、`debugLLMConn` :10、`getLlmUsages` :17、`getLlmModelTypeList` :23、`getLlmModelAppList` :29、`getLlmList` :35、`getLlmConfig` :41、`getLlmJsonConfig` :47、`saveLlmJsonConfig` :53 | 已有 | `debugLLMConn` 为 `c34c07ae6` 新增的连接调试能力，P2 需保留进新 UI |

## 5. 全局（P1 壳）

| 交互 | 接口（证据） | 状态 | 备注 |
|---|---|---|---|
| 认证 token 读写 | `TOKEN_KEY` services/request.ts:13–15 ← `common/constants` 按 APP_TARGET 区分 `TME_TOKEN`/`SUPERSONIC_TOKEN` | 已有 | 新应用读写同一 localStorage 键（计划 §3.3）；401 时带 redirect 跳旧登录页（§5.1） |
| 401/403 语义 | 统一错误模型 | **缺口** | 计划 §3.3：401 与 403 分开；403 不跳登录；字段错误落到表单 |
| 菜单显隐 | envEnableList（chat/semantic）、SHOW_TAG、SYSTEM_ADMIN | 已有 | 新壳 route-manifest 需保留等价开关 |
| 全链路调试 trace | `getDebugTrace` chat-sdk service/index.ts:187（GET `/chat/query/{queryId}/debugTrace`）；类型 `QueryDebugTraceRespType`/`TraceNodeType`（chat-sdk common/type.ts:96-118，phases 递归树+artifacts 六类 sql/sql_diff/llm_io/kv/json/text） | **已有（2026-12-28 P6 摸底勘误：原「缺口」不成立）** | 后端 ChatQueryController:133 有实现+契约有路径+SDK 类型齐；真实缺口只剩采样/保留期/导出策略（§8 后端运维项，不阻塞 P6） |
| 错误上报/Web Vitals | — | **缺口** | 计划 §7.2 可观测性；新壳 P1 内实现 |

## 6. Mockup 演示行为清单（不得实现，评审专项检查）

来源：计划 §0 约束 1、§4.1、§11。AI 实现任何切片时逐项对照：

1. 「任意账号密码可登录」——登录走真实 `postUserLogin`（Login/services.ts:24）。
2. 「单页不分页」——列表分页/排序/筛选必须服务端承载，无接口则禁用并说明。
3. 「发布/回滚只弹提示」——必须落到真实版本接口（Agent 域已有 activateAgentVersion 等），失败要真实报错。
4. 「即时生效开关」——先确认后端语义，无接口则显示为不可用并说明，不伪造成功。
5. 「评测对比」——D4 默认不含，仅版本管理与实验备注存档。
6. 「指标探索页前端改写数据出图」——探索查询与下载必须由服务端接口承载。
7. 「权限总览/依赖置灰/连接测试仅提示成功」——逐项确认实际落库。

## 7. 后端评审结论记录

| 日期 | 评审人 | 结论 | 备注 |
|---|---|---|---|
| 2026-12-26 | AI 代审（后端视角，待人工签字） | 逐条对回代码后：4 处需修订——① §4 令牌「仅创建时返回一次」不成立，`getUserTokens`/`getUserToken` 均回传 token 值（DefaultUserAdaptor:312），应改为「后端脱敏整改项」；② §3 数据库连接密码是现状问题而非待确认：`DatabaseResp` 原样返回 config 中的密码（DatabaseConverter:59），AES 密钥/IV 硬编码于 AESEncryptionUtil；③ §1 提示词/场景元数据非缺口：后端已有 `/chat/prompt/catalog\|preview\|reload`（PromptController，超管专用）与 `getToolTypes`，应记「前端未接入」；④ §3 `getMetricData` 实为 `getMetric/{id}` 指标详情，非探索数据接口。另有补充结论：`saveAgent` 更新即自动同步激活版本（AgentServiceImpl:131-143），版本边界以后端 sync 为准；`deleteAgent` 为无引用检查的级联删除（AgentServiceImpl:257-264），确认流程缺口成立。 | 其余抽查与代码一致：版本五接口、记忆四接口、batchUpdateStatus、downloadBatch/metric、getDrillDownDimension、debugLLMConn（确为 c34c07ae6 新增）、TOKEN_KEY/登录证据 file:line 均无误 |
| 2026-12-26 | Wang Kan（同意代审结论） | 四处修订（①②③④）与补充结论均采纳，状态列已同步修订 | 会话内确认；脱敏整改项（令牌回传、数据库密码明文）转入后端整改清单 |
| 2026-12-27 | Wang Kan（同意 AI 摸底修订） | P3 摸底修订随 p3-1 签字采纳：①remark 即候选版本实验备注载体；②「批量设置模型」=客户端改包+一次 createAgentVersion（非批量接口）；③版本五接口全部 requireAdmin；④deleteAgent 无鉴权+级联不含记忆、插件 authCheck 空壳/deletePlugin 无鉴权、createVersion 无期望版本校验——转后端整改/评审清单；⑤旧插件主题域筛选字段不匹配（model vs dataSet）从未生效 | P3-1 任务包（slices/p3-1-agent-list.md）对话内「确认」 |
| 2026-12-28 | Wang Kan（P6 摸底签字，六签字点均按推荐） | §5「全链路调试 trace=缺口」勘误采纳：debugTrace 端点后端有实现+契约在+SDK 类型齐，状态列已改「已有」，真实缺口仅采样/保留期/导出策略；另 P6 摸底发现 SDK 死端点四组（switchQuery/choice/recommend×3/conf.modelList.dataSet/chatQuery——后端零 mapping，SwitchEntity 活挂载现网必 404）转后端挂账清单，前端不迁/禁用占位 | P6 任务包（slices/p6-recon-slicing.md）对话内「确认，均按推荐」 |
