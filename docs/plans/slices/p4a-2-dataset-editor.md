# 切片任务包:P4a-2 语义建模·数据集全页编辑台(`/model/dataset/:domainId/:datasetId`,功能对照表 #8;P4a 第二刀收官)

- 状态:**已签字·已完工**(2026-12-27 用户「确认」六签字点;实施+六门禁+e2e+真机只读验收全过,§9 实施注记已回填)

## 0. 开工前摸底结论(2026-12-27,源码定案)

1. **保存端点归属定案**(任务包 P4a-1 §8 移交项):legacy `createView`/`updateView` 函数名虽带 View,实际请求 **POST/PUT `/api/semantic/dataSet`**(service.ts:697-708),与列表/启停同一端点组;`viewInfo/createOrUpdateViewInfo` 仅被 SemanticGraph 画布调用(P4b 范围),数据集编辑台不碰。回填=`GET /dataSet/{id}`(DataSetController.java:56)。**保存契约=DataSetReq 整对象覆盖**,编辑保存体必须以 GET 行为基线 spread,防覆盖 `queryConfig`/`dataSetDetail.ext`/`alias`/`sensitiveLevel`/`includesAll`(P4a-1 编辑域防覆盖同款)。
2. **DataSetReq 契约**(DataSetReq.java extends SchemaItem):`id/name/bizName/description/status/sensitiveLevel` + `domainId` + `dataSetDetail{dataSetModelConfigs[{id=模型id, includesAll=false, metrics[], dimensions[]}], ext{}}` + `alias` + `queryConfig{detailTypeDefaultConfig, aggregateTypeDefaultConfig}`(各 `{timeDefaultConfig{timeMode, unit, period}, limit}`)+ `admins[]` + `adminOrgs[]`。DataSetResp 同构 + `filterSql/createdBy/createdAt/updatedBy/updatedAt`。
3. **责任人摸底定案**:legacy「责任人」= `admins` 多选人(SelectTMEPerson),adminOrgs 契约存在但 legacy 表单未暴露——新编辑台同语义:仅 admins 可编辑,adminOrgs 透传不渲染。
4. **legacy 双轨新建/编辑**:新建=三步模态 `ViewCreateFormModal`(基本信息→关联信息,footer 恒可保存,313 行);编辑=全页 `Detail.tsx`(DetailSider 左菜单 basic/relation 两页签,menuKey 进 URL,127 行)。mockup `smDsEditorPage` 是**单卡分节单页**,同时承担新建+编辑(`smDsDraft`,标题「创建数据集」/数据集名)。
5. **关联信息=ViewModelConfigTransfer**:antd Transfer + 模型切换下拉,字段源 `POST /api/semantic/dimension/queryDimension`、`POST /api/semantic/metric/queryMetric`(body `{current:1, pageSize:999999, modelId/modelIds:[modelId]}`,返回 `{list}`);关联模型列表 `GET /api/semantic/model/getAllModelByDomainId?domainId`。config 按模型 id 键 `{id, metrics[], dimensions[]}`;**编辑器从不写 includesAll**(恒 false,GET 存量透传);TagTransfer(TAG 模式)死路不走。
6. **AI 智能填充是真实后端能力**(红线澄清):`POST /dataSet/mockDataSetDescription` 名带 mock 系历史遗留,实为真功能——DataSetServiceImpl:70 起聚合关联模型/维度/指标元数据(含 includesAll 展开)后 `aliasGenerateHelper.generateDataSetDescription` **调 LLM 生成描述**,空参报「请先输入数据集名称」/「请先…选择至少一个维度或指标」。前端请求体 `{name, bizName, description, prompt?, dataSetDetail}`。**非演示行为,可迁**。
7. **描述锁定**:ManualCorrectionLock(44 行)= `dataSetDetail.ext.manualDescription` 布尔(隐藏 Checkbox),锁定时智能填充不覆盖;锁定键快照同步 datasetDescriptionSync(199 行,`ext.descModelSnapshots` 记录关联模型描述基线 + 模型描述变更 stale Alert + resolveSnapshotsForSave 五分支 + 无快照历史数据走 updatedAt 兜底)。
8. **查询设置真实可编辑面=aggregateTypeDefaultConfig**:legacy DefaultSettingForm 仅服务 METRIC 型数据集(enum 映射 `ChatConfigType.METRIC→'aggregateTypeDefaultConfig'`,constant.ts:79-82),可编辑 `timeDefaultConfig{timeMode(前LAST/最近RECENT/最新NEWRECENT/本CURRENT), unit(数字), period(日/周/月/年;CURRENT 时仅月/年且隐藏 unit)}` + `limit`;`detailTypeDefaultConfig` 属 TAG 型,不下发。
9. **mockup 查询设置三控件无后端载体**:「聚合+明细/仅聚合/仅明细」模式下拉、时间「不限制」、「明细查询结果展示字段」(dsEdDetailFields;legacy DefaultSettingForm 同名功能是注释死码,DetailTypeDefaultConfig pojo 无 defaultDisplayInfo 字段)——演示形态,排除。
10. **mockup 跨模型字段池**(字段池 chips+全选+搜索+重名/冗余标记+批量勾选+「加入所选→」)是对 legacy「按模型切换+Transfer 穿梭」的重设计;两形态取舍=签字点 2。

