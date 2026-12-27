# 切片任务包:P4b-2 语义建模·指标页签与指标编辑台(模型工作台 metric 页签列表+指标编辑整页;功能对照表 #5)

- 状态:**已完工**(2026-12-27;六门禁全绿+真机只读验收 23/23 过+§9 实施注记回填;feat/docs 两笔提交见 §9 尾)

## 0. 开工前摸底结论(2026-12-27,源码定案;legacy 路径=webapp/packages/supersonic-fe/src/pages/SemanticModel/)

1. **指标页签=ClassMetricTable.tsx(522 行)**(ModelManagerTab.tsx:28-41 挂载,默认页签):数据源 `POST /api/semantic/metric/queryMetric` **服务端分页+服务端搜索**(body {current,pageSize,key,sensitiveLevel,modelIds:[modelId]}——service.ts:116 queryMetric 包装函数把 domainId/modelId 转数组键;返回 {list,pageSize,pageNum,total});搜索=key(ID/指标名称/英文名称 模糊)+敏感度+是否标签(SHOW_TAG=false 隐藏);分页 pageSize 20 起。
2. **列表列集**(ClassMetricTable.tsx:155-302):ID/指标名(点击→编辑整页 indicatorInfo.url)/敏感度/是否标签(隐藏)/是否发布(isPublish 0|1)/状态/描述/创建信息(createInfo=创建人+时间)/操作=编辑(toMetricEditPage 整页 utils.tsx:347)+启停(单条 batchUpdateStatus)+删除两步(Popconfirm deleteMetric);**mockup mmdMetricTableBody:2412-2419 列集多「类型」列但 MetricResp 列表行无 metricDefineType 载体(仅 getMetric 详情返回)——排除**;少「创建信息」列(legacy 有真载体,保留)。
3. **工具栏与批量组**(ClassMetricTable.tsx:458-487):创建指标(toMetricEditPage(domainId,modelId,0) 新建)+BatchCtrlDropDownButton 批量:批量启用/停用(batchUpdateMetricStatus {ids,status})/批量删除(两步确认,StatusEnum.DELETED)/发布 batchMetricPublish {ids}/取消发布 batchMetricUnPublish {ids}/批量下载 batchDownloadMetric(POST /query/downloadBatch/metric blob 带日期区间 {metricIds,dateInfo:{dateMode:'BETWEEN',startDate,endDate,period}}→downloadStruct 触发浏览器下载)/批量敏感度 BatchSensitiveLevelModal(batchUpdateMetricSensitiveLevel {ids,sensitiveLevel});**导出标签项 SHOW_TAG=false 隐藏**。
4. **SHOW_TAG=false 定案**(config.ts:24 显式):是否标签列/标签筛选/导出标签批量项/isTag 开关(isTag 联动 batchCreateTag/batchDeleteTag 保存后置标/清标,MetricInfoCreateForm.tsx:443-456)在 legacy 生产构建**全部隐藏**——新控制台整组不迁(契约有 /tag/create|delete/batch 但本刀无 UI 载体),P4b-3 维度同款口径。
5. **编辑整页路由**(routes.ts:105):`/model/metric/:domainId/:modelId/:metricId`(新建 metricId 传 0,menuKey 可选第五段不迁——P4b-1 签字点 5 既定 tab 走 search params);Edit.tsx(95 行)壳=useParams→getMetricData(metricId 为 0 时不请求→新建形态)→左 DetailSider 两页签+右 MetricInfoCreateForm;**新控制台对齐 P4a-2 先例:`metric/:domainId/:modelId/:metricId` 其中 metricId 段传 `create`|数字(数据集编辑台同款),保存成功新建态 replace 跳新 id**。
6. **编辑台两页签同组件双 div display 切换**(MetricInfoCreateForm.tsx:545/671——BASIC/SQL_CONFIG 同时挂载,form 与 exprTypeParamsState 状态共享,切 sider 页签不丢草稿);MetricSettingKey BASIC/SQL_CONFIG wording=基本信息/表达式(constants.ts;DIMENSION_CONFIG 第三键 legacy 无入口,不迁)。
7. **表达式页**(SQL_CONFIG):defineType Radio 三选=按度量 MEASURE/按指标 METRIC/按字段 FIELD(MetricInfoCreateForm.tsx:556-566;METRIC 选中附说明文案「基于已有指标衍生」);三子表格勾选模型——MetricMeasuresFormTable(257 行:度量清单 checkbox 勾选+勾选行 constraint 限定条件 TextArea 可编辑+底部 expr 表达式 TextArea)、MetricMetricFormTable(178 行:指标清单勾选+expr;指标选项源 getMetricsToCreateNewMetric/{modelId})、MetricFieldFormTable(177 行:字段清单勾选+expr);**清单源=getModelDetail().modelDetail.measures|fields(已选项置顶 orderNumber 9999 排序,Form:196-255)**;getMeasureListOfModel(datasource/getMeasureListOfModel)与 hasMeasuresState「缺少度量」Result 空态是模态版遗留(整页版不传 datasourceId 永不触发,不迁;契约亦无该端点)。
8. **基本信息页**(BASIC):name*/bizName*(编辑态 disabled!Form:691)/sensitiveLevel* Select/classifications 分类 Select tags(自由输入,选项源 getMetricTags)/alias 别名 Select tags(**编辑态才显示 ManualCorrectionLock 锁+mockMetricAlias AI 智能填充按钮**,Form:794-816;新建态纯手输)/description 业务口径*(必填 TextArea minHeight 120+锁+mockMetricDescription AI 智能填充——「根据指标名称、所属模型上下文、计算表达式/度量定义及数据格式生成」,Form:759-772)/isTag 开关(隐藏)/下钻维度配置(DimensionAndMetricRelationModal 101 行→DimensionMetricRelationTableTransfer 勾选维度;**编辑态模态内 updateMetric 直接落库,新建态仅回调随表单保存体**,RelationModal:39-54)/dataFormatType 数据格式化 Radio 三选(默认''/decimal 小数→decimalPlaces/percent 百分比→decimalPlaces+needMultiply100 Switch,Form:883-921,联动 onValuesChange)。
9. **保存体恰键**(saveMetric Form:415-458):`{modelId, relateDimension:{...行基线.relateDimension, drillDownDimensions}, ...formValRef 基线, ...fieldsValue, metricDefineType, metricDefineByMeasureParams|metricDefineByMetricParams|metricDefineByFieldParams:{measures|metrics|fields, expr}}`;alias 数组 join(',');dataFormatType 空→delete dataFormat;校验=expr 非空+对应清单至少一项(measures/metrics/fields 按 defineType);createMetric|updateMetric 按 id 分流;**新建保存成功跳回列表 toModelList(domainId,modelId,'metric')**(Form:452-454)——新实现 replace 跳新 id 后 navigate 回详情 metric 页签(对齐 P4a-2「新建 replace 跳新 id」先例)。
10. **AI 能力两条**(真 LLM,真机只验按钮在场):mockMetricAlias(编辑态,基于指标信息生成别名)、mockMetricDescription(编辑+新建,基于名称/模型上下文/表达式/数据格式生成业务口径;调用体=metricItem spread+form 当前值+ext 合并+alias join+dataFormat 按 dataFormatType 裁剪+metricDefineType+当前 defineType 参数组,Form:152-173);useManualCorrectionGenerate=ManualCorrectionLock 锁定守卫(ext.manualCorrection.* 锁定不覆盖,P4a-2 数据集编辑台同款先例已迁)。
11. **双副本与死代码**:`components/MetricInfoCreateForm.tsx`(1024 行,Modal+Steps 模态壳)被 ClassMetricTable 死路径(createModalVisible 恒 false,set true 全被注释)/Metric/Market.tsx(P5 指标市场)/SemanticGraph(legacy 画布,新画布不引用)引用;`Metric/components/MetricInfoCreateForm.tsx`(1022 行,整页版)是**唯一活路径**(Edit.tsx);MetricRemark.tsx 187 行零引用死代码+queryMetricDataRemark/insertOrUpdateMetricDataRemark 不在本环境 222 路径契约——不迁。
12. **契约核验**(openapi 222 路径全在):queryMetric/createMetric/updateMetric/deleteMetric/{id}/batchUpdateStatus/batchPublish/batchUnPublish/batchUpdateSensitiveLevel/mockMetricAlias/mockMetricDescription/getMetric/{id}/getMetricsToCreateNewMetric/{modelId}/getMetricTags/getDrillDownDimension/query/downloadBatch/metric;**不在契约:getMeasureListOfModel、备注组(queryMetricDataRemark 等)**——相应不迁。
13. **现行锚点**:model-detail-page.tsx(P4b-1)metric 页签=model-detail-soon-metric 占位;详情头无主按钮——mockup smModelDetail:2379+5961 头部主按钮随页签变文案(「＋ 创建指标」/「＋ 创建维度」/「保存权限」),本刀在 metric 页签显「＋ 创建指标」头部主按钮,P4b-3 维度页签接管同位。
14. 批量选择态:行 checkbox 多选(selectedRowKeys)+批量操作作用于选中行;删除=批量下拉内两步确认(非行内);行内删除 Popconfirm 两步。

