# 切片任务包:P3-3 工具配置转正 + 记忆管理 + 权限管理 + 用户端预览(`/agent/:agentId` 工具/记忆/权限三页签 + Ⓛ预览 + Ⓚ摘要 + 纯逻辑第二批)

- 状态:**已签字,开工**(2026-12-27 用户对话内「同意执行」——六签字点全过,同会话确认 `.mimosa/` 入 .gitignore 不清空;签字即锁定 §5/§6;实施注记见 §9)

## 0.b 开工前摸底结论(2026-12-27,源码定案)

1. **工具 wire 格式(后端类定案)**:`toolConfig` JSON 字符串 `{tools:[AgentTool]}`;`AgentTool={id,name,type}`,`DatasetTool` 扩展 `dataSetIds:List<Long> + exampleQuestions:List<String>`,`PluginTool` 扩展 `plugins:List<Long>`(chat/server/agent/AgentTool.java|DatasetTool.java|PluginTool.java|ToolConfig.java)。**后端 `AgentToolType` 枚举只有 `DATASET("Text2SQL数据集")` 与 `PLUGIN("第三方插件")`**;旧前端 type.ts 的 NL2SQL_RULE/NL2SQL_LLM 四枚举与 ToolModal 的 queryTypes(查询模式)分支是死载体——getToolTypes 只返回两键,ToolModal 实际只会渲染两种表单;queryModes/modelIds 字段后端类不存在。
2. **工具是版本化的**:AgentVersionSnapshot={promptProfile,toolConfig,chatAppConfig};旧版版本条 `showUnifiedVersionBar` 含 tools 页签(showCandidateAction 也含),而 **memory/permission 页签隐藏版本条**(AgentForm.tsx:1826-1831)——记忆与权限非版本化的旧版语义与此一致。工具变更提示文案「变更将与问答配置一起作为整包版本保存」(ToolsSection.tsx:89)。
3. **工具三个数据源**:`GET /api/chat/conf/getDomainDataSetTree`(ItemResp{id,parentId,name,type:DOMAIN|DATASET,children},旧版加「默认 -1」伪节点);`POST /api/chat/plugin/query`(插件列表);`GET /api/chat/agent/getToolTypes`(Map 两键)。PLUGIN 选中后旧版自动以插件名填工具名(ToolModal.tsx:176-181)。
4. **记忆全链**:`POST /api/chat/memory/pageMemories`(PageMemoryReq{chatMemoryFilter{agentId,question,status,llmReviewRet,humanReviewRet,unreviewedOnly,…},current,pageSize≤MAX 100,sort,orderCondition},PageInfo 返回);`POST updateMemory`(**部分更新:null 字段不动**;status=ENABLED 时写入向量库作样例召回+相似问题推荐,ENABLED→DISABLED/PENDING 时移出——MemoryServiceImpl.java:77-124);`POST batchDelete{ids}`;`POST createMemory`(后端**硬编码 humanReviewRet=POSITIVE**,ChatMemoryCreateReq{agentId,question,dbSchema,s2sql,status})。行字段:question/dbSchema/s2sql/llmReviewCmt/llmReviewRet(POSITIVE|NEGATIVE)/humanReviewCmt/humanReviewRet/status(PENDING|ENABLED|DISABLED)/createdBy/updatedBy/createdAt/updatedAt。旧版=EditableProTable 行内编辑+四筛选+批量删除+新增模态;**ENABLED 行锁定编辑**(disabled)。四个接口均无 agent 级鉴权(仅登录态,MemoryController)。
5. **权限全链**:保存走 **updateAgentNonVersionFields 的 patch 语义**——后端支持 admins/viewers/adminOrgs/viewOrgs/isOpen(AgentServiceImpl.java:191-206);**旧版 onValuesChange 即自动保存、无保存按钮**(PermissionSection.tsx:66-72);isOpen=1(公开)隐藏 viewOrgs/viewers。人员选择=GET /api/auth/user/getUserList(UserItem{id,name,displayName,email});组织树=GET /api/auth/user/getOrganizationTree(Organization{id,name,fullName,subOrganizations},standalone 静态四节点 SuperSonic/Hr/Sales/Marketing,DefaultUserAdaptor:59-69)。
6. **Ⓛ预览=纯前端示意卡**:name/desc/示例问题 chips/联想开关/标签(结果需用户确认·精简模式|显示调试信息),随表单实时变化(mockup:4032-4044);「对话测试」按钮属 P6 不做。
7. **Ⓚ权限摘要**:基本信息右侧收口卡——「当前范围:全员公开|指定范围(n 管理员 · n 使用者)」+「前往权限管理 →」切换页签(mockup:4063-4066)。
8. **console 现状**:五页签中工具/记忆/权限 disabled+「后续切片迁移中」tooltip(P3-1);Agent(生成契约类型)已含 toolConfig/admins/adminOrgs/viewers/viewOrgs/isOpen;api client `request<T>(path,RequestInit)` 无 params 支持,query 手拼 encodeURIComponent;qa 页签左列表右编辑台 5fr/6fr 布局与 s2-modal/s2-toggle 模式可直接复用;versionedDirty 管道(qa)已建,工具并入即可。