## 1. 范围(P4a-2)

**做**:/model 挂 children 子路由 `dataset/:domainId/:datasetId`(父路由去 element 改 index 子路由,agent 同款;Spring 前缀匹配覆盖深链,**路由清单维持 8 条不变**);新建数据集页(独立 lazy chunk)+编辑台同页双模式(create|edit);P4a-1 数据集页签补**新建按钮与行编辑入口**(卡片/列表两视图,hasEditPermission 门控);编辑台内容=基本信息(name*/bizName*/责任人 admins)+描述(手动+AI 智能填充+锁定)+查询设置(aggregateTypeDefaultConfig 时间+limit)+关联信息(按模型字段选择)+meta 脚注(创建人/更新时间);防覆盖保存体;dirty 离开守卫。

**不做**:legacy 三步新建模态(签字点 1);mockup 跨模型字段池重设计(签字点 2);快照 stale 提醒与 descModelSnapshots 写入(签字点 3,顺延 P4b);查询设置无载体三控件(摸底 9);面包屑(←返回);menuKey 进 URL(单页无页签);TagTransfer/adminOrgs UI/alias 表单(legacy 亦注释);明细展示字段;行级权限规划态卡(演示态);画布/modelManage(P4b)。

## 2. 接口 × 交互(以契约为准)

| 交互 | 端点 | 备注 |
|---|---|---|
| 编辑回填 | GET `/api/semantic/dataSet/{id}` | 全行作保存基线 |
| 新建/保存 | POST/PUT `/api/semantic/dataSet` | 整对象;保存体=GET 行基线 spread + 可编辑键(name/bizName/admins/description/queryConfig.aggregateTypeDefaultConfig/dataSetDetail.dataSetModelConfigs);ext/alias/sensitiveLevel/detailTypeDefaultConfig/includesAll 原样透传 |
| 智能填充 | POST `/api/semantic/dataSet/mockDataSetDescription` | 请求体含 name+dataSetDetail(当前 configs);失败 message.error 透传后端文案 |
| 关联模型 | GET `/api/semantic/model/getAllModelByDomainId?domainId` | 只读 |
| 字段源 | POST `dimension/queryDimension`、`metric/queryMetric` | `{current:1,pageSize:999999,modelId/modelIds:[modelId]}`;读语义 POST |
| 域权限 | GET `/api/semantic/domain/getDomainList` | 解析当前域 hasEditPermission(缓存键复用) |
| 启停/删除 | — | 已在 P4a-1 列表实现,编辑台不重复 |

## 3. Mockup 锚点与排除(docs/ui/supersonic_redesign_mockup.html smDsEditorPage:2194-2330)

锚点:单卡布局——头部(←返回+标题+取消+保存数据集)、左列(名称*/英文名*/责任人+查询设置)、右列(描述+智能填充/锁定)、关联模型全宽、字段选择全宽、meta 脚注。
排除:`dsEdMode` 模式下拉、`dsEdRange`「不限制」、`dsEdDetailFields` 明细展示字段(摸底 9,无后端载体);跨模型字段池交互细节(签字点 2);锁定 emoji 图标(🔒/🔓 用文字按钮)。

## 4. 契约 fixture(MSW 思路 page.route,脱敏)

