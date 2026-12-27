# 切片任务包:P3-4 插件管理(`/plugin` 列表 + 行内编辑台,功能对照表 #3;P3 最后一刀)

- 状态:**完工**(2026-12-27;六门禁 + e2e plugin 7/7(四 spec 34/34)+ 真机只读验收 18/18;签字即锁定 §1/§5/§6;实施注记见 §9)

## 0.b 开工前摸底结论(2026-12-27,源码定案)

1. **后端契约五接口**(chat/server/rest/PluginController.java,基路径 `/api/chat/plugin`):`POST /`(创建,UserHolder 置 createdAt/createdBy/updatedAt/updatedBy)、`PUT /`(整对象覆盖,置 updatedAt/updatedBy)、`DELETE /{id}`(**无 UserHolder 无鉴权**;PluginDelEvent 仅清 embedding 召回样例,**不级联清理 agent toolConfig 里 PluginTool.plugins 的悬空引用**——两处均为后端挂账,本切片不改)、`POST /query`(PluginQueryReq)、`GET /api/chat/conf/getDomainDataSetTree`(P3-3 已接)。另有 `GET /getPluginList`(全量,旧版未用)与 `POST /pluginDemo`(@AuthenticationIgnore demo)不消费。
2. **query 筛选语义**(PluginServiceImpl.query:90-121):`type/parseMode/createdBy` eq,`name/pattern/dataSet` like;**`dataSet` 是逗号串的 like 子串匹配**(选 id=2 会误中含 2 的 "12,23"——后端语义粗糙,挂账不改);**`pattern` 筛选在内存二次过滤为 `pattern.contains || name.contains` 的 OR 语义**(service:113-119)——搜索框单发 pattern 字段即可实现「名称或函数描述」双搜(后端语义红利);结果按 name 升序。`queryWithAuthCheck` 内部 `authCheck` 是 `// todo` 空壳原样透传(PluginServiceImpl:174-176,挂账)。
3. **ChatPlugin 字段**(chat/server/plugin/ChatPlugin.java,id extends RecordInfo):`id,type(WEB_PAGE|WEB_SERVICE|历史 NL2SQL_LLM),dataSetList(List<Long>↔dataSet 逗号串),pattern,parseMode,parseModeConfig(JSON 串),name,config(JSON 串),comment` + updatedBy/updatedAt 等。`dataSetList` 含 `-1` 即「默认(全部数据集)」。
4. **config 消费端定死结构**(PluginManager.getSemanticOption:254-266 + build/WebBase.java + build/ParamOption.java):`config = JSON{url, paramOptions:[ParamOption]}`,`ParamOption{paramType: CUSTOM|SEMANTIC|FORWARD, key, value?, dataSetId?, elementId?}`;**SEMANTIC 参数的 dataSetId/elementId 参与问答 schema 匹配**(PluginManager.resolve:198-239)——旧版编辑台参数行(key + 维度/自定义单选 + CUSTOM 值 / SEMANTIC 数据集+维度)是后端真实语义,**mockup 的参数行 {name,type,desc,required} 与 ParamOption 不匹配,不采纳**。WEB_PAGE/WEB_SERVICE 执行均需 url。
5. **parseModeConfig 消费端定死结构**(build/PluginParseConfig.java):`{name, description, examples}` 三键,**后端类无 parameters 字段**;`getPluginByName/getNameToPlugin` 按 parseModeConfig.name 匹配;PluginManager 的 add/update/del 事件以 **examples 非空**为条件维护 embedding 召回(PluginManager:89-115)——函数名称与示例问题是解析链真实输入。旧前端多写的 `parameters.properties` 是死数据(原样存储后端不读),新实现不再写。
6. **旧版死缺陷**(packages/supersonic-fe/src/pages/ChatPlugin/):列表「主题域」筛选发 `model` 字段——PluginQueryReq 无此字段,**从未生效**(index.tsx:142-145),修正为发 `dataSet`;保存体 `modelList:[values.modelList]=[undefined]` 死字段(后端类无)不保留;DetailModal 编辑回填 `form.setFieldsValue({...detail})` 把 config/parseModeConfig 等全塞进表单(脏字段),新实现走显式 draft 状态。旧版仅表格列表(无卡片视图),DetailModal 弹窗 422 行。
7. **mockup §2.6**(supersonic_redesign_mockup.html:1101-1215 结构 + 7526-7750 逻辑):⓵统一页头(标题+「共 n 个插件」徽标+描述文案+搜索框(名称/函数描述)+类型下拉+解析模式下拉+新建按钮);⓶表格六列(插件名称/类型与解析模式双徽标/绑定主题域/函数描述/更新信息/操作编辑删除,行点击载入右侧编辑台);⓷行内编辑台(编辑/新建徽标+标题+删除+名称*+类型+解析模式+pattern+绑定主题域 chips(「默认」=全部)+调用地址 url+请求参数行+高度?无+保存/重置;切行直接丢弃未保存修改)。排除项:卡片/列表双视图切换(演示形态,旧版无)、参数行 {name,type,desc,required} 结构(契约不符)、WEB_PAGE 隐藏调用地址(与后端执行语义不符)、演示数据。
8. **console 现状**:api.ts:207-211 已有 `getPluginList():PluginOption[]`(POST query body {},P3-3 仅消费 id+name,agent-tools-tab 渲染 PLUGIN 工具卡片)——**扩展为全行类型,旧消费方天然兼容**;MIGRATED_ROUTES 现 6 条(/console-spike×3+/database+/llm+/agent),加 `/plugin` 后 6→7 需重生成 route-manifest.json;router.tsx 懒加载模式照抄;无全局导航壳(各页 URL 直达,同 /database /llm /agent);i18n 懒注册基建(zh-CN-agent.ts + registerMessages)P3-3 已建;**data-h2.sql 零插件种子** → 真机验收预期空态。

