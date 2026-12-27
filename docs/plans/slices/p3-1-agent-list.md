# 切片任务包:P3-1 助理列表与详情骨架(`/agent` 列表 + `/agent/:agentId` 详情骨架 + 基本信息页签)

- 状态:**完工**(2026-12-27;签字与实施注记见 §9;六门禁 + e2e 13/13 全绿 + 真机验收)
- 日期:2026-12-27 | 计划归属:P3 助理与插件(第一刀/最小可发布竖切) | 模板:`docs/plans/templates/slice.md` | 参考:计划 §5.2 P3 行、§6.2、§7.1;首刀参照 `p2-1-database-list.md`

## 0.b 开工前摸底结论(2026-12-27,源码定案;含能力矩阵 §1 修订依据)

1. **P3 全部端点已在 `openapi.json`**(springdoc 全量扫描):`/api/chat/agent*` 8 路径、`/api/chat/memory/*` 4、`/api/chat/plugin*` 4、`/api/chat/model/getModelAppList`、`/api/chat/conf/getDomainDataSetTree|getDataSetSchema/{id}`;`Agent`/`AgentVersionDO`/`AgentVersionCreateReq`/`AgentVersionDiffResp`/`ChatApp`/`ChatPlugin`/`PageInfoChatMemory` 等 schema 已生成且字段完整。弱类型仅两处:`versionDetail` 响应为 `Map<String,Object>`→`Record<string, object>`(snapshot 结构由前端 `AgentVersionSnapshot` 类型化,Java 源 `AgentVersionSnapshot.java`);`getModelAppList` 为嵌套 `additionalProperties: object`。
2. **矩阵 §1 修订——「候选版本无字段载体→缺口」不成立**:`AgentVersionCreateReq.remark`(:23,实验备注)入库为 `AgentVersionDO.remark`,≤500 字(`AgentVersionServiceImpl.java:387-397`);`activate=false` 即存候选快照(:171-198)。整包不可变语义后端已内建:快照内容永不更新,仅 status 翻转(promote/demote,`AgentVersionServiceImpl.java:247-269`);contentHash 去重 + `created` 标志(:156-163);并发创建 `selectByIdForUpdate`+`DuplicateKeyException`→409(:185-190)。
3. **「批量设置模型」非批量接口(§8 疑问关闭)**:旧实现纯客户端改表单后一次 `createAgentVersion` 整包保存(`AgentForm.tsx:656-686`),无逐条写。P3-2 照此语义。
4. **真缺口(§8 专项,不阻塞本切片)**:①`createVersion` 无 baseVersion 期望校验——A/B 双开基于 v3 并发编辑,A 存→v4 active,B 存→v5 无冲突提示(P3-2 开工前定方案);②`deleteAgent` 无权限校验且级联不含记忆(`AgentController.java:45-49` 无 UserHolder;`AgentServiceImpl.java:257-264` 仅删 versions+chatAppConfig,`chat_memory` 成孤儿)——记后端整改清单;③插件 `authCheck` 空壳(`PluginServiceImpl.java:174-176`)、`deletePlugin` 无鉴权(`PluginController.java:46-50`)。
5. **版本五接口全部 `requireAdmin`**(`AgentVersionPermissionServiceImpl.java:29-35`):非 admin 访问版本列表/详情/diff/创建/激活均 403。P3-2 版本 UI 需呈现无权限态;本切片不涉版本接口。
6. **旧列表启停语义坑(本切片行为修正)**:旧列表开关走 `saveAgent`(PUT 整体,`AgentsSection.tsx:71`)→ 后端自动 `syncActiveVersionFromAgent("API更新")` + `executeAgentExamplesAsync`(示例 LLM 执行副作用,`AgentServiceImpl.java:131-143,272-277`)。新壳启停统一走 `updateNonVersionedFields`(patch 语义:null 跳过,`AgentServiceImpl.java:147-211`;带 `requireAdmin`)。
7. **admin 判定依据**(列表行操作门控,后端无 hasEditPermission 字段,区别于 DatabaseResp):`AgentServiceImpl.checkAdminPermission:558-576` = superadmin/createdBy/admins/adminOrgs。前端启发式 = 当前用户 ∈ {createdBy}∪admins(superadmin 态从 queryCurrentUser 取);org 匹配不做(数据不可得),403 兜底真实呈现。
8. **旧插件主题域筛选静默失效(P3-4 修订项,备忘)**:旧前端发 `model`(`ChatPlugin/index.tsx:32`),后端读 `dataSet`(`PluginQueryReq.java:14`、`PluginServiceImpl.java:96-98`),字段不匹配 → 筛选从未生效。插件 query 为服务端筛选、无服务端分页(全量返回,旧版客户端 20/页,小表)。