- 域 fixture 复用 domain.spec(域甲公开可编辑/域丙只读);模型列表 fixture 占位两模型 id 11/12;
- 数据集行 fixture:id 31,含 `dataSetDetail{dataSetModelConfigs:[{id:11, includesAll:false, metrics:[201], dimensions:[101]}], ext{descModelSnapshots:{...占位}}}`、`queryConfig{detailTypeDefaultConfig{timeDefaultConfig{timeMode:'LAST',unit:1,period:'DAY'},limit:6666}, aggregateTypeDefaultConfig{timeDefaultConfig{timeMode:'RECENT',unit:7,period:'DAY'},limit:2000}}`——断言基线透传用 limit:6666 与 RECENT:7:DAY 对比;
- POST create 返回 max+1;PUT merge 保基线;`mockDataSetDescription` override 返回固定占位串;
- route glob 按坑 9 三形态:POST/PUT `/dataSet` 根路径精确、GET `/dataSet/*`、`mockDataSetDescription/*`、`queryDimension/*`、`queryMetric/*` 带尾段、`getAllModelByDomainId*` 查询串 `*` 收尾。

## 5. 状态清单(计划 §4.1 逐项)

loading/error/empty;mode create|edit(由 datasetId==='new' 判定);提交态手写(惯例禁 useMutation);AI 生成 loading;锁定布尔(ext.manualDescription);configs 按模型键 map;字段源 loading;dirty 追踪(基线对比);离开守卫;保存成功后 invalidate `['domain','datasets',domainId]`。

## 6. 验收用例(Given/When/Then,AI 草稿;新 spec e2e/dataset-editor.spec.ts 自编号 1-8,回归 domain.spec+四 spec 全绿)

1. **编辑回填**:域甲列表点行编辑→深链 `/model/dataset/1/31`→回填断言(名称/英文名/描述/责任人/查询设置/已选字段计数)。
2. **保存恰键防覆盖**:改描述→保存→PUT body 断言:`dataSetDetail.ext` 与 `dataSetDetail.dataSetModelConfigs[0].includesAll`、`alias`、`sensitiveLevel`、`queryConfig.detailTypeDefaultConfig.limit`(6666)原样,`name/description` 已变更。
3. **新建**:列表点新建→`/model/dataset/1/new` create 模式→填 name/bizName→保存→POST body 恰可编辑键+空 dataSetModelConfigs→成功 replace 跳 `/model/dataset/1/32`。
4. **智能填充**:编辑态点智能填充→请求体含 name+configs→description 填充为返回串;开启锁定→按钮禁用;后端报错→message 透传。
5. **查询设置**:改 timeMode/unit/period/limit→保存→PUT body `aggregateTypeDefaultConfig` 变更且 `detailTypeDefaultConfig` 原样;CURRENT 联动(隐藏 unit、period 限月/年)。
6. **字段选择**:切换模型→queryDimension/queryMetric 触发→勾选维度/指标→configs map 更新→保存 body `dataSetModelConfigs` 反映。
7. **权限门控**:域丙只读→列表无新建/编辑入口;直链编辑台→保存禁用+表单只读。
8. **离开守卫**:dirty→点←→留下/离开两分支;非 dirty 直返。

## 7. 交付物与 DoD(计划 §7.1)

- `features/domain/dataset-editor-page.tsx`(lazy,独立 chunk;内部组件按需拆字段选择/锁定);`domain-logic.ts` 扩展(保存体构建/configs map↔array/queryConfig 归一)+vitest 用例;`domain/api.ts` 补 getDataSetDetail/saveDataSet/mockDataSetDescription/getAllModelByDomainId/queryDimensionList/queryMetricList;
- router /model 改 children;DataSetTab 补新建/编辑入口;i18n 扩展 `domain.dse.*` 进 zh-CN-domain.ts(懒注册,零首屏增量);
- size-limit 新条目「数据集编辑台 chunk」≤20KB;六门禁全绿;e2e 8 用例+全量回归;
- 真机只读验收:深链 `/webapp/model/dataset/1/{真实id}` 分流新控制台+真实回填断言+非 GET 审计(telemetry+只读语义 POST 白名单,零写端点)——**智能填充按钮只验在场与禁用联动,不真点**(不消耗 LLM/不写种子);种子零变更。

## 8. 后续

P4b:modelManage 页签/画布/模型创建向导/指标维度表单收口(快照 stale 提醒随模型表单统一迁移);P5 指标市场复用本编辑台形态。智能填充依赖系统默认大模型配置,真机验收不断言生成成功。

---

## 9. 实施注记(2026-12-27 完工回填)