## 0. 六项输入齐备度(§6.2 缺一不开工)

1) parity #2 处置列=保留(P3 四刀,P3-2 已完工)✓;2) 后端契约:记忆四接口+工具三数据源+权限两选择器数据源全部在库可读 ✓;3) Mockup 锚点 ⓃⓄⓀⓁ+排除项(对话测试=P6、演示数据不实现)✓;4) fixture:记忆行/数据集树/插件/用户/组织树脱敏构造 ✓;5) 预算预案(§7)✓;6) 并发语义:工具并入既有前端乐观校验管道,记忆/权限非版本化无并发缺口(updateMemory 部分更新天然幂等;权限显式保存+离开守卫)✓。

## 1. 范围

- **工具配置页签转正**:左工具卡片列表(Ⓝ:类型/名称/绑定数据集或插件名/示例数透出)+右行内编辑台(Ⓞ,qa 同款布局);类型按后端契约**仅 DATASET/PLUGIN**(NL2SQL_RULE/NL2SQL_LLM 死类型不实现,历史数据若有则卡片只读透传原 type 字符串,不提供编辑);删除两步确认;新增=编辑台新建态。**工具变更并入整包版本管道**:dirty 并入 versionedDirty(与 qa 合并计数),版本条/保存并生效/存候选/并发弹窗/抽屉 diff(toolConfigDiff 已有)全链复用;非 admin 只读。
- **记忆管理页签**:服务端分页表格(current/pageSize/orderCondition/sort)+四筛选(用户问题/LLM 评估/管理员评估/状态)+行编辑模态(ENABLED 行锁定)+新增模态+批量删除两步;无版本条(旧版同款);非 admin 只读降级。
- **权限管理页签**:显式「保存权限」按钮+dirty 徽标+离开守卫(**修正旧版 onValuesChange 自动保存**);isOpen 公开开关联动隐藏 viewOrgs/viewers;人员多选(本地过滤)+组织树多选;无版本条;非 admin 只读降级(admin 能编辑范围=旧版权限启发式,沿用 canEditAgent)。
- **Ⓛ用户端预览卡**(基本信息页签右侧)+**Ⓚ权限摘要卡**(随 Ⓛ 同列):纯前端随表单实时变化。
- **纯逻辑第二批**:parseTools/serializeTools(键集白名单)/normalizeToolsForCompare(工具 dirty);记忆状态→徽标映射;权限范围摘要文案。全部独立 .ts+单测。
- **排除**:对话测试/预览对话跳转(P6);记忆向量库前端模拟(后端语义);mockup 演示数据与 NL2SQL 死类型;权限「随版本发布」mockup 语义(实际非版本化,以契约为准);记忆接口鉴权(后端现状,挂账不改)。

## 2. 接口 × 交互(以契约为准)