## 0. 六项输入齐备度(§6.2 缺一不开工)

| 输入 | 状态 |
|---|---|
| 1. 功能对照表行 | ⚠️ #2 `/agent`、#3 `/plugin` 处置列均「待定」——**开工前置:签字 #2「保留(P3 第一刀)」**(#3 随 P3-4 再签) |
| 2. 能力矩阵行 | ✅ §1 助理域各行;本切片修订(§0.b-2/3/4)随开工 PR 回补矩阵 |
| 3. Mockup 锚点 | ✅ §1.5 列表(ⓋⓌⓍ)+ 详情头部/五页签壳 + basic 页签(ⒽⒾⒿⓀ);演示行为排除见 §3 |
| 4. 契约 | ✅ 本切片 5 端点全在 openapi.d.ts;fixture 见 §4 |
| 5. 状态清单与验收用例 | ✅ §5、§6(AI 草稿,签字即锁定) |
| 6. 模板引用 | ✅ `templates/slice.md`;首刀参照 p2-1(列表竖切同构) |

## 1. 范围

**做**:
- 路由:`/agent`(列表)+ `/agent/:agentId`(详情;`new` 为新建态)入 `migrated-routes.ts`(清单 5→6;Spring 前缀匹配 `ConsoleRouteService.java:68` 使 `/agent` 覆盖 `/agent/123` 深链;`/agent/:agentId` 模式串仅为 router 自检断言,Spring 不消费)
- 列表页(Ⓧ 表格视图先行,卡片视图后置 §8):页头(标题+「共 N 个」计数+搜索名称/描述本地过滤,同 p2-1 全量小表决策)+ 新建按钮;列:名称/描述/状态(启用·禁用+行内启停开关)/更新人/更新时间;行点击 → `/agent/:agentId`
- 行内启停:走 `POST updateAgentNonVersionedFields` 仅 `{id,status}`(§0.b-6 修正);失败状态回滚+真实报错
- 删除:两步确认(P2-1 行内两步模式);确认文案如实写「将级联删除该助理的全部版本记录与场景配置,记忆数据保留」(§0.b-4);非 admin 行(§0.b-7 启发式)操作列禁用
- 详情页骨架:返回(未保存离开拦截,沿用 `AgentDetail.tsx:39-51` 交互)/标题/状态开关(非版本化)/五页签壳;**问答配置、工具配置、记忆管理、权限管理四页签渲染为禁用占位**(tooltip「P3-2/P3-3 迁移中」——五页签是 Mockup 信息架构锚点,占位禁用而非不渲染,防用户以为缺失)
- 基本信息页签(ⒽⒾⒿ,全部**非版本化**字段):名称(必填)/描述/开启输入联想/精简模式/调试信息(精简开启时隐藏)/示例问题(行内增删);显式「保存」按钮走 `updateNonVersionedFields`;dirty 基线对比(纯逻辑抽 `features/agent/basic-dirty.ts`+单测)
- 新建助理(签字点 4):与旧 `handleCreateNewAgent`(`AgentForm.tsx:707-745`)等价——`GET getModelAppList` 合并默认场景模板(prompt 置空)+ toolConfig(simpleMode/debugMode)+ examples → `POST /api/chat/agent` → 后端自动生成 v1 初始版本(`AgentServiceImpl.java:119-124`);成功后跳 `/agent/{id}`
- 提示词语言套件(promptProfile,版本化字段):本切片**渲染为禁用占位**(说明「随问答配置版本保存,P3-2 启用」)——`updateNonVersionedFields` 不持久化该字段,纳入会导致假保存
- 遥测:page_view/load/toggle/save/create/delete action(不含表单内容,prompt 红线)
- 深链:e2e page.route + 真机 `/webapp/agent`、`/webapp/agent/2`

**不做**(归属后续刀):问答配置页签+整包版本化 UI(候选/生效/历史/diff)→P3-2;工具/记忆/权限页签、用户端预览(Ⓛ)→P3-3;卡片/列表双视图(Ⓥ)→P3-2 回补;`/plugin` 插件管理→P3-4;版本接口零调用(requireAdmin 语义 P3-2 处理);「对话测试」入口(P6 前不渲染,Ⓦ);并发编辑冲突方案(§8 专项,P3-2 前定);Mockup 演示行为不实现(§3)。

