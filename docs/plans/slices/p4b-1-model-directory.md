# 切片任务包:P4b-1 语义建模·模型目录与创建向导(modelManage 页签:列表+只读画布+模型 CRUD 向导;功能对照表 #4b)

- 状态:**已完工**(2026-12-27 用户「确认」六签字点;实施+六门禁+e2e 60/60+真机只读验收全过,§9 注记已回填)

## 0. 开工前摸底结论(2026-12-27,源码定案;legacy 路径=webapp/packages/supersonic-fe/src/pages/SemanticModel/,parity 表写的短前缀 supersonic-fe/ 实为该目录)

1. **modelManage 页签真实形态**(DomainManagerTab.tsx:47-61):页签内容按 `showModelType` 二态切换——`list`=OverView(=ModelTable 裸包装,19 行)、`canvas`=SemanticGraphCanvas(43 行壳→SemanticGraph);**右上 Radio「列表/画布」切换**(仅 modelManage 页签显示,DomainManagerTab.tsx:107-125)。P4a-1 摸底时记的「modelManage 页签不渲染 P4b 补位」指的就是本页签。
2. **模型列表契约**(ModelTable.tsx,308 行):数据源 `GET /api/semantic/model/getModelList/{domainId}`(P4a-1 已建域缓存;**legacy 列表纯客户端 name includes 过滤**,无服务端搜索参数);列=ID/模型名(点击→toModelList 进模型工作台)/英文名/状态/创建人/描述/更新时间;操作=编辑(→向导)/启停/删除两步;启停与批量同端点 `POST /model/batchUpdateStatus {ids, status}`(StatusEnum 1|2|3 与 P4a-1 勘误一致);删除 `DELETE /model/deleteModel/{modelId}`;**成功后 window.location.reload() 硬刷**(新实现改 invalidate)。无 hasEditPermission 之外的门控字段;「创建模型」按钮 toolBar 常驻。
3. **创建/编辑统一走向导**,且**无轻量表单**:`ModelCreateFormModal.tsx`(175 行,name/bizName/description 三键版)经 grep **零引用=死代码**,不迁;编辑按钮→ClassModelTypeModal→`queryModelDetail` 按 `modelDetail.queryType` 分流——`table_query`→快速模式表单、否则 SQL 模式表单(**编辑跳过类型选择卡**);新建→先弹「快速创建/SQL脚本」两张类型卡(ClassModelTypeModal.tsx:93-145)再进对应模式。
4. **向导本体**(Datasource/components/ModelCreateForm.tsx,913 行):两步 Steps——步骤 0=ModelBasicForm(databaseId/catalog/dbName/tableName 快速模式选库表;name/bizName/alias/描述+`mockModelDescription` AI 描述填充按钮;drillDownDimensions 编辑态)、步骤 1=ModelFieldForm(字段表格:字段名/类型/语义类型/扩展配置(agg/dateFormat/timeGranularity/别名)/快速创建勾选 isCreateDimension|isCreateMetric)。保存体=`POST /model/createModel | /model/updateModel`(ModelController.java:54/70 确认):基本信息键 + `domainId` + `filterSql` + `modelDetail{queryType, tableQuery('db.table'|'catalog.db.table'), sqlQuery, sqlVariables[], fields[]}` + `fieldsClassify{identifiers[],dimensions[],measures[]}`(按字段语义类型分组)+ `fields[{fieldName,dataType}]` + `tagObjectId`。字段源:快速=选表取列、SQL=executeSql 执行结果列(S前置 SqlSide/SqlParams 编辑 SQL 变量)。
5. **AI 智能填充是真后端能力**(红线澄清,ModelController.java:78 确认):`POST /model/smartFillFields`(请求体含 databaseId/queryType/tableQuery|sqlQuery/sqlVariables/fields[]/fillNames|fillDescriptions|fillAliases 三开关/includeSampleData/overwriteExisting)按 LLM 回填字段名称/描述/别名,另有 `ModelSmartFillWizardModal` 向导化批量填充;`POST /model/mockModelDescription` 按模型基本信息生成描述。均为真 LLM 能力可迁。
6. **删字段影响预检**:`POST /model/getUnAvailableItem {modelId, fields[]}`(ModelController.java:132)返回受影响的 metricResps/dimensionResps→弹提示模态(EffectDimensionAndMetricTipsModal),确认后才放行保存。属编辑向导步骤 1 行为。
7. **语义画布**(SemanticGraph/index.tsx,956 行):G6 TreeGraph mindmap 布局;树数据=`GET /viewInfo/getDomainSchemaRela/{domainId}`(返回 [{model, dimensions[], metrics[]}],前端 formatterRelationData 转树,root=域名);**边=模型间 join 关系**,anchor 拖拽建边→`saveRelationConfig` 把边数组 JSON 存 `POST /viewInfo/createOrUpdateViewInfo {id?, domainId, type:'modelEdgeRelation', config:JSON.stringify(edges)}`(每域一条,P4a-2 移交的 viewInfo 端点唯一消费方);关系详情编辑=ModelRelationFormDrawer(259 行)走 modelRela CRUD——`GET /modelRela/list?domainId`、`POST|PUT /modelRela`(body {id?, domainId, fromModelId, toModelId, joinType, joinConditions:[{leftField, rightField, operator}]}),`DELETE /modelRela/{id}`;operator 七选(=/!=/>/>=/</<=)、joinType 四选(left/inner/right/outer join),关联字段选项来自两模型的 modelDetail.identifiers(getModelDetail)。
8. **计划与 mockup 双重定调画布=只读概览**:计划 §5.2 P4b 行「只读概览画布(G6 4.8 封装,features/graph-canvas 已有)+关系表单抽屉」;mockup smModelCanvasWrap:2352 callout 自标「自动分层布局·**只读概览**:点击节点查看详情;关系与字段编辑走现有 XFlow 建模画布」——XFlow 已 P0 删除,mockup 画布本身是 SVG 静态分层图+右侧详情栏。legacy 画布的拖边编辑/右键菜单(画布内创建维度/指标/模型、NodeInfoDrawer 编辑入口、DeleteConfirmModal)/图例显隐/搜索过滤/ControlToolBar 均属编辑通道,新实现收口到列表与向导,画布只读。
9. **parity 表勘误三处**:① #4b service 证据 285-346 中 datasourceRela 三函数(getDatasourceRelaList/createOrUpdateDatasourceRela/deleteDatasourceRela)**全仓零引用死代码**,实际列表走 model 组(449-515)、画布走 viewInfo/modelRela/getDomainSchemaRela;② #5 metric 证据 116-208 漏 tag 批量组(batchCreateTag/batchDeleteTag POST /tag/create|delete/batch、batchMetricPublish|UnPublish POST /metric/batchPublish|batchUnPublish,service.ts:762-790)——P4b-2 用;③ #6 dimension 漏 getDictData(POST /knowledge/dict/data,service.ts:110-114,维度值设置模态数据源,P4b-3 用)。
10. **模型详情路由**(legacy routes.ts:82-90):`/model/domain/manager/:domainId/:modelId[/:menuKey]`→ModelManager 三页签(metric/dimension/permissonSetting)。新控制台形态=签字点 5(/model children 增子路由)。指标编辑整页 `/model/metric/:domainId/:modelId/:metricId`(Metric/Edit.tsx 左 sider 两页签:基本信息/表达式)、维度编辑整页 `/model/dimension/:domainId/:modelId/:dimensionId`(Dimension/Detail.tsx 仅基本信息一页签)分别由 P4b-2/P4b-3 承接,本刀只注册模型详情骨架路由。
11. **快照 stale 提醒错位澄清**(P4a-2 顺延项):legacy datasetDescriptionSync(View/components/Detail 内,199 行)逻辑完全在**数据集编辑台**(ext.descModelSnapshots 快照对比+resolveSnapshotsForSave 五分支+updatedAt 兜底),不属模型表单——落点定 P4b-3 收官刀回填数据集编辑台,不在本刀。
12. 现行界面锚点:/model 目录树+三页签(P4a-1)已上线,modelManage 页签现为「随 P4b」空态占位(domain-list-page.tsx:3 注释);数据集编辑台(P4a-2)已上线。本刀在 /model children 上扩展。