| 交互 | 接口 | 要点 |
|---|---|---|
| 工具列表+编辑 | 无独立接口(读 agent.toolConfig JSON) | saveAgent/updateNonVersionedFields 的 toolConfig 均为整串;**版本化保存走 POST /versions 的 toolConfig 字段**(P3-2 已通) |
| 数据集树 | GET /api/chat/conf/getDomainDataSetTree | 平铺渲染 DOMAIN 缩进 DATASET,「默认(-1)」伪节点置顶 |
| 插件列表 | POST /api/chat/plugin/query | body {};插件单选,选中自动填工具名 |
| 工具类型 | GET /api/chat/agent/getToolTypes | 两键映射 label;不硬编码(契约为准) |
| 记忆分页 | POST /api/chat/memory/pageMemories | current/pageSize/sort/orderCondition;筛选四项;PageInfo{list,total,pageNum} |
| 记忆行存/启停 | POST /api/chat/memory/updateMemory | 部分更新体:{id,status,humanReviewRet,humanReviewCmt,dbSchema,s2sql}(仅可编字段);ENABLED 锁定 |
| 记忆新增 | POST /api/chat/memory/createMemory | {agentId,question,dbSchema,s2sql,status};humanReviewRet 后端自置 POSITIVE |
| 批量删除 | POST /api/chat/memory/batchDelete | {ids};两步确认 |
| 权限保存 | POST /api/chat/agent/updateNonVersionedFields | 保存体恰 {id,admins,adminOrgs,viewers,viewOrgs,isOpen};空数组显式传 |
| 人员/组织选择 | GET /api/auth/user/getUserList;GET /api/auth/user/getOrganizationTree | 平铺多选本地过滤;树多选 |

## 3. Mockup 锚点与排除(supersonic_redesign_mockup.html)

- 采纳:Ⓝ 卡片透出绑定信息;Ⓞ 行内编辑台(替代弹窗);Ⓚ 权限收口摘要;Ⓛ 预览卡随表单实时变化;工具类型筛选(全部/数据集/插件 chips——本地过滤)。
- 排除:NL2SQL_LLM/NL2SQL_RULE 类型选项(契约两类型);「对话测试」(P6);mockup 权限「随版本发布」badge 语义;演示占位数据。

## 4. 契约 fixture(MSW,脱敏)

- memoryRowsFixture(5 行覆盖三状态×两评估结果;question/dbSchema/s2sql 全占位串如「占位问题 1」「占位 schema」「SUM(占位指标)」);有状态副本+resetMemoryRows(P3-2 resetVersionRows 同款)。
- datasetTreeFixture(1 DOMAIN 2 DATASET 层级)+「默认 -1」;pluginListFixture(2 条);userListFixture(admin/jack/tom 带 displayName);orgTreeFixture(SuperSonic 树 4 节点,与 DefaultUserAdaptor 同构)。
- handlers:记忆四接口+工具三数据源+权限两选择器;pageMemories 有状态副本支持筛选/分页真实语义(服务端过滤 pageSize 截断在 MSW 里如实模拟)。
- 红线:fixture 零 prompt 值/零真实 SQL/零密钥;versionRows 沿用 P3-2。

## 5. 状态清单(计划 §4.1 逐项)

- 工具页签:toolsDraft(toolConfig JSON 解析)/selectedToolId/editor 新建态/类型筛选 chips/toolsDirty(并入 versionedDirty)/保存(版本管道)/删除两步/非 admin 只读。空态:无工具卡提示+新增入口(可编辑时)。
- 记忆页签:rows/total/current/pageSize/筛选四项/loading/编辑行/新增模态/删除勾选集/批量两步/保存中/错误四态(骨架/错误/空/列表)。ENABLED 行锁定。
- 权限页签:permDraft(admins/adminOrgs/viewers/viewOrgs/isOpen)/permDirty/保存中/isOpen 联动显隐/保存成功·失败文案/非 admin 只读。
- ⓁⓀ:随 basic 表单状态实时(name/desc/examples/enableSearch/enableFeedback/simpleMode|debugMode)+范围摘要(公开|指定范围 n·n)。
- 页签启用:tools/memory/perm 三 tab 去 disabled;版本条按页签显隐(basic/qa/tools 显示,memory/perm 隐藏);离开守卫覆盖三页签 dirty。

## 6. 验收用例(Given/When/Then,AI 草稿;e2e 编号沿用 agent.spec 顺延)