## 2. 接口 × 交互(以契约为准)

| 交互 | 接口 | 契约证据 |
|---|---|---|
| 列表 | `GET /api/chat/agent/getAgentList` | data: `Agent[]`(默认 VIEWER 过滤,含派生 `promptProfile/debugEnabled/dataSetIds`) |
| 新建 | `POST /api/chat/agent` | body: `Agent`(含 chatAppConfig/toolConfig/visualConfig)→ data: `Agent`(带 id/configVersion) |
| 非版本化保存/启停 | `POST /api/chat/agent/updateNonVersionedFields` | body: `Agent` 子集(null 跳过)→ boolean;非 admin 403 |
| 删除 | `DELETE /api/chat/agent/{id}` | 路径参数 id → boolean;级联语义见 §0.b-4 |
| 默认场景模板(新建) | `GET /api/chat/model/getModelAppList` | data: `Record<appKey,{name,description,enable,prompt}>`(无密钥字段) |

**安全注记(红线)**:①Agent/ChatApp 结构不含密钥字段,无脱敏面;②prompt 内容(系统模板/自定义)不渲染进本切片 UI、不进 telemetry、不进 fixture(P3-2 场景编辑才是 prompt 消费方);③删除/保存失败真实报错,不伪造成功;④非 admin 写操作 403 呈现,不隐藏失败。

## 3. Mockup 锚点与排除(docs/ui/supersonic_redesign_mockup.html §1.5、详情区)

- Ⓧ 列表页头(标题+计数徽标+搜索)+ 表格行内启停 → 做;Ⓥ 卡片/列表双视图 → 后置(P3-2 回补);Ⓦ 卡片「对话测试」→ 不渲染(P6 前无 chat 深链目标)。
- 详情头部:返回/标题/启停开关/未保存徽标 → 做;「版本历史」按钮 → 不渲染(P3-2);「保存草稿」措辞 → 不采用,后端语义为候选版本 snapshot,P3-2 统一「存为候选版本」。
- 五页签壳:basic 可用,qa/tools/memory/perm **禁用占位**。
- basic Ⓗ 开关卡片(标题+说明行)Ⓘ Ⓙ 示例问题序号+行内编辑 → 做(示例右侧实时预览缩略为表单内展示);Ⓚ 权限收口 → admins/viewers 输入**不在本页签**(P3-3 权限页签承载),避免双入口;Ⓛ 用户端预览 → P3-3。
- **演示行为排除**:①权限总览「自动保存状态」(Ⓤ)——违反计划 §3.3 显式保存,永久排除;②「发布/回滚只弹提示」——版本接口 P3-2 接真实语义,失败真实报错;③Mockup 数据联动(列表计数随演示脚本变化)不实现;④任意登录(矩阵 §6-1)。

## 4. 契约 fixture(MSW,脱敏)

扩展 `src/mocks/`:`agent-fixtures.ts` 3 条助理(status 0/1 各备、isOpen true/false 各备、admins 含/不含当前用户、 createdBy 区分)覆盖权限启发式;`getModelAppList` 返回 2 个场景模板(prompt 一律空串,红线);`POST agent` 有状态副本新增、`updateNonVersionedFields` 有状态副本改 status/name、`DELETE` 有状态副本移除(p2-1 教训);`updateNonVersionedFields` 对 `FORBIDDEN_ID` 返回 403。单测(msw/node)与 e2e(page.route)共用。

## 5. 状态清单(计划 §4.1 逐项)

| 状态 | 表现 |
|---|---|
| 列表加载中 | 表格骨架 |
| 列表空 | Empty +「新建助理」引导 |
| 列表失败 | 错误态+重试+`action('agent.load','fail')` |
| 列表正常 | 表格;计数徽标=data.length |
| 启停中 | 行级 loading 防重复提交 |
| 启停失败 | message+开关回滚+`action('agent.toggle','fail')` |
| 详情加载/失败 | 骨架 Spin / 错误态+重试;404(agentId 不存在)提示回列表 |
| 编辑中(dirty) | 「保存」可点+返回拦截激活 |
| 保存中/成功/失败 | 按钮 loading / 刷新基线+`action('agent.save','success')` / message+`fail`(403 呈现无权限文案) |
| 新建中/成功/失败 | loading / 跳 `/agent/{id}`+提示 v1 / message+留编辑态 |
| 删除确认/中/成功/失败 | 两步确认(含级联文案)/行 loading/列表刷新/失败真实报错 |
| 无 admin(行) | 操作列禁用(启发式),tooltip 说明 |
| 未保存离开 | Modal 确认(放弃并返回/留在当前页) |