## 1. 范围(P4b-1)

**做**:/model children 增 `model/:domainId/:modelId` 模型详情骨架(头部名称/英文名/状态/描述+三页签壳,tab 走 search params;metric/dimension/permission 页签内容 P4b-2/-3 渲染占位空态);modelManage 页签转正——模型列表(搜索 name 客户端过滤+状态列+创建人/描述/更新时间+行内启停/删除两步/编辑入口+创建模型按钮,hasEditPermission 门控)与**只读语义画布**双视图(右上切换);画布=G6 只读概览(域→模型→维度/指标树+模型间 join 边渲染+节点点击详情侧栏)+**关系编辑抽屉**(modelRela CRUD:viewInfo 存边+modelRela 增删改查+join 字段/算子/join 类型表单);模型创建/编辑向导(模态:类型选择卡双模式→两步向导 基本信息含 AI 描述填充+字段表格含语义类型/快速创建勾选/AI 智能填充向导+删字段预检)。

**不做**:legacy 画布右键编辑/画布内创建实体/图例显隐/搜索过滤/ControlToolBar(签字点 3);mockup 三步向导顺序(签字点 4);指标列表与指标编辑台(P4b-2,features/metric/form 收口);维度列表/维度编辑台/维度值设置(P4b-3);模型权限页签 AuthGroup(P4b-3);快照 stale 提醒(P4b-3,摸底 11);ModelCreateFormModal 死代码与 datasourceRela 死代码不迁(摸底 3/9);面包屑(惯例);menuKey 路径段(签字点 5,tab 走 search params)。