## 1. 范围(P4b-2)

**做**:/model children 增 `metric/:domainId/:modelId/:metricId`(metricId 段 `create`|数字)指标编辑整页——头部(名称/返回)+两节(基本信息/表达式,单页分节锚点导航或双页签切换,签字点 2);模型详情 metric 页签转正=指标列表(服务端分页+key 搜索+敏感度筛选+行内编辑/启停/删除两步+批量组 启停/删除/发布/取消发布/敏感度/下载+行多选)+详情头「＋ 创建指标」主按钮;AI 别名/业务口径两按钮(锁守卫);下钻维度模态;数据格式化联动。**不做**:标签组(SHOW_TAG=false 整组,摸底 4)/备注死代码与契约外端点(摸底 11/12)/模态版 Steps 向导壳(P5 市场再评估)/getMeasureListOfModel 与缺度量空态(摸底 7)/mockup「类型」列(无行内载体,摸底 2)/P5 指标市场 Market.tsx/面包屑(惯例)。

## 2. 接口 × 交互(以契约为准)

| 交互 | 端点 | 备注 |
|---|---|---|
| 指标列表 | POST `/api/semantic/metric/queryMetric` | {current,pageSize,key?,sensitiveLevel?,modelIds:[modelId]};服务端分页 |
| 编辑回填 | GET `/api/semantic/metric/getMetric/{id}` | 整页 hydrate 基线(formValRef spread 防覆盖 ext/relateDimension) |
| 新建/保存 | POST `/api/semantic/metric/createMetric`、`updateMetric` | 保存体摸底 9 恰键;三定义参数组按 defineType 三选一 |
| 删除 | DELETE `/api/semantic/metric/deleteMetric/{id}` | 行内两步 |
| 启停(单/批) | POST `/api/semantic/metric/batchUpdateStatus` | {ids,status} StatusEnum 1\|2\|3 |
| 发布/取消 | POST `/api/semantic/metric/batchPublish`、`batchUnPublish` | {ids} |
| 批量敏感度 | POST `/api/semantic/metric/batchUpdateSensitiveLevel` | {ids,sensitiveLevel} |
| 批量下载 | POST `/api/semantic/query/downloadBatch/metric` | blob;{metricIds,dateInfo:{dateMode:'BETWEEN',startDate,endDate,period}} |
| AI 别名 | POST `/api/semantic/metric/mockMetricAlias` | 编辑态;真 LLM 只验在场 |
| AI 业务口径 | POST `/api/semantic/metric/mockMetricDescription` | 调用体摸底 10;真 LLM 只验在场 |
| 指标选项源 | GET `/api/semantic/metric/getMetricsToCreateNewMetric/{modelId}` | METRIC 子表格勾选清单 |
| 分类选项源 | GET `/api/semantic/metric/getMetricTags` | classifications tags 选项 |
| 下钻维度 | GET `/api/semantic/metric/getDrillDownDimension?metricId=` | 编辑态回填;编辑态模态保存=updateMetric 直落 |
| 度量/字段清单 | GET `/api/semantic/model/getModel/{modelId}` | modelDetail.measures\|fields(P4b-1 契约复用);已选置顶 |