## 0. 六项输入齐备度(§6.2 缺一不开工)

1) parity #3 处置列=待定→本包签字定「保留(P3-4 迁移)」✓;2) 后端契约:五接口+config/parseModeConfig 消费端全部在库可读 ✓;3) Mockup 锚点 ⓵⓶⓷+排除项 ✓;4) fixture:pluginRowsFixture 脱敏构造+datasetTreeFixture 复用 P3-3 ✓;5) 预算预案(§7)✓;6) 并发语义:非版本化直接保存(后写覆盖,与旧版一致),无版本管道无并发缺口;删除两步确认 ✓。

## 1. 范围

- **插件列表页 `/plugin`**:统一页头(标题+计数徽标+说明文案)+四筛选(搜索框→发 `pattern` 字段借后端 OR 语义一框双搜;类型下拉→`type`;解析模式下拉→`parseMode`;数据集下拉→`dataSet`——**修正旧版 `model` 死参**;选项=getDomainDataSetTree 叶子+「默认(-1)」)+表格六列(插件名称/类型+解析模式双徽标/绑定数据集(树叶子名映射,含「默认」)/函数描述/更新人+更新时间/操作 编辑+删除两步)+行点击/编辑载入右侧编辑台+「新建插件」按钮(编辑台进入新建态)。
- **行内编辑台**(替代旧版弹窗,mockup ⓷ 形态):新建/编辑徽标+标题随名称实时;字段:插件名称(必填)、插件类型(仅 WEB_PAGE/WEB_SERVICE 两选项;**历史 NL2SQL_LLM 行只读透传不提供编辑**——旧版 PLUGIN_TYPE_MAP 无其显示名是死类型)、解析模式(EMBEDDING_RECALL/FUNCTION_CALL 下拉,默认 FUNCTION_CALL)、函数描述 pattern、函数名称(parseModeConfig.name)、示例问题动态行(parseModeConfig.examples)、绑定数据集(树多选含「默认 -1」,复用 P3-3 数据集树查询)、调用地址 url(**两类型均显示且必填**)、请求参数动态行(key + 维度/自定义单选 + CUSTOM 值 / SEMANTIC 数据集→维度联动(getDataSetSchema))、高度 height(FORWARD);保存/重置;行内+编辑台两处删除入口(两步确认)。
- **纯逻辑**:plugin-logic.ts——parseConfig/parseParseModeConfig 容错解析、serialize 保存体白名单构造(paramOptions 恰后端 ParamOption 键+FORWARD height 追加;parseModeConfig 恰三键{name,description,examples}无 parameters)、dataSetList→标签映射、示例/参数行过滤空行。独立 .ts+单测。
- **排除**:卡片/双视图切换;NL2SQL_LLM 编辑;mockup 参数 {name,type,desc,required} 与 WEB_PAGE 隐藏地址;parseModeConfig.parameters 死数据;modelList 死字段;mockup 演示数据;权限降级(后端全放开,登录即可用,与旧版一致——agent 详情页的 admin 降级源于版本管道语义,插件无);后端 authCheck 空壳/DELETE 鉴权/toolConfig 悬空引用三挂账(不改后端);发布顺序约束本切片纯前端不适用。