## 2. 接口 × 交互(以契约为准)

| 交互 | 端点 | 备注 |
|---|---|---|
| 模型列表 | GET `/api/semantic/model/getModelList/{domainId}` | 缓存键与 P4a-1 域数据协同;客户端 name 过滤 |
| 编辑回填 | GET `/api/semantic/model/getModel/{id}` | 向导编辑态基线 |
| 新建/保存模型 | POST `/api/semantic/model/createModel`、`POST /model/updateModel` | 保存体=摸底 4 恰键;编辑体以 GET 行基线 spread 防覆盖 |
| 启停(单/批) | POST `/api/semantic/model/batchUpdateStatus` | {ids, status} StatusEnum 1|2|3 |
| 删除 | DELETE `/api/semantic/model/deleteModel/{modelId}` | 两步确认 |
| AI 字段填充 | POST `/api/semantic/model/smartFillFields` | fillNames/fillDescriptions/fillAliases 开关;真 LLM |
| AI 模型描述 | POST `/api/semantic/model/mockModelDescription` | 向导基本信息步;真 LLM |
| 删字段预检 | POST `/api/semantic/model/getUnAvailableItem` | 编辑态字段缩减时;提示后放行 |
| 快速模式取列 | GET `/api/semantic/database/getTables`、`getColumnsByName` | databaseId+catalog+db+table(端点组同 P2 database) |
| SQL 模式取列 | POST `/api/semantic/database/executeSql` | sql+id+sqlVariables |
| 画布树数据 | GET `/api/semantic/viewInfo/getDomainSchemaRela/{domainId}` | 只读 |
| 画布边快照 | GET `/viewInfo/getViewInfoList/{domainId}`、POST `/viewInfo/createOrUpdateViewInfo` | 每域一条 type=modelEdgeRelation config=JSON 边数组 |
| 关系 CRUD | GET `/modelRela/list?domainId`、POST|PUT `/modelRela`、DELETE `/modelRela/{id}` | body 摸底 7;join 字段源 getModelDetail().modelDetail.identifiers |
| 域权限 | GET `/api/semantic/domain/getDomainList` | 复用 P4a-1 缓存解析 hasEditPermission |

## 3. Mockup 锚点与排除(docs/ui/supersonic_redesign_mockup.html)