## 3. Mockup 锚点与排除(docs/ui/supersonic_redesign_mockup.html)

锚点:mmdPanelMetric:2394-2426(搜索+敏感度筛选卡+表格 列=ID/指标名称+英文名/敏感度/是否发布/状态/描述/操作)、smModelDetail:2379+5961(详情头主按钮随页签「＋ 创建指标」)、mmdBadgeMetric:2384(页签计数徽章——列表 total 可作真实载体,渲染)、fieldEditOverlay:2644「创建指标」编辑模态(**排除**:legacy 走整页路由,P4b-1 签字点 5 既定)。
排除:「类型」列(mmdMetricTableBody 无 metricDefineType 行内载体,摸底 2)——其余列集对齐 legacy 保留「创建信息」列。

## 4. 契约 fixture(MSW 思路 page.route,脱敏;全占位串零真实业务名)

- 模型/域 fixture 复用 model-directory.spec(域甲可编辑+模型 11/12);指标列表 fixture 占位指标 21/22(域甲模型 11;21=MEASURE 类型已发布在线、22=停用未发布;敏感度 2/3 各一),POST queryMetric 按 body.current/pageSize 返回 {list,pageSize,pageNum,total} 且断言 modelIds 收窄;
- 指标详情 fixture:id 21 含 metricDefineType:'MEASURE'+metricDefineByMeasureParams{measures:[{bizName,constraint,agg}],expr}+dataFormatType:'percent'+dataFormat{decimalPlaces:2,needMultiply100:true}+alias '占位别名甲,占位别名乙'+relateDimension.drillDownDimensions;getMetricsToCreateNewMetric 返回占位指标 21;getModel 复用 model-directory 的 modelDetail.measures/fields;
- create 返回 {id:33}(max+1 含只读行防混入——沿 P4b-1 坑);updateMetric/saveMetricQueryDefaultConfig 根路径精确;batchUpdateStatus/batchPublish/batchUnPublish/batchUpdateSensitiveLevel 精确;downloadBatch/metric 返回 blob(mock 用 arrayBuffer);
- getDrillDownDimension?metricId= 查询串 glob `*` 收尾;getMetricTags/getMetricsToCreateNewMetric/* 带尾段;mockMetricAlias|Description 精确(override 断言调用体,fixture 返回占位串);
- route glob 按坑 9 三形态+精确路由晚于通配注册(LIFO)。

## 5. 状态清单(计划 §4.1 逐项)

loading/error/empty(列表+编辑两节);服务端分页 page/pageSize 组件态(不入 URL,对齐 P4b-1 视图态惯例)+筛选态;行多选 selectedKeys;批量下拉 open+下载日期区间模态+敏感度模态+删除两步;编辑整页 loading/hydrated/dirty 快照守卫(沿 P4b-1 dirtySnapshot 先例);defineType 三态+三子表格勾选集+expr 草稿;dataFormatType 联动态;alias/description 两 AI loading+锁态(ext.manualCorrection);下钻模态 open+编辑态直落保存态;保存提交态手写(惯例禁 useMutation);新建保存成功 replace 跳新 id。

## 6. 验收用例(Given/When/Then,AI 草稿;新 spec e2e/metric-editor.spec.ts 自编号 1-10,回归全量)

1. **列表渲染与搜索**:模型 11→metric 页签→两占位指标行;搜索 key 输入→POST body 断言 key 透传;敏感度筛选→body 断言;分页 current/pageSize 透传。
2. **行启停**:停用→确认→batchUpdateStatus {ids:[21],status:2};启用对称。
3. **行删除两步**:删除→确认→DELETE /deleteMetric/21→列表刷新。
4. **批量发布/取消发布**:勾选两行→发布→batchPublish {ids:[21,22]};取消发布对称。
5. **批量敏感度**:勾选→批量敏感度模态选级→batchUpdateSensitiveLevel {ids,sensitiveLevel}。
6. **批量下载**:勾选+日期区间→POST downloadBatch/metric body {metricIds,dateInfo:{dateMode:'BETWEEN',period:'DAY'}}断言+blob 触发下载事件。
7. **新建全流(create 模式)**:头部「＋ 创建指标」→/model/metric/5/11/create→基本信息填 name/bizName/敏感度/业务口径→表达式页 defineType=按度量→勾选度量+constraint→expr→保存→POST createMetric body 断言(metricDefineType:'MEASURE'+metricDefineByMeasureParams{measures,expr}+alias join+dataFormatType 空删 dataFormat 键)→replace 跳新 id。
8. **编辑回填**:行点击→getMetric hydrate(bizName disabled/alias 拆分 tags/dataFormat percent 联动显 needMultiply100/defineType 回显度量清单已选置顶)→AI 两按钮在场不点→修改 expr→保存体 spread 基线(ext/relateDimension 透传)。
9. **按指标/按字段切换**:defineType=按指标→getMetricsToCreateNewMetric 清单勾选→保存体键=metricDefineByMetricParams;按字段→getModel fields 清单→键=metricDefineByFieldParams。
10. **下钻维度与 dirty**:编辑态打开下钻模态→勾选→模态保存=updateMetric 直落 body 断言(relateDimension.drillDownDimensions);表单 dirty 点返回→确认分支;未改直返。

## 7. 交付物与 DoD(计划 §7.1)

- `features/metric/` 新域:metric-list-tab.tsx(modelManage 详情页签列表+批量组)、metric-editor-page.tsx(整页,基本信息+表达式两节)、metric-form-logic.ts(+vitest:保存体恰键三类型/alias join/dataFormat 清理/expr+清单校验/AI 调用体构建/已选置顶排序)、api.ts(契约 §2 全端点);维度选项源复用 features/model getModel 缓存;
- router /model children 增 `metric/:domainId/:modelId/:metricId`(清单 8 条不变);model-detail-page metric 页签 soon 占位替换 MetricListTab(lazy)+头部主按钮;BatchCtrlDropDownButton 形态新写 s2-* 下拉(不迁共享组件,批量菜单自绘);下载 blob 用 fetch+createObjectURL;
- i18n 懒注册第六刀 `zh-CN-metric.ts`(零首屏增量);size-limit 新条目 metric-list-tab/metric-editor-page 各 ≤20KB;六门禁全绿;e2e 新 spec 10 用例+全量回归;
- 真机只读验收:深链 `/webapp/model/metric/{真实domainId}/{真实modelId}/{真实metricId}` 分流新控制台+真实回填断言+列表真实分页;非 GET 审计(telemetry+只读语义 POST 白名单,**mockMetricAlias/mockMetricDescription 只验按钮在场不真点**);写端点 0;种子零变更。

## 8. 后续

- **P4b-3**(收官刀):维度页签+维度编辑台(深链 `/model/dimension/:domainId/:modelId/:dimensionId`)+维度值设置(getDictData)+模型权限页签(AuthGroup 四接口+显式保存修正)+快照 stale 提醒回填数据集编辑台(datasetDescriptionSync,P4a-2 顺延)。

---

## 六项签字点(呈报,确认前不动工)

1. **切刀范围**:P4b-2 本包=metric 页签列表(服务端分页+搜索筛选+行操作+批量组)+指标编辑整页(基本信息+表达式两节+三定义类型)+AI 两按钮+下钻维度模态;标签组(SHOW_TAG=false 整组)/备注死代码/模态 Steps 壳/P5 市场/缺度量空态**不做**;P4b-3 收官维度+权限+快照。
2. **编辑台路由与形态**:`/model children` 增 `metric/:domainId/:modelId/:metricId`(metricId 段传 `create`|数字,对齐 P4a-2 数据集编辑台先例;legacy 传 0 形态不照搬);整页单卡两节(基本信息/表达式),两节同挂共享草稿(legacy display 切换语义);新建保存成功 replace 跳新 id 再回列表;menuKey 第五段不迁。
3. **列表形态**:服务端分页(queryMetric POST,body 断言 modelIds 收窄);列集=ID/指标名(点击进编辑)/敏感度/是否发布/状态/描述/创建信息/操作(不加 mockup「类型」列——无行内载体);批量组=启停/删除(两步)/发布/取消发布/敏感度/下载(blob),行多选 checkbox;批量菜单自绘 s2-*(不迁 BatchCtrlDropDownButton 共享组件)。
4. **表达式页交互**:defineType Radio 三选(按度量/按指标/按字段)+勾选清单+constraint(仅 MEASURE,勾选行可编辑)+expr TextArea(不引 CM6);清单源 getModelDetail(已选置顶),METRIC 清单走 getMetricsToCreateNewMetric;保存体三选一键分组+expr 非空+清单非空校验。
5. **AI 与下钻边界**:mockMetricAlias(编辑态显)/mockMetricDescription 两按钮+ManualCorrectionLock 锁守卫迁移(P4a-2 同款);真机只验在场不真点;下钻维度模态编辑态直落 updateMetric、新建态随表单保存体(legacy 同款语义);isTag 联动 batchCreateTag/batchDeleteTag 随标签组不迁。
6. **验收与预算**:e2e 新 spec metric-editor.spec.ts 10 用例+全量回归;i18n 第六刀 zh-CN-metric.ts 懒注册;size-limit metric-list-tab/metric-editor-page 各 ≤20KB;真机只读验收深链 `/webapp/model/metric/...`+零写端点+AI 不真点+种子零变更。

---

## 9. 实施注记(2026-12-27 完工回填)

**总账**:vitest 272=256+16(新增 metric-form-logic 16 用例);e2e 70=60+10(metric-editor.spec 10 用例全绿+model-directory.spec 用例 9 随转正更新 soon-metric→metric-tab 断言);size-limit 25=23+2(metric-list-tab 2.68KB/metric-editor-page 4.35KB gzip,远低 20KB 预算;metric-form-logic 被 vite 拆独立共享 chunk 3.56KB);route-manifest 8 条不变;六门禁全绿。

**实施勘误(相对签字点)**:

1. **metricId 段字面量用 `'new'`**(签字点 2 写 `create`):对齐 P4a-2 datasetIdRaw==='new' 同款先例,语义更直白;legacy 传 0 形态仍不照搬。
2. **新建保存成功直接回列表页签**(签字点 2 写「replace 跳新 id 再回列表」两步):忠实 legacy saveMetric 的 navigate(toModelList(domainId,modelId,'metric')) 单步语义,跳新 id 步骤省去。
3. **详情页操作门控真源=域行**(真机摸底勘误,真缺陷):`getModel/{id}` 顶层**不返回 hasEditPermission**——model-detail-page 初版用 `row?.hasEditPermission` 门控 metric 页签操作,真机验收前摸底接口发现恒 undefined(创建/批量/行操作会全隐藏);修正为 getDomainList 缓存取当前域行 hasEditPermission(与 P4b-1 列表同源,P4a-1 先例);e2e metric spec 补 getDomainList mock 对齐真实形态。
4. **isPublish 不进草稿**:legacy 创建表单无该控件(发布走批量接口),草稿删 isPublish 字段,编辑态由保存体基线 spread 带出、新建不带;P4a-1/P4b-1 StatusEnum 勘误同口径。
5. **批量组不含删除**:实际实现=行内删除两步+批量(启停/发布/取消发布/敏感度/下载);legacy BatchCtrlDropDownButton extenderList=['batchSensitiveLevel','batchPublish','batchUnPublish','exportTagButton'] 亦无删除项(摸底 §0.3 记录有误差),去 exportTag(SHOW_TAG)后等效;批量菜单未自绘下拉,实现为**选中即显的批量条**(s2-batch-bar 一排按钮,零 dropdown 依赖)。
6. **批量下载简化**:固定近 30 天 DAY 窗口({dateMode:'BETWEEN',startDate,endDate,period:'DAY'}),legacy 页面日期区间选择器不迁(§9 留待后续按需补)。
7. **列集落地**:指标名/英文名称/敏感度/状态/发布/更新人/更新时间/操作;签字点 3 的「描述」列未渲染、「创建信息」简化为 updatedBy+updatedAt 两列(信息等价,描述列待后续需要时补)。

**实施要点(e2e/真机实测沉淀)**:

8. **编辑态 hydrate 等详情+下钻两查询 settle 才建草稿**:e2e 实测缺陷——getMetric 先到即建草稿会把 drillDownDimensions 建空,getDrillDownDimension 后到被 `!draft` 挡住,保存体/下钻模态全丢基线(真机两请求并发同险);渲染 loading 分支同步等 drillQuery.isLoading。
9. **下钻模态编辑态直落与普通保存共用 updateMetric 端点**:e2e 无法按端点区分来源,从 updateBodies 末条断言 relateDimension.drillDownDimensions;新建态随表单零请求。
10. **MEASURE 勾选合并清单整行**(含 name/agg/orderNumber+constraint),constraint 仅勾选行可编辑,取消再勾保留已编辑 constraint(legacy getTableData 合并语义);METRIC 勾选恰 {bizName,id}、FIELD 恰 {fieldName}(保存体恰键单测断言 dataType 可选化——勾选产物一键,dataType 仅清单展示消费)。
11. **保存按钮带 dirty 门禁**(P4a-2 dataset-editor 同款):空表单 disabled 不可点,校验路径从「已 dirty 但缺 expr」进入——e2e 用例 9 据此修正(legacy 是直接点保存报错,新形态前置 dirty 门)。
12. **AI 锁键落 ext.manualAlias/manualDescription**(legacy MANUAL_CORRECTION_KEYS 原值),真值即锁定不覆盖;desc AI 新建态可用(baseRow 空对象兜底),alias AI 仅编辑态;真机种子行 ext 无锁键→aliasDisabled=false descDisabled=false 如实在场。
13. 敏感度枚举 0/1/2=普通/重要/核心走 i18n metric.sensitive.*(logic 只导出值数组,对齐 AGG_OPTIONS 无 label 惯例);下钻维度源复用 domain/api queryDimensionList(modelId);getMetricTags 不调(分类/别名手输逗号分隔简化,P4a-1 术语同款先例)。

**真机只读验收(23/23 ALL_PASS,standalone H2)**:登录配方按 memory(明文 123456→crypto-js ECB 串直发,data 即 token);深链 /webapp/model/model/1/2?tab=metric 分流新控制台+3 行真实列表(id 2/3=FIELD 型,id 4=METRIC 衍生型)+分页共 3 项+创建/行操作/敏感度筛选在场;编辑深链两种 defineType 回填全过(name 非空/bizName disabled/dirty 未误亮/FIELD 清单 3 行真实字段源/expr 回填非空/METRIC 衍生清单在场/下钻回填计数 1/下钻模态真实 3 维度+取消零写);新建态空表单保存 disabled;AI 两按钮在场未真点;非 GET 审计 14 条全白名单(telemetry/events+queryMetric+queryDimension 只读语义 POST),**写端点 0=种子零变更**;验收后停服清残留(java 进程按 StandaloneLauncher 过滤杀+临时件删除)。

**提交命令(路径 B,用户手动执行)**:
```
git add webapp/apps/console/src/features/metric webapp/apps/console/src/features/model/model-detail-page.tsx webapp/apps/console/src/app/router.tsx webapp/apps/console/src/shared/i18n/zh-CN-metric.ts webapp/apps/console/src/shared/i18n/zh-CN.ts webapp/apps/console/src/styles/global.css webapp/apps/console/package.json webapp/apps/console/e2e/metric-editor.spec.ts webapp/apps/console/e2e/model-directory.spec.ts
git commit -m "feat(console): P4b-2 语义建模·指标页签转正+指标编辑整页"
```
(完整提交信息见对话末尾;docs 提交单独一笔)