## 6. 验收用例(Given/When/Then,AI 草稿)

1. **(e2e)列表渲染**:GET 返回 3 条 → 表格 3 行、计数徽标、启停开关状态、搜索「名称关键词」本地过滤到 1 行。
2. **(单测)启停**:切开关 → `updateNonVersionedFields` 请求体仅含 `{id,status}`(断言无 chatAppConfig/toolConfig 泄入);成功后列表刷新;403 → 开关回滚+错误态。
3. **(e2e)新建**:新建 → `/agent/new` 详情骨架(四页签禁用占位、promptProfile 禁用占位);填名称/描述/示例 → POST body 含名称+空 prompt 的默认场景模板;成功跳 `/agent/{id}`,configVersion=1 提示。
4. **(e2e)详情回填与保存**:打开 `/agent/2` → 名称/描述/开关/示例回填;改描述 → 保存 → 请求体 `{id,description,...非版本化字段}`、**不含** promptProfile/chatAppConfig;基线重置(dirty 消失)。
5. **(单测)未保存拦截**:改名称 → 点击返回 → 确认弹层;「放弃并返回」不写库且回列表;「留在当前页」停留。
6. **(e2e)删除**:admin 行两步删除 → DELETE 发出、文案含「版本记录」字样、列表刷新;失败档(FORBIDDEN_ID)→ message+列表不变+telemetry fail。
7. **(e2e)深链**:直接访问 `/webapp/agent/2` → Spring 分流进新壳并回填详情;`/webapp/agent` → 列表。
8. **(单测)权限启发式**:当前用户非 creator/非 admins → 操作列禁用;superadmin fixture → 可操作。
9. **(单测)红线断言**:全部 fixture prompt 为空串;telemetry 事件 payload 无表单内容字段;DOM 无「******」以外敏感值(本域无密钥,防回归占位)。
10. **Playwright 关键路径**:用例 1/3/4/6/7 进 CI。

## 7. 交付物与 DoD(计划 §7.1)

- 路由:`/agent`(+详情模式串)入 migrated-routes(5→6,route-manifest 同步,漂移门禁过);列表/详情懒加载独立 chunk + size 预算新条目;首屏 270KB 不动(**entry 预算注意**:zh-CN 共享词典现有 151 行,P2-3 后 entry 7KB 贴顶,本切片约 +45 key → 若 entry 超 7KB,按 p2-3 先例报实测总账申请子项调整,总账不动)。
- 代码:`features/agent/`(api.ts/constants.ts 叶子模块/agent-list-page/agent-detail-page/basic-dirty.ts 纯逻辑+单测);照抄 features/llm 模式。
- 基建:无新前置(复用 query client/MSW/telemetry/两步确认模式)。
- 遥测:§5 埋点齐;错误路径 telemetry.jsonl 可验;payload 无表单内容。
- 测试:单测(权限启发式/dirty/启停体)+ MSW 集成 + Playwright 用例 1/3/4/6/7;lint/typecheck/test/e2e/build 双 target/size/manifest 漂移门禁全绿。
- 回退:分流清单驱动——`s2_console=legacy` 或清单移除 `/agent`,零部署回退;旧版 `/agent` 入口不受影响(两套并存,旧版功能冻结)。
- 矩阵回补:§0.b 修订(remark 载体/批量设置模型/deleteAgent 整改项)随开工 PR 记入 capability-matrix.md;parity #2 处置列更新为「保留(P3-1 起迁移)」。

## 8. 后续(P3 切刀路线,签字点 2)