1. **交付面**:api.ts 编辑台段(getDataSetDetail/createDataSet/mockDataSetDescription/getAllModelByDomainId/queryDimensionList/queryMetricList,后者双参 modelId|ids 同函数);domain-logic.ts 编辑台段(configsFromRow/aggregateFromRow/lockFromRow/editorDraftFromRow/emptyEditorDraft/validateDataSetEditorDraft/buildDataSetSaveBody/buildMockDescBody/configsSignature/editorDiffers/toggleField,AGG_DEFAULTS=RECENT/7/DAY/2000);dataset-editor-page.tsx(~560 行,registerMessages 顶层注册——深链直达不依赖 /model);dataset-tab 新建+行编辑入口;router /model children(index+dataset/:domainId/:datasetId,父路由无 element,agent 同款);i18n 第四刀 domain.dse.* ~60 键懒注册;CSS s2-dse-* + @media(width<=960px) 单列。
2. **实施中修正 4 处**:①`updateDataSet` 返回 boolean、`createDataSet` 返回行——doSave 分支取 savedId(联合类型 saved.id 直接取报 TS2339);②visibleDims/visibleMetrics map 内 JSX 闭包不保留 `item.id` 窄化(TS2345)——块体提 const 后判空;③buildMockDescBody 首参 base 未用(TS6133)——契约定案请求体不带行基线,删参;④stylelint media-feature-range-notation:全局首例 @media 用 `(width <= 960px)` 范围记法。
3. **真 bug(自测揪出)**:chip × 移除按钮误传**当前切换模型 id**——跨模型切换后点其他模型组的 chip,toggleField 在错误组里找字段静默 no-op;修=onToggleField 升三元签名 (kind, configModelId, fieldId, checked),chip 传所属 `config.id`、勾选框传当前 modelId。e2e 用例 6 跨模型移除断言覆盖此路径。
4. **e2e 坑复用**:getAllModelByDomainId 带查询串,glob 精确尾 404→`*` 收尾(坑 9 查询串形态首用即中);mockDataSetDescription 精确路由必须**晚于** `/dataSet/*` 通配注册(LIFO),否则 POST 被根路径 create handler 吞。
5. **总账**:vitest 228=217+11(编辑台段:行→草稿 4+校验 1+保存体防覆盖 2+恰键 1+签名/dirty 2+toggleField 1);e2e 50=42+8;manifest 8 条不变;chunk 新增 dataset-editor-page 3.82/20KB;首屏合计 269.77/270(+0.06,entry 懒注册键表增量);vendor-query 11.63/12 不变(useMutation 零引入)。
6. **真机只读验收**(dist→conf/webapp-next classpath 覆盖+9080 standalone,登录 admin):深链 `/webapp/model/dataset/1/1` 分流+全量回填(超音数数据集/s2/desc/RECENT·7·DAY·limit200 实种基线/meta 创建人 admin);create 模式 `/new` 标题+模型下拉 3 模型;非 GET 审计=telemetry×8+queryDimension/queryMetric×3+3 只读语义 POST 白名单,**写端点 0、mockDataSetDescription 未触发**;H2 种子零变更,验收后停服清理。首跑 chips 显示 #id 系验收脚本单次读取竞态(sel-dim/sel-metric 在途),轮询复跑全名回填(部门/用户名/访问次数等),非代码缺陷。

---

## 六项签字点(呈报,确认前不动工)

1. **新建语义**:新建并入编辑台 create 模式(深链 `/model/dataset/:domainId/new`,保存成功 replace 跳 `/:newId`),legacy 三步新建模态不迁——编辑台统一入口。
2. **字段选择形态**:按 legacy「按模型切换+穿梭双栏」语义**手写重实现**(零 antd Transfer,自绘双栏勾选);mockup 跨模型字段池(重名/冗余标记/批量加入)不采纳(重设计形态+多处演示交互)。
3. **智能填充与锁定**:迁移智能填充按钮+描述锁定(ext.manualDescription 布尔,锁定→按钮禁用);**快照 stale 提醒与 descModelSnapshots 写入顺延 P4b**(保存时 ext 原样透传不写快照,legacy 后续编辑走 updatedAt 兜底,互操作无损)。
4. **查询设置**:仅真实载体字段(aggregateTypeDefaultConfig.timeDefaultConfig{timeMode 四选+unit+period 日/周/月/年}+limit,含 CURRENT 联动);mockup 三无载体控件(模式/不限制/明细展示字段)排除。
5. **布局与导航**:mockup 单卡分节单页替代 legacy 左 sider 两页签;menuKey 不进 URL;无面包屑,←返回回 `/model`(保留域选中态)。
6. **验收与预算**:e2e 新 spec 8 用例+全量回归;size-limit 新条目「数据集编辑台 chunk」≤20KB;i18n `domain.dse.*` 扩展;真机只读验收深链+零写端点。