锚点:smPanelModel:2319-2360(搜索框+列表/画布双视图切换卡+模型表格 列=ID/名称英文名/数据源/维度指标计数/状态/操作;画布=SVG 分层只读+右侧详情栏)、smModelDetail:2363-2391(头部 ←返回+名称+英文名+状态徽章+描述+统计徽章+创建指标主按钮+三子页签 metric/dimension 带计数徽章/permission)、modelWizardOverlay:2611-2640(创建向导模态,自标「物理表选择→字段角色映射→基本信息,对齐现有工程建模型流程」)。
排除:「数据源」列与「维度/指标」计数列(DataSetResp/ModelResp 列表行不内联维度指标计数,legacy 亦无,演示形态);画布 callout 中 XFlow 编辑(已 P0 删除,只读);smModelDetailStats 统计徽章(演示数据);向导 3 步顺序(签字点 4);指标/维度编辑模态 fieldEditOverlay:2643+(P4b-2/-3,且 legacy 编辑走整页路由)。

## 4. 契约 fixture(MSW 思路 page.route,脱敏;全占位串零真实业务名)

- 域 fixture 复用 domain.spec(域甲公开可编辑/域丙只读);模型列表 fixture 占位模型 id 11/12(域甲)+13(域停用),名称全占位串;
- 模型详情 fixture:id 11 含 modelDetail{queryType:'sql_query', sqlQuery, sqlVariables:[], fields[], identifiers:[{bizName,type}]}、databaseId;POST create 返回 max+1;PUT merge 保基线;
- getDomainSchemaRela fixture:域甲下两模型(11/12)各带 dimensions/metrics 占位项;getViewInfoList fixture:一条 {id:1, domainId, type:'modelEdgeRelation', config:'[{source,target,...}]'};getModelRelaList fixture:11→12 一条 joinCondition;
- getTables/getColumnsByName/executeSql fixture:占位列清单(含数值/时间/分类三类供语义类型推断断言);
- smartFillFields override 返回 fields[{bizName,name,nameSource}];mockModelDescription 返回固定占位串;getUnAvailableItem override 返回空/非空两态;
- route glob 按坑 9 三形态:`getModelList/*` 带尾段、`getAllModelByDomainId*` 查询串 `*` 收尾、`batchUpdateStatus`/`createModel`/`updateModel`/`smartFillFields`/`getUnAvailableItem`/`mockModelDescription` 根路径精确、`modelRela`(POST/PUT 根精确+DELETE `**/modelRela/**` 双段尾)、`getViewInfoList/*`/`getDomainSchemaRela/*` 带尾段;精确路由晚于通配注册(LIFO)。

## 5. 状态清单(计划 §4.1 逐项)

loading/error/empty(列表+画布+详情三面);视图二态 list|canvas(search params?——不,页签内视图切换走组件态,legacy 同款不入 URL);向导 open/type选择(fast|normal)/step 0|1/提交态手写(惯例禁 useMutation);AI 填充 loading(字段名+描述两处);预检模态态;画布 loading/选中节点态/关系抽屉 open|编辑态;删除两步;dirty(向导内);保存成功 invalidate `['domain','models',domainId]`;详情页 tab search params 同步。

## 6. 验收用例(Given/When/Then,AI 草稿;新 spec e2e/model-directory.spec.ts 自编号 1-10,回归 domain.spec+dataset-editor+五 spec 全绿)

1. **列表渲染与搜索**:域甲→modelManage 页签→两模型行渲染;搜索框输入→客户端过滤断言;域丙只读→无创建/编辑/启停/删除入口。
2. **启停**:停用模型行→确认→POST batchUpdateStatus body {ids:[11], status:2}(OFFLINE);invalidate 后行状态翻轮(无 window.location.reload)。
3. **删除两步**:删除→确认模态→DELETE /model/deleteModel/12→列表刷新。
4. **创建向导-快速模式**:点创建模型→类型卡→快速创建→选库表→列清单渲染(数值/时间/分类语义推断)→基本信息步填 name/bizName→完成→POST createModel body 断言(queryType='table_query'+tableQuery+fieldsClassify 分组+fields[{fieldName,dataType}])。
5. **创建向导-SQL 模式**:SQL脚本→写 SQL→执行→列渲染→保存 body queryType='sql_query'+sqlQuery。
6. **AI 智能填充**:字段步点智能填充→POST smartFillFields body 含 fillNames:true+fields→表格 name 列回填;模型描述 AI 按钮→mockModelDescription→描述回填。
7. **编辑分流与删字段预检**:编辑 sql_query 模型→跳过类型卡直达 SQL 向导并回填;移除一个已建维度字段→getUnAvailableItem 返回非空→预检模态→确认后保存体不含被删字段。
8. **画布只读+关系抽屉**:切画布视图→树渲染(域→两模型→维度/指标子节点)+join 边渲染;点边→关系抽屉回填(leftField/rightField/operator/joinType)→改算子→PUT /modelRela body 恰键;新建边→POST;删除边→DELETE+viewInfo 更新。
9. **详情骨架**:列表点模型名→/model/model/1/11→头部回填+三页签壳渲染;tab 切换 search params 变化;metric/dimension/permission 页签显示承接占位空态。
10. **离开守卫与权限**:向导 dirty 点取消→确认分支;域丙直链详情→只读。