## 2. 接口 × 交互(以契约为准)

| 交互 | 接口 | 要点 |
|---|---|---|
| 列表+筛选 | POST /api/chat/plugin/query | body 四字段 {pattern?,type?,parseMode?,dataSet?}(全空时 {});pattern 单字段后端 OR 双搜;dataSet like 逗号串(粗糙语义挂账);name 升序返回 |
| 数据集树 | GET /api/chat/conf/getDomainDataSetTree | 复用 P3-3:平铺 DOMAIN 缩进 DATASET+「默认(-1)」伪节点;列表列与筛选选项取叶子 |
| 维度联动 | GET /api/chat/conf/getDataSetSchema/{dataSetId} | 返回 {list}(旧版读 data.dimensions;以真机实测为准,P3-3 定案该接口返回 ItemResp.list) |
| 新建 | POST /api/chat/plugin | 保存体:{name,type,parseMode,pattern,dataSetList,config,parseModeConfig};config=JSON{url,paramOptions},parseModeConfig=JSON{name,description:pattern,examples} |
| 编辑 | PUT /api/chat/plugin | 同上+id;整对象覆盖(updatedBy/updatedAt 后端置) |
| 删除 | DELETE /api/chat/plugin/{id} | 两步确认;后端无级联(agent toolConfig 悬空引用挂账,前端文案如实提示) |

## 3. Mockup 锚点与排除(supersonic_redesign_mockup.html)

- 采纳:⓵统一页头+计数徽标+四筛选+新建;⓶表格六列与双徽标;⓷行内编辑台(替代弹窗)+切行即载入;「默认」=全部数据集 chips 语义(实现为树节点);删除确认弹层(showConfirm 同款两步)。
- 排除:卡片/列表双视图切换(旧版仅表格);编辑台 WEB_PAGE 隐藏调用地址;参数行 {name,type,desc,required};演示数据(PLUGINS 五条);「保存后即时生效」文案(直接如实为保存动作)。

## 4. 契约 fixture(MSW,脱敏)