1. **P3-2 问答配置与整包版本化**(P3 核心):流水线页签(横向分组+场景编辑+批量设置模型+依赖提示)+ 版本闭环(存为候选/保存并生效/版本历史抽屉/diff/激活,全部 requireAdmin 语义)+ 并发编辑冲突方案定案 + 纯逻辑抽测第一批(§0.c)+ 卡片视图回补。
2. **P3-3 工具/记忆/权限/预览**:工具页签(ToolModal→编辑台)、记忆页签(pageMemories 服务端分页+审核)、权限页签(admins/adminOrgs/viewers/viewOrgs/isOpen 显式保存)、用户端预览(Ⓛ)、纯逻辑第二批。
3. **P3-4 插件管理**:`/plugin` 列表(改发 `dataSet` 筛选,§0.b-8)+ 行内编辑台(⓷);parity #3 处置列随签。
4. 遗留挂账:deleteAgent/deletePlugin 鉴权与级联整改、插件 authCheck、createVersion 期望版本校验(后端评审清单,P3-2 前逐项给结论)。

## 9. 实施注记(2026-12-27 完工回填)

**验证结果**:六门禁全绿(typecheck app+e2e 双 tsconfig / eslint+stylelint / vitest 84 测含 agent 域 24 / build 双 target(`tsc -b` app+node 工程引用 + vite build)/ size-limit / manifest 漂移仅预期 `/agent` 新增);Playwright e2e 13/13(agent 用例 1/3/4/6/7 + database 回归 4 条 + llm 回归 4 条,dev server 8794 由 webServer 自动起)。

**实施 delta 与发现**:

1. **详情路由实现(e2e 抓出的坑)**:顶层 `/agent` 声明式嵌套 `index`+`:agentId` 子路由(router.tsx),**不用**组件内 `<Routes>` 二次嵌套——初版做法中外层 `/agent` 是叶子路由,深链 `/agent/2` 在外层就匹配不到,react-router 直接抛 404(Unexpected Application Error),内层 Routes 根本没机会挂载。清单仍只登记 `/agent`(5→6,与签字一致);模式串 `:agentId` 只存在于 router children,Spring 不消费。
2. **entry 预算子项调整(有意识决策,总账不动,§7 预案兑现)**:agent 域 60 条 i18n key 进共享词典 zh-CN.ts(进 entry chunk),entry 实测 gzip 7.39 KB,超 7 KB 子项 389 B → 上调至 8 KB(P2-3 同款先例);首屏合计 267.86 KB / 270 KB 内。新 chunk 实测 gzip:列表 1.98 / 详情 3.04 / 路由壳(agent-routes 已并入 router,最终产物无此 chunk)——列表/详情独立 chunk 成立。
3. **删除确认「行内两步」→「模态两步」**:级联确认文案(版本记录+记忆保留)需要展示空间,表格操作列放不下;两步确认语义不变(无意外单击删除)。单测与 e2e 均断言文案含「版本记录」「记忆数据保留」。
4. **fixture 3 条 → 4 条**:FORBIDDEN_ID(=4)需要「启发式通过但后端 403」独立占位,与非 admin 行(id 3,操作列禁用)分开——权限启发式四象限全覆盖:admins 成员(id 1)/创建人(id 2)/无权限禁用(id 3)/403 兜底真实报错(id 4)。
5. **MSW 请求体捕获坑**:`server.events.on('request:match')` 在本版 msw 不触发,用 `'request:start'` + `request.clone().json()`;有状态副本跨用例残留维持 P2-3 已知约束——失败档用例排在成功档(变更副本)之前。
6. **行为修正落地**:列表/详情启停均走 `updateNonVersionedFields` 仅 `{id,status}`(单测断言请求体键集恰为 id+status);保存体八键契约(无 promptProfile/chatAppConfig 泄入)单测+e2e 双断言;新建模板 prompt 全空串(fixture 静态断言+请求体断言,红线)。

**真机验收记录(2026-12-27)**:dist → `dist-run/.../conf/webapp-next`(classpath 首位覆盖,同 P2-3)→ 9080 起服 ~40s;IAB 登录态(legacy 登录页 AES-ECB 链路,admin JWT)。`/webapp/agent` 深链:Spring 分流进新控制台(routing decision=new),真实种子 3 条(超音数/企业/艺人分析助手,createdBy=admin,开关可操作);`/webapp/agent/2` 详情:标题/头部启停开关/五页签壳(问答/工具/记忆/权限禁用+迁移中 tooltip)/名称描述输入联想调试信息 4 条真实示例问题全回填/promptProfile 禁用占位(P3-2 启用)/保存禁用(干净基线);telemetry.jsonl 32 事件(routing new ×2 + `agent.page_view` + ttfb/fcp vitals,payload 无表单内容);种子零变更(本会话零写调用,列表 updatedAt 为启动种子同步时间戳)。