## 7. 交付物与 DoD(计划 §7.1)

- `features/model/` 新域:model-list-tab.tsx(modelManage 页签内容)、model-canvas.tsx(G6 只读,复用 features/graph-canvas 封装)、model-relation-drawer.tsx、model-wizard-modal.tsx(含类型卡/两步/预检模态)、model-detail-page.tsx(lazy 深链骨架)、model-logic.ts(+vitest:保存体恰键/queryType 分流/fieldsClassify 分组/语义类型推断/viewInfo config 解析);
- `features/domain/api.ts` 不动,模型域 API 独立 `features/model/api.ts`(getModelList/getModel/createModel/updateModel/batchUpdateStatus/deleteModel/smartFillFields/mockModelDescription/getUnAvailableItem/getTables/getColumnsByName/executeSql/getDomainSchemaRela/getViewInfoList/createOrUpdateViewInfo/modelRela CRUD);
- router /model children 增 `model/:domainId/:modelId`(清单维持 8 条,Spring 前缀匹配覆盖深链);domain-list-page modelManage 占位替换为 ModelListTab;i18n 懒注册第五刀 `zh-CN-model.ts`(model.* 键,零首屏增量);
- size-limit 新条目「模型画布 chunk」≤20KB(G6 复用 graph-canvas 独立 chunk 不计)+向导 chunk ≤20KB;六门禁全绿;e2e 10 用例+全量回归;
- 真机只读验收:深链 `/webapp/model/model/{真实domainId}/{真实modelId}` 分流新控制台+真实回填断言+画布真实树渲染;非 GET 审计(telemetry+只读语义 POST 白名单,**smartFillFields/mockModelDescription 等真 LLM 端点只验按钮在场不真点**——不消耗 LLM/不写种子);写端点 0;种子零变更。

## 8. 后续

- **P4b-2**:指标页签+指标编辑台(features/metric/form 收口,components/MetricInfoCreateForm 1024 行+Metric/components 1022 行双副本删除;三定义类型 MEASURE/METRIC/FIELD+三子表格+dataFormat+drillDown+isTag 联动 tag batch+发布批量;P5 指标市场复用)——深链 /model/metric/:domainId/:modelId/:metricId。
- **P4b-3**:维度页签+维度编辑台+维度值设置(dictData/别名 AI)+模型权限页签(AuthGroup 四接口 queryGroup/createGroup/updateGroup/removeGroup+邀请成员显式保存修正 P4a-1 同款+列权限仅 sensitiveLevel=2+行权限 SQL 表达式)+快照 stale 提醒回填数据集编辑台(datasetDescriptionSync,P4a-2 顺延)——深链 /model/dimension/:domainId/:modelId/:dimensionId。

---

## 六项签字点(呈报,确认前不动工)