1. **(单测)parseTools/serializeTools 往返一致**;键集白名单:DATASET 恰 {id,name,type,dataSetIds,exampleQuestions}、PLUGIN 恰 {id,name,type,plugins};未知类型与多余键剥离(防历史脏数据泄入)。
2. **(单测)normalizeToolsForCompare**:顺序无关(数组重排不误报)、字段值归一;示例问题增删/数据集增删判 dirty。
3. **(单测)记忆徽标映射 + 权限范围摘要文案**(公开/指定范围 n·n)。
4. **(e2e)用例 13 工具页签**:卡片透出(类型/名称/数据集名/示例数);编辑台选中回填;版本条显示且工具 dirty 计数进「保存并生效(n)」。
5. **(e2e)用例 14 工具整包保存**:改工具→保存并生效→POST /versions body.toolConfig JSON 解析后恰 {tools:[…]};DatasetTool 键集白名单;qa+工具同时 dirty 时计数合并。
6. **(e2e)用例 15 记忆**:分页+筛选(question/状态);行编辑模态保存体恰 {id,status,humanReviewRet,humanReviewCmt,…} 仅可编键;ENABLED 行输入禁用;批量删除两步;页签无版本条。
7. **(e2e)用例 16 权限**:isOpen 开→viewOrgs/viewers 隐藏;保存体恰 {id,admins,adminOrgs,viewers,viewOrgs,isOpen};成功文案;Ⓚ摘要卡+前往按钮切页签;权限 dirty 触发离开守卫。
8. **(e2e)用例 17 预览卡**:改名称/示例问题/联想开关→Ⓛ实时同步;标签按开关渲染。
9. **(e2e)用例 18 非 admin**:三页签只读(工具编辑台禁用/记忆无操作列/权限禁用)+tools 页签版本条隐藏(无版本能力时)。
10. **(单测)红线**:telemetry payload 断言无 question/dbSchema/s2sql/工具 JSON 值;fixture 静态断言零真实 SQL。
11. **(e2e)回归**:用例 1-12 不回归(qa/版本/列表全链)。
12. Playwright 关键路径:用例 13/14/15/16/17/18 进 CI。

## 7. 交付物与 DoD(计划 §7.1)

- **预算预案**:detail chunk 12.06→预计 ~22-28KB(工具编辑台+记忆表格+权限选择器+预览卡)→**预算 20→30KB**;entry 9.37→~10.3KB(新增 ~80 i18n key)→**预算 10→11KB**;均按 P2-3/P3-1/P3-2 先例**完工时报实测总账申请子项调整,总账 270KB 不动**;若 detail 超 30KB,记忆表格拆独立懒 chunk(兜底预案)。
- 代码:`features/agent/tools-logic.ts`、`memory-api`(并入 api.ts)、`agent-tools-tab.tsx`、`agent-memory-tab.tsx`、`agent-permission-tab.tsx`、`agent-preview-card.tsx`;复用 qa 页签布局/s2-modal/两步确认/versionedDirty 管道。
- 基建:无新前置(api client/MSW/telemetry/守卫模式全复用)。
- 测试:单测(纯逻辑第二批)+MSW 集成+Playwright 用例 13-18;lint/typecheck/test/e2e/build 双 target/size/manifest 漂移门禁全绿(manifest 应零漂移——路由未变)。
- **真机验收**:9080 深链只读导航(记忆页签真实种子列表或真实空态、工具页签真实 toolConfig 回填、权限页签真实 admins+组织树+用户列表);**写路径真机验收默认不做**(种子零接触红线,写路径由 e2e/单测覆盖)。
- 回退:分流清单不变(路由未增);`s2_console=legacy` 零部署回退不变。
- 矩阵/parity:完工后 parity #2 处置列补「P3-3 已完工」。

## 8. 后续(P3 剩余切刀)

1. **P3-4 插件管理**:`/plugin` 列表(改发 `dataSet` 筛选)+行内编辑台;parity #3 处置列随签。
2. 遗留挂账(后端评审):deleteAgent/deletePlugin 鉴权与级联、插件 authCheck、createVersion 期望版本校验、记忆接口 agent 级鉴权缺失(本刀摸底新发现,挂账不改)。

## 9. 实施注记(完工后回填)

(未开工)