- pluginRowsFixture(3 条占位:「占位插件 1」WEB_SERVICE+FUNCTION_CALL+dataSetList[1,2]+paramOptions 含 SEMANTIC 行、「占位插件 2」WEB_PAGE+EMBEDDING_RECALL+dataSetList[-1]、「占位历史插件」NL2SQL_LLM 只读透传;url 全部 https://*.example.test 占位,pattern/config/parseModeConfig 全占位串);pluginRowsFixture 有状态副本+resetPluginRows(新增/编辑/删除真实生效,语义对齐后端:name 升序、id 自增、updatedAt 生成)。
- datasetTreeFixture 复用 P3-3(leaf module 导入,fixtures 只准叶子模块导入红线);handlers:query 四筛选真实语义(name like/pattern OR/type eq/parseMode eq/dataSet like 逗号串——如实模拟后端粗糙匹配)+create/update/delete;getDataSetSchema 返回占位维度两条。
- 红线:fixture 零真实 url/零业务内容值/零密钥;遥测只含固定事件名与状态(plugin.page_view/plugin.load/plugin.save/plugin.delete 等,不带插件名与参数值)。

## 5. 状态清单(计划 §4.1 逐项)

- features/plugin/plugin-list-page.tsx:页头+四筛选+表格+两步删除;编辑台选中态管理。
- features/plugin/plugin-editor-panel.tsx:行内编辑台全字段;SEMANTIC 数据集→维度联动;新建/编辑双态。
- features/plugin/plugin-logic.ts + plugin-logic.test.ts:parse/serialize/映射/过滤纯逻辑+单测。
- features/plugin/api.ts(或并入 features/agent/api.ts 插件段——**定案:插件域独立 features/plugin/api.ts**,getPluginList 全行化+PluginRow 类型导出;agent api 的 PluginOption 引用改为从插件域类型取子集,agent-tools-tab 消费不变)。
- shared/i18n/zh-CN-plugin.ts:懒注册字典(P3-3 机制);plugin 组件模块顶层 registerMessages;zh-CN.ts 不新增 key(首屏总账 270KB 红线)。
- app/router.tsx 懒加载 + app/migrated-routes.ts 加 /plugin + `pnpm run manifest` 重生成 route-manifest.json。
- e2e/plugin.spec.ts + e2e fixtures/handlers(新增 installPluginRoutes;不与 agent spec 共用 handlers 文件)。
- 编辑台 dirty 切行直接丢弃(mockup 语义,显式「重置」按钮兜底,无守卫——非版本化无离开守卫必要性,与权限页签的版本管道场景不同)。

## 6. 验收用例(Given/When/Then,AI 草稿;新 spec e2e/plugin.spec.ts 自编号 1-6,回归四 spec 全绿)

1. **列表渲染+四筛选**:3 行 fixture;计数徽标「共 3 个插件」;搜索框输入占位词→请求体 pattern 字段命中(type/parseMode/dataSet 同理断言请求体恰键;dataSet 筛选断言发 dataSet 不发 model——旧版死参回归);NL2SQL_LLM 历史行只读标记。
2. **编辑台回填与联动**:行点击→徽标「编辑插件」+标题=名称;config/parseModeConfig 解析回填(url/pattern/示例/参数行/高度);SEMANTIC 参数选数据集→维度下拉出选项(getDataSetSchema 联动);CUSTOM 参数显示值输入。
3. **新建保存体契约**:新建态→填占位名称/类型/示例/参数→保存;断言 POST body 恰键(name/type/parseMode/pattern/dataSetList/config/parseModeConfig);config=JSON{url,paramOptions} 且 paramOptions 含 FORWARD height、无未知键;parseModeConfig 恰三键无 parameters;空示例/空参数行被过滤。
4. **编辑保存**:改名称保存→PUT body 带 id;列表刷新反映变更;重置按钮恢复原值。
5. **删除两步**:删除→确认弹层→取消无变化;再删→确认→行消失+副本长度 2;新建态编辑台无删除入口。
6. **空态与筛选空结果**:筛选无匹配→表格空态文案;列表空 fixture→空态。

回归:agent.spec 1-19 + database + llm + plugin 四 spec 全绿(agent-tools-tab 的 PluginOption 消费不受 api 扩展影响)。

## 7. 交付物与 DoD(计划 §7.1)

- 六门禁全绿:typecheck/eslint/stylelint/vitest/build+manifest 漂移/size-limit。
- 预算:manifest 6→7 条目(CI 漂移检查);**新 chunk 预算:插件页(列表+编辑台单 chunk)16KB**;首屏合计 270KB 红线不动(i18n 新 key 全走 zh-CN-plugin.ts 懒注册,不进 zh-CN.ts——P3-3 教训:子项绿≠总账绿);agent-list/agent-detail/llm/database 各子项预算不动。
- e2e:plugin.spec 6 用例+回归四 spec 全绿。
- 真机只读验收(9080 standalone,P3-4 dist 部署):深链 `/webapp/plugin` 带 Bearer;**预期空态**(种子零插件数据);网络审计:非 GET 仅 login/telemetry/**plugin query(只读语义查询 POST)** 白名单;零写端点触发,种子零接触。
- parity #3 处置列回填「保留(P3-4 插件管理已完工 2026-12-27)」;§9 实施注记回填;feat/docs 两笔提交(推送由用户手动执行)。

## 8. 后续(P3 收口)

P3 四刀至此全部完工(P3-1 列表/P3-2 版本化/P3-3 工具记忆权限预览/P3-4 插件);`/agent`+`/plugin` 之外剩 P4a/P4b(语义建模)/P5(指标/登录/系统设置)/P6(Chat)。后端挂账移交:插件 authCheck 空壳、DELETE 鉴权与 toolConfig 悬空级联、dataSet like 粗糙匹配——均记 parity/挂账,不在前端切片修。

## 9. 实施注记(2026-12-27 完工回填)

**验证结果**:六门禁全绿(typecheck app+e2e / eslint / stylelint / vitest **195=183+12**(新增 plugin-logic 12)/ build+manifest 漂移零(**7 条已迁移路由**)/ size-limit 首屏合计 **269.33/270**、**插件 chunk 6.1/16KB**);e2e **plugin.spec 7/7 + 回归四 spec 34/34**;真机只读验收 **18/18 PASS**。

**实施 delta(与初稿差异与坑)**:

1. **任务包 §2 勘误**:getDataSetSchema 直接返回 `DataSetSchema{dimensions}`(ChatConfigController.java:75-78),非 ItemResp 包装——旧版读 `data.dimensions` 本就正确,实施按源码,fixture 同构。
2. **e2e 用例 6→7**:空态拆「列表空态/筛选无结果」两条;组件以 filterActive 区分「暂无插件」与「无匹配插件」两种空态文案。
3. **真机预期修正(摸底漏项)**:H2 种子非零插件——`S2VisitsDemo.addPlugin()` 启动时**程序化**种 1 条演示插件(data-h2.sql 确无插件 INSERT,演示数据走代码路径);验收改断言「共 1 个插件 + 默认绑定透出」,名称不进断言。
4. **e2e 三坑**:①占位符 div 忘挂 `plugin-editor` testid——保存完成、占位符已渲染但断言指向不存在元素(首跑 3 挂主因,快照末行见占位符即应意识到是定位器问题);②`[data-testid^="plugin-row-"]` 前缀选择器误中 name 单元格 testid(真机 17/18 主因,限定 `tr` 修复);③Playwright glob `**/api/chat/plugin/*` **不匹配无尾段的 POST /api/chat/plugin**,create/update 须独立精确路由,通配 DELETE 先注册保持 LIFO 最低优先级。
5. **保存后回选择态**:草稿清空、列表刷新为准确来源(与 mockup「保存后保持选中」微差,避免旧草稿漂移);切行丢弃语义(签字点 4)不变。
6. **agent api 接线**:getPluginList 增可选 filter 参,agent-detail-page 显式 `() => getPluginList()` 防 QueryFunctionContext 误入筛选体;PluginOption/getPluginList 自 plugin 域 re-export,工具页签 import 路径零变更。
7. **i18n 懒注册第二刀**(zh-CN-plugin.ts,~50 key):新 key 零首屏增量(总账 269.25→269.33,+0.08 为 router 懒 import 行),270 红线未动——P3-3 机制复用顺畅。

**真机验收记录**(9080 standalone,P3-4 dist + 重启,logs-p34-boot.log):深链 `/webapp/plugin` Spring 分流新控制台;列表真实渲染 S2VisitsDemo 演示插件(dataSetList=[-1]→「默认」标签);编辑台新建态只渲染不保存;回归 `/webapp/agent/1` 工具页签在场;网络审计非 GET 仅 login/telemetry/**plugin query(只读语义查询 POST)**;零写端点、种子零接触。**用户浏览器目验通过(2026-12-27)——P3 四刀闭环签收。**

**遗留挂账**(均 §8 后端侧,不阻塞):插件 query authCheck 空壳(PluginServiceImpl:174)、DELETE 无鉴权且不级联 agent toolConfig 悬空引用、dataSet like 逗号串粗糙匹配。**P3 四刀至此全部完工**;console-gates CI 首跑仍待用户推送。