1. **P4b 拆三刀**:P4b-1 本包(模型目录:列表+只读画布+关系抽屉+创建/编辑向导+详情骨架,parity #4b 全量闭环)→P4b-2 指标页签+指标编辑台收口(#5,删双副本)→P4b-3 维度+权限页签+维度编辑台+维度值设置(#6/#7/#10)+快照 stale 回填(P4a-2 顺延,摸底 11 澄清其属数据集编辑台非模型表单)。备选四刀(画布+关系抽屉独立成刀)如嫌本刀偏重。
2. **modelManage 页签形态**:模型列表+画布双视图右上切换(legacy/mockup 同款);列表列集=ID/名称/英文名/状态/创建人/描述/更新时间/操作(不加 mockup「数据源」「维度指标计数」演示列);搜索沿用 legacy 客户端 name 过滤;启停/删除两步/编辑/创建全 hasEditPermission 门控;保存后 invalidate 不硬刷。
3. **画布=只读概览+关系抽屉**:G6 只读树(域→模型→维度/指标)+模型间 join 边渲染;节点点击→只读详情侧栏;边点击→关系编辑抽屉(modelRela CRUD+viewInfo 每域一条快照);legacy 画布右键创建/编辑实体、图例显隐、搜索过滤、拖边建边不迁(实体编辑收口列表与向导,边操作收口抽屉);XFlow 不复活。
4. **创建向导**:类型选择卡(快速=table_query/SQL脚本=sql_query)→两步向导(基本信息→字段)保持 legacy 顺序与模态承载,mockup 三步顺序不采纳;AI 智能填充(smartFillFields+mockModelDescription)与删字段预检(getUnAvailableItem)迁移;编辑模型按 queryType 跳过类型卡直达(legacy 同款);编辑保存体以 GET 行基线 spread 防覆盖。
5. **模型详情骨架路由**:/model children 增 `model/:domainId/:modelId`(清单 8 条不变);tab 走 search params(P4a-1 先例),menuKey 路径段不迁;指标/维度编辑深链(P4b-2/-3)形态=legacy 四段 `/model/metric|dimension/:domainId/:modelId/:id` 不在本刀注册。
6. **验收与预算**:e2e 新 spec 10 用例+全量回归;size-limit 新条目画布/向导 chunk 各 ≤20KB;i18n 懒注册第五刀 zh-CN-model.ts;真机只读验收深链+零写端点+AI 按钮不真点;种子零变更。

## 9. 实施注记(2026-12-27 完工回填)

1. **交付总账**:features/model 8 文件(api.ts/model-logic.ts/model-logic.test.ts 28 例/canvas-graph.tsx/model-manage-tab.tsx/model-relation-drawer.tsx/model-wizard-modal.tsx/model-detail-page.tsx);vitest 256=228+28(25 文件);e2e 60=50+10(新 spec model-directory)+domain.spec 用例 7 改「子域工作台仅模型页签」;六门禁全绿;i18n 第五刀 zh-CN-model.ts ~93 键(首屏 269.86/270);size-limit 23 条——G6 画布共享 chunk 445.74/460KB+manage-tab/wizard/detail 各 20KB;manifest 8 条不变。
2. **registerMessages 改合并语义**:原单槽覆盖会让同屏 domain+model 两懒字典互相清空(e2e 首轮 8 挂根因)——`extraMessages={...extraMessages,...dict}`;连带 `domain.tab.modelManage` 键挪 zh-CN-domain.ts(页签栏由 domain chunk 渲染,model 字典懒注册晚于页签首渲染)。
3. **@antv 归组命名 chunk**:G6 被画布懒 chunk 与既有 graph-canvas spike 页共享,共享依赖会被 Rollup 提升进 index 首屏块——manualChunks 归组 'graph-canvas'(445.74/460KB),首屏零增量(codemirror 同款先例)。
4. **SQL 模式 database 选择两 queryType 共用**(e2e 前自查真 bug):SQL 执行同样需要 databaseId,而 run-sql disabled 条件含 basic.databaseId、SQL 分支却无 database 下拉会永禁用——database select 提 basic 步顶部共用。
5. **编辑态放行 tableRequired**(e2e 三轮真 bug):getModel 详情只存 tableQuery 串不回填级联,validateWizardBasic 强制 tableName 必填会卡死编辑 next/finish——加 `opts.skipTableRequired`,wizard 传 `mode==='edit'`,单测补例。
6. **dirty 改快照对比**:编辑 hydrate 后 fields 必非空,旧 `fields.length>0` 判据恒真(取消永远弹确认)——mount/hydrate 时 JSON.stringify({basic,sqlQuery,sqlVariables,fields}) 存 dirtySnapshot,dirty=current!==snapshot。
7. **AI 回填可见性**:智能填充回填字段业务名,原字段表无该列回填不可见——加 displayName 只读列;AI 描述 aidesc→description 回填恰一按钮。
8. **画布边真源勘误**:签字点 3 所述「viewInfo 每域一条快照」的写入通道随 XFlow P0 删除失去生产方——本刀 viewInfo 仅只读(parseViewInfoEdges 容错解析存量快照,仅保留 model- 前缀端点),画布 join 边以 modelRela 结构化数据为真源,createOrUpdateViewInfo 不迁移(api 保留 getViewInfoList 读取型)。
9. **queryKey 实落勘误**:§5 写 `['domain','models',domainId]`,实落 `['model','list',domainId]`(独立 feature 域缓存,避免与 P4a-1 域缓存语义混淆);画布三 query(schemaRela/relaList/domainName)均 `enabled: view==='canvas'` 惰性加载,域名单独 staleTime 30s。
10. **e2e mock 与断言坑**:单 handler 内按 method+尾段 regex 分发(`**` 跨段覆盖 getModelList/{domainId} 两段尾;getDomainSchemaRela 需 `/\/getDomainSchemaRela\/\d+$/`——endsWith 永假);新行 id 断言不猜 max+1(只读域行混入 max);G6 边是 canvas 内绘制非 DOM,canvas 边点击不可点——用例 8 改组件层直开关系抽屉断言 POST 恰键,PUT 分流由组件注记;列表用例首行漏 installModelRoutes 致 404(四轮)。
11. **子域页签可见性**:modelManage 页签无 parentId hidden 条件(legacy 同款)——子域选中仅显模型页签,effectiveTab 兜底防 URL tab 越权渲染。
12. **SQL 编辑用 textarea 非 CM6**:单条 SQL 无高亮刚需,不为此引 CodeMirror 依赖(等宽字体+行高即可);CM6 仅 graph-canvas 既有先例。
13. **真机只读验收(2026-12-27,Playwright 直连;IAB bridge 本会话不可用)**:登录打通——POST /api/auth/user/login `{name:'admin',password:<legacy encryptPassword 密文>}`,响应 `data` 即 token 字符串(非 data.token),写 localStorage SUPERSONIC_TOKEN;种子明文为上游公开 demo 密码(见同仓 conf/db/data-h2.sql,非机密),密文=真 crypto-js 4.2.0 AES-128-ECB base64(此后登录考古结论沉淀至验收 memory)。断言:深链 `/webapp/model/model/1/2`(PVUV统计)分流新控制台+详情头真实回填+URL 形态保持;三页签 soon 占位切换;返回带 `?domainId=1&tab=modelManage`;模型页签真实 3 行(用户部门/PVUV统计/停留时长统计)+状态徽标「已启用」+G6 画布真实树渲染;编辑向导 hydrate ~3s 回填 name/bizName/desc+字段表;AI 两按钮在场未真点。审计:非 GET 共 5 条全 telemetry,**写端点 0、AI 端点 0、种子零变更、页面零 JS 异常**。验收脚本/凭据临时件仓库外用后即删。
14. **登录考古结论(后续刀复用)**:种子存储值=base64(IV'supersonic@bicom'+AES-256-CBC(PBKDF2WithHmacSHA256(sent,salt列,65536,256),sent)),自指结构不可反解、只能候选验证;`sent`=legacy 前端 encryptPassword 产物——**后端不解 ECB,直接对收到的 ECB 串再 PBKDF2**;五种子用户同明文,salt 列≠generateSalt(username)(种子非 register 流程生成,不影响校验);semantic 查询两坑:getModelList 是 **GET /getModelList/{domainId}**(路径参数)、getDomainList 是 **GET**,误用 POST 报 500(HttpRequestMethodNotSupportedException);node 手写 15 字节 key 的 ECB 模拟与 CryptoJS 实际行为有微差——**一律用 supersonic-fe/node_modules 真实 crypto-js 产密文**。
