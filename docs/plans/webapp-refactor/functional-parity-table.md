# 功能对照表（AI 初稿，待人工签字）

- 日期：2026-12-26
- 抽取基线：`webapp-refactor` @ `c34c07ae6`（路由清单 `webapp/packages/supersonic-fe/config/routes.ts` 全量 32 个路由条目（含 3 条 redirect），归并为下表 21 行；service 证据以 `grep -n "export ...function"` 全量列出）
- 抽取方法：路由 → 组件目录 → 页签 key → service 函数三层证据，每行附源码位置。**人工只做「处置」列的判断（保留/合并/下线），不做搜集**（计划 §4.2）。
- 处置列默认留空为「待定」。未在本表出现的新 UI 入口不默认删除（计划 §4.2）。

## 1. 路由 × 功能 × 处置对照

| # | 旧路由 | 功能 | 旧组件（证据位置） | service 证据 | 计划归属 | 处置（待签） |
|---|---|---|---|---|---|---|
| 1 | `/chat`、`/chat/mobile`、`/chat/external` | Chat 问答（桌面/移动/外链三种入口，同一组件） | `./ChatPage`（routes.ts:9–31，`layout:false`，env=`chat`） | 经 chat-sdk 内部请求（另见 P6 调试字段矩阵） | P6 | 待定 |
| 2 | `/agent` | 助理管理：列表、AgentForm（2094 行）、版本、工具、记忆 | `./Agent`（routes.ts:38–43） | `Agent/service.ts:4–190`（列表/保存/版本 5 接口/记忆 4 接口/工具类型） | P3 | 保留(P3 第一刀起迁移;任务包 slices/p3-1-agent-list.md,2026-12-27 签;四刀:P3-1 列表/详情骨架→P3-2 版本化→P3-3 工具/记忆/权限/预览→P3-4 插件;P3-1 已完工 2026-12-27;P3-2 问答配置流水线与整包版本化已完工 2026-12-27;P3-3 工具配置转正+记忆管理+权限管理+用户端预览已完工 2026-12-27;P3-4 插件管理已完工 2026-12-27,P3 四刀全闭环) |
| 3 | `/plugin` | 插件管理：列表、编辑 | `./ChatPlugin`（routes.ts:44–49） | `ChatPlugin/service.ts:4–30`（save/list/delete/modelList/dataSetSchema） | P3 | 保留(P3-4 插件管理已完工 2026-12-27;任务包 slices/p3-4-plugin-management.md;筛修正 model 死参→dataSet/行内编辑台/保存体恰 ParamOption+PluginParseConfig 契约) |
| 4 | `/model` → `/model/domain` | 主题域目录 + 领域工作台 | `OverviewContainer.tsx` → `DomainManager.tsx`（routes.ts:57–92） | `SemanticModel/service.ts:6–30`（domain CRUD） | P4a | 保留(P4a 两刀:P4a-1 目录+数据集列表+术语+权限→P4a-2 数据集全页编辑台;**P4a-1 已完工 2026-12-27**,任务包 slices/p4a-1-domain-directory.md;getDomainList 平铺客户端建树,/model 单路由+search params,StatusEnum 勘误 1/2/3) |
| 4a | ↳ 页签 overview | 领域概览（勘误:实为数据集管理页签,constant.ts:101 children=View） | `components/DomainManagerTab.tsx:41` | — | P4a | 保留(P4a-1 数据集管理页签已完工 2026-12-27:搜索+状态筛选+卡片/列表双视图+启停 PUT 整对象+删除两步;新建/编辑入口 P4a-2;关联模型列不做,DataSetResp 不内联) |
| 4b | ↳ 页签 modelManage | 模型列表/模型工作台入口 | `DomainManagerTab.tsx:47` → `ModelManager.tsx`（routes.ts:82–90） | `service.ts:285–346`（datasourceRela/modelRela/viewInfo） | P4b | 保留(P4b-1 已完工 2026-12-27:模型列表+只读画布+关系抽屉+创建/编辑向导+详情骨架 `/model/model/:domainId/:modelId`,任务包 slices/p4b-1-model-directory.md §9 总账 vitest 256/e2e 60+真机只读验收过;勘误:①285–346 中 datasourceRela 三函数零引用死代码,实际列表走 model 组 449–515、画布走 viewInfo/modelRela/getDomainSchemaRela ②ModelCreateFormModal 175 行零引用死代码不迁——创建/编辑统一走 ClassModelTypeModal→ModelCreateForm 913 行两步向导,编辑按 queryType 跳过类型卡 ③画布=只读概览(计划 §5.2+mockup callout 定调,XFlow 已 P0 删除),join 边以 modelRela 结构化数据为真源、viewInfo 存量快照只读容错不写入 ④P4b 拆三刀:4b 本刀(完工)→P4b-2 指标→P4b-3 维度+权限+快照回填) |
| 4c | ↳ 页签 tagObjectManage | 标签对象管理 | `DomainManagerTab.tsx:65` | `service.ts`（tag 相关待补） | P4a（对照 Mockup 确认是否保留） | **下线**（2026-12-26 已签） |
| 4d | ↳ 页签 termManage | 术语管理 | `DomainManagerTab.tsx:71`（`components/Term/`） | `service.ts:844–863`（getTermList/saveOrUpdate/deleteBatch;`/api/semantic/term`） | P4a | 保留(P4a-1 已完工 2026-12-27:快速添加+编辑模态 name/alias/description 恰五键+批量删除两步+queryKey 搜索;relatedMetrics/relateDimensions 旧版 UI 未暴露不写) |
| 4e | ↳ 页签 permissonSetting | 领域权限（按组织/个人授权） | `DomainManagerTab.tsx:77`（`components/Permission/`） | `service.ts:236–262`（权限实际走 DomainReq 内联字段 updateDomain;group 四接口 AuthGroup 属模型权限 P4b） | P4a | 保留(P4a-1 已完工 2026-12-27:双卡+显式保存修正 onValuesChange 即改即存+全量 spread 缺陷,保存体恰十键+dirty 离开守卫;hasEditPermission 门控) |
| 5 | ↳ 模型工作台 页签 metric | 模型内指标管理 | `components/ModelManagerTab.tsx:28–29` | `service.ts:116–208`（metric CRUD/批量状态/批量下载/别名 mock） | P4b→P5 复用 `features/metric/form` | 保留(**P4b-2 已完工 2026-12-27**:指标页签 MetricListTab 服务端分页+批量条+编辑整页两节三定义类型+下钻模态,任务包 slices/p4b-2-metric-editor.md §9 总账 vitest 272/e2e 70+真机只读验收 23/23;勘误:①getModel 顶层无 hasEditPermission——详情页门控真源=域行 getDomainList 缓存 ②metricId 段字面量 'new'(非签时拟 create) ③批量组无删除(legacy extenderList 亦无) ④下载固定近 30 天 DAY 窗口 ⑤批量下载 blob=metric/api 自写 fetch(client 无 blob 能力) ⑥getMetricTags 不调,alias/classifications 手输逗号简化 ⑦tag 批量组 batchCreateTag/batchDeleteTag+getMeasureListOfModel 与备注组不在本环境契约;标签组 SHOW_TAG=false 整组不迁+P5 市场不做) |
| 6 | ↳ 模型工作台 页签 dimension | 模型内维度管理 | `ModelManagerTab.tsx:43–44` | `service.ts:52–110`（dimension CRUD/别名 mock/dictData） | P4b | 保留(**P4b-3 已完工 2026-12-27**:维度页签转正 DimensionListTab 服务端分页+key/敏感度筛选+批量组(启停/删除=status 3/敏感度)+行操作;维度值设置模态签字点 1=A 最小可用 4 端点——值列表 dict/data+行内别名 alias/value+黑白名单 conf PUT+导入开关 conf POST/PUT,裁掉 knowledge/task/* 导入任务组与 ruleList 过滤规则模态;AI 别名/描述 ext.manualAlias|manualDescription 锁守卫;勘误:legacy 列表「创建维度」按钮已注释死代码,创建入口仅画布右键——签字点 2 新控制台纯 edit 不做创建;任务包 slices/p4b-3-dimension-permission.md §9 总账 vitest 302/e2e 80+真机只读验收过) |
| 7 | ↳ 模型工作台 页签 permissonSetting | 模型权限 | `ModelManagerTab.tsx:49–50` | `service.ts:236–262` | P4a | 保留(**P4b-3 已完工 2026-12-27**:模型权限页签转正 ModelPermissionTab——邀请成员卡显式保存修正+dirty 门禁(保存体=getModel 整行 spread+权限五字段防覆盖)+资源授权表 AuthGroup 四接口 queryGroup/createGroup/updateGroup/removeGroup+授权模态列权限仅 sensitiveLevel=2 bizName 数组+行权限 dimensionFilters 数组包裹;mockup 右卡「行级权限(部门过滤)」为规划态演示不迁,行权限真实载体=授权模态 dimensionFilters;真机只读验收过) |
| 8 | `/model/dataset/:domainId/:datasetId[/:menuKey]` | 数据集详情（全宽编辑） | `View/components/Detail`（routes.ts:93–103） | `service.ts:321–344`（createOrUpdateViewInfo/getViewInfoList/delete）+`697–708`（createView/updateView 名带 View 实走 POST/PUT /dataSet,摸底勘误） | P4a | 保留(P4a-2 已完工 2026-12-27:数据集全页编辑台单卡分节单页,任务包 slices/p4a-2-dataset-editor.md;create|edit 双模式 `/model/dataset/:domainId/:datasetId`,new=新建保存 replace;保存体=GET 行基线 spread 防覆盖;智能填充+ext.manualDescription 锁定,快照 stale 顺延 P4b-3(2026-12-27 澄清:datasetDescriptionSync 逻辑全在数据集编辑台非模型表单,随 P4b-3 回填;**已随 P4b-3 落地**:dataset-snapshot-logic 四函数等价移植+stale 提醒条+保存保留未确认差异);menuKey 页签不迁——单页无页签,viewInfo 仅画布 P4b-1) |
| 9 | `/model/metric/:domainId/:modelId/:metricId`、`/model/metric/edit/:metricId`、`/metric/detail/edit/:metricId` | 指标编辑（三个路由共用同一组件） | `SemanticModel/Metric/Edit`（routes.ts:50–56、104–114、152–158） | `service.ts:116–142`（create/update） | P5 | 保留(**P5-1 已完工 2026-12-27**:三路由收口=/model 四段(P4b-2)+两条无 domainId 段别名同挂 MetricEditorPage——router /model children `metric/edit/:metricId`(静态段优先于 :domainId)+/metric children `detail/edit/:metricId`;归位=effectiveModelId/effectiveDomainId 双兜底,params 优先 getMetric 基线行回填(legacy Edit.tsx:86-87 语义);保存回列表按 effective id 拼跳转;真机只读验收过) |
| 10 | `/model/dimension/:domainId/:modelId/:dimensionId` | 维度详情 | `SemanticModel/Dimension/Detail`（routes.ts:115–126） | `service.ts:52–110` | P4b | 保留(**P4b-3 已完工 2026-12-27**:维度编辑台纯 edit 深链四段 router children 第五条;回填=queryDimension POST {ids:[id]};保存体=GET 行基线 spread+alias trim 串+type normalize(categorical/time/partition_time 合法,primary_key 等历史值回退 categorical)+dimValueMaps 基线;dirty 门禁+guarded 离开守卫同 metric-editor 先例;真机只读验收过) |
| 11 | `/metric` → `/metric/market` | 指标市场（搜索/筛选/批量） | `SemanticModel/Metric/Market`（routes.ts:129–144） | `service.ts:116–163`（queryMetric/batchUpdateMetricStatus/batchDownloadMetric） | P5 | 保留(**P5-1 已完工 2026-12-27**:/metric 顶级路由 manifest 9 条;服务端分页 isPublish:1 恒在+key/敏感度/主题域/展示类型(onlyShowMe→createdBy,hasCollect 真机核验生效)+行操作(编辑深链/发布下架/删除两步)+批量条(启停/删除两步/发布/取消发布/下载区间 DAY|MONTH/批量分类 chips,hasAllPermission 门控)+卡片视图 URL search params 替代 localStorage 死开关(摸底勘误:legacy Switch 整块注释);右侧详情台不做=签字点 3) |
| 12 | `/metric/detail/:metricId` | 指标详情 | `SemanticModel/Metric/Detail`（routes.ts:145–151） | `service.ts:198–206`（getMetricData/getDrillDownDimension） | P5（并入探索页） | 保留(**P5-1 已完工 2026-12-27**:探索页=/metric/detail/:metricId;三查询链 settle hydrate(P4b-2 勘误 8 级联版)+定义信息三卡+近7/30/90 select(签字点 2,MDatePicker 不迁)+维度下钻+AND 筛选组(queryDimValue 搜值 datalist)+手写 SVG 折线(showType 判定真机勘误 §10)+明细表+下载 blob+转置即查+queryAuthorization 提示条+下钻模态直落 updateMetric(P4b-2 复用)+收藏星 IndicatorStar 契约;真机只读验收 19/19) |
| 13 | `/tag`、`/tag/market`、`/tag/detail/:tagId` | 标签市场/详情 | `SemanticModel/Insights`（routes.ts:161–186，**受 `process.env.SHOW_TAG` 控制菜单**，routes.ts:166） | `Insights/service.ts`（**空文件 0 行**，实际调用待补） | 对照表专项 | **下线**（2026-12-26 已签：SHOW_TAG 长期关闭、Mockup 无对应入口） |
| 14 | `/login` | 登录（含注册） | `./Login`（routes.ts:188–194，`layout:false`） | `Login/services.ts:17,24`（userRegister/postUserLogin） | P5 | 待定 |
| 15 | `/database` | 数据源连接管理 | `SemanticModel/components/Database/DatabaseTable`（routes.ts:195–200） | `service.ts:364–402`（getDatabaseList/delete/save/testDatabaseConnect/executeSql/getCatalogs） | P2 试点 | 保留(P2 试点;已随 2026-12-26 全表签字,任务包 slices/p2-1、p2-2) |
| 16 | `/llm` | 大模型连接管理 | `SemanticModel/components/LLM/LlmTable`（routes.ts:201–206） | `services/system.ts:3–53`（testLLMConn/debugLLMConn/getLlmList/getLlmConfig/saveLlmJsonConfig 等 9 个） | P2 试点 | 保留(P2 试点;JSON 文本模式保留并升级 CM6;LlmSettingModal 不迁移;任务包 slices/p2-3) |
| 17 | `/system` | 系统设置（**access=`SYSTEM_ADMIN`**，routes.ts:1,211） | `./System`（含 `UserManagement/`） | `services/user.ts:59–65`（getSystemConfig/saveSystemConfig）、`user.ts:22–94`（用户/令牌/密码） | P5 | 待定 |
| 18 | `/` | 根重定向 | redirect `/model`（routes.ts:213–216） | — | P1 壳（保持重定向语义） | 待定 |
| 19 | `/401`、404 | 无权限/未找到页 | `pages/401.tsx`、`pages/404.tsx`（404 无路由，由 Umi 兜底；Spring 侧由 `ErrorPageConfig.java` 兜底） | — | P1 壳 | 待定 |
| 20 | 隐式全局 | 应用壳：布局、菜单过滤（envEnableList chat/semantic）、登录态、token | `app.tsx`（159 行；`layout` 运行时配置 :107；登录跳转判断 :51）、`services/request.ts:13–15`（TOKEN_KEY=`AUTH_TOKEN_KEY`，`common/constants` 按 APP_TARGET 区分 TME/SUPERSONIC） | `services/user.ts:3–20`（query/queryCurrentUser） | P1 壳 | 待定 |
| 21 | 隐式全局 | `document.ejs` HTML 模板、全局样式 | `pages/document.ejs` | — | P1 壳 | 待定 |

## 2. 页签与菜单 key 枚举（AI 已核对，签字时按行确认）

- 领域工作台（`components/DomainManagerTab.tsx:41–77`）：`overview`、`modelManage`、`tagObjectManage`、`termManage`、`permissonSetting`。
- 模型工作台（`components/ModelManagerTab.tsx:28–50`）：`metric`、`dimension`、`permissonSetting`。
- 菜单显隐条件：`envEnableList`（chat/semantic，routes.ts 各行）；`SHOW_TAG`（routes.ts:166）；`access: SYSTEM_ADMIN`（routes.ts:211）。
- URL 状态承载：`menuKey` 同步进 URL（`DomainManager.tsx:14–24`、`ModelManager.tsx:20–24`），新壳按计划 §3.3 继续承载进 React Router search params。

## 3. 死代码与空文件（建议下线，待签字）

| 对象 | 证据 | 建议 |
|---|---|---|
| `SemanticModel/SemanticFlows/`、`SemanticModel/HeadlessFlows/` | 挂载点已注释（`SemanticGraphCanvas.tsx`）；tsconfig/eslint 排除；`@antv/xflow` 不在直接依赖 | **已签（2026-12-26），P0 已删除**（含 tsconfig 排除项与注释导入清理） |
| 空服务文件 5 个（0 行） | `SemanticModel/Metric/service.ts`、`Insights/service.ts`、`SemanticGraph/service.ts`、`Datasource/service.ts`、`System/services.ts` | **已签（2026-12-26），P0 已删除**（删除前已验证零 import 引用，`../service` 均解析到中央 `SemanticModel/service.ts`） |
| `MetricInfoCreateForm.tsx` 双副本 | `components/MetricInfoCreateForm.tsx`（1024 行）与 `Metric/components/MetricInfoCreateForm.tsx`（1022 行），行数相差 2 行 | P4b 收口为单一 `features/metric/form`（计划 §4 批次表） |

## 4. 签字记录

| 日期 | 签字人 | 范围 | 备注 |
|---|---|---|---|
| 2026-12-26 | Wang Kan | 全表处置列：#13 `/tag` 与 #4c tagObjectManage 下线；其余行按计划 §4 归属迁移（保留/合并）；§3 死代码（Flows 目录 + 空服务文件）删除 | 会话内确认（4 项均选推荐项） |
| 2026-12-27 | Wang Kan | #16 `/llm` 处置列：保留(P2 试点)，JSON 文本模式保留并升级 CM6，LlmSettingModal 不迁移；同表 #15 处置列补记为已签（与 2026-12-26 全表签字及 P2-1/P2-2 已完工事实对齐） | P2-3 任务包（slices/p2-3-llm.md）对话内「确认」 |
| 2026-12-27 | Wang Kan | #2 `/agent` 处置列：保留(P3 第一刀起迁移)；P3 四刀划分与 P3-1 范围/新建语义( getModelAppList 合并)/启停修正(updateNonVersionedFields)/Mockup 演示排除、状态与用例共六签字点全过 | P3-1 任务包（slices/p3-1-agent-list.md）对话内「确认」 |
