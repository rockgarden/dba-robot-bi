# 切片任务包:P4a-1 语义建模·主题域目录(`/model` 目录树+数据集管理+术语+权限,功能对照表 #4/4a/4d/4e;P4a 第一刀)

- 状态:**已完工**(2026-12-27 签字当日实施闭环:六门禁+e2e 8/8+回归 42/42+真机只读验收通过;实施注记与勘误见 §9)

## 0.b 开工前摸底结论(2026-12-27,源码定案)

1. **P4a 范围与切刀**(计划 §5.2 行 181 + 批次表行 266):主题域目录+四页签+数据集全宽编辑+术语+主题域编辑+资源授权(现状)+行级权限规划态说明。**建议 P4a 拆两刀(签字点 1)**:P4a-1=本包(目录树+数据集管理列表+术语+权限);P4a-2=数据集全页编辑台(mockup smDsEditorPage,深链 `/model/dataset/:domainId/:datasetId`)。模型管理页签与画布= P4b(批次表行 267)。
2. **legacy 页面结构**(routes.ts:57-103):`/model/`→redirect `/model/domain`;OverviewContainer(左树 DomainList + Outlet)→ DomainManager → DomainManagerTab 五页签——**overview 页签实为「数据集管理」**(constant.ts:101 DOMAIN_MENU_KEY_TITLE_MAP,children=`<View />` 数据集列表,parity 4a「领域概览」系误标,勘误);modelManage=模型列表+画布(P4b);tagObjectManage 已签下线;termManage=TermTable;permissonSetting=PermissionSection(permissionTarget='domain')。menuKey 同步进 URL;**子域(parentId≠0)仅显示 modelManage 页签**(overview/term/permission 均 `hidden: !!parentId`);permissonSetting 另需 `hasEditPermission`。
3. **主题域契约**(headless/server/rest/DomainController.java,`/api/semantic/domain`):`POST /createDomain`、`POST /updateDomain`(整对象)、`DELETE /deleteDomain/{domainId}`(**无级联预检,挂账**)、`GET /getDomainList`(**平铺 List<DomainResp>**,客户端按 parentId 建树)、`GET /getDomain/{id}`。DomainResp=SchemaItem(name/bizName/description/status…)+parentId/fullPath/**viewers/viewOrgs/admins/adminOrgs/isOpen**/hasEditPermission/hasModel。legacy DomainList:新建/编辑(DomainInfoForm:name\*/bizName/描述)/删除两步(Popconfirm「确认删除吗?」),全部 hasEditPermission 门控。
4. **术语契约**(TermController.java,`/api/semantic/term`):`GET ?domainId&queryKey` → List<TermResp>;`POST /saveOrUpdate`(TermReq:id/domainId/name/description/**alias List<String>**/relatedMetrics/relateDimensions);`POST /deleteBatch`(MetaBatchReq,**取 ids 键**);`DELETE /{id}` @Deprecated 未用。legacy TermCreateForm 仅三字段:name\*/近义词(alias)/description——**relatedMetrics/relateDimensions 后端有但 UI 未暴露,不写**。
5. **数据集列表契约**(DataSetController.java,`/api/semantic/dataSet`):`GET /getDataSetList?domainId`;**`PUT /dataSet`(整对象,启停= status 1|0 切换)**;`DELETE /dataSet/{viewId}`;`GET /dataSet/{id}`(P4a-2 消费)。legacy DataSetTable 列:ID/数据集名称/英文名称/状态/创建人/描述/更新时间+操作(启停切换/编辑跳转 toDatasetEditPage/删除 Popconfirm)。**勘误:parity #8 service 证据列 viewInfo 三接口,但数据集列表实走 dataSet 组**;legacy 侧 createOrUpdateViewInfo(viewInfo/)与 PUT dataSet 并存,P4a-2 摸底时定保存端点归属。卡片「关联模型」需 `GET /api/semantic/model/getAllModelByDomainId?domainId`(只读)。
6. **权限页签现状缺陷**(Permission/PermissionAdminForm.tsx,permissionTarget='domain'):getDomainDetail 回填**全量 spread 脏字段**;**onValuesChange 即改即存**(与 P3-3 已修的 agent 权限页签同款缺陷);保存体=`{...classDetail 全量, admins, adminOrgs, viewOrgs, viewers, isOpen:0|1}` → updateDomain。字段:管理员 admins(SelectTMEPerson)/按组织 adminOrgs/设为公开 Switch/关闭时 viewOrgs(组织)+viewers(个人)。**/api/auth/queryGroup|createGroup|updateGroup|removeGroup(AuthGroup)是模型权限专用**(PermissionTable 仅 permissionTarget==='model' 渲染)——P4b 范畴,本包不碰。
7. **mockup §3.2**(supersonic_redesign_mockup.html:2069-2610+模态 2727/2759):面包屑+①左侧主题域目录(标题+＋新建+搜索框+列表)+②域头(图标+标题+统计徽标「n 数据集 · n 模型 · n 指标 · n 维度」+描述+主操作「创建数据集」)+4 页签(数据集管理/模型管理/术语管理/权限管理,前三带计数徽标)+③数据集管理(工具栏搜索+状态筛选 全部/已启用/已停用+**卡片/列表双视图**+表格六列+全页编辑台)+术语(快速添加行 名称+别名逗号+说明+批量选择条+批量删除+表格六列+编辑模态)+权限(**双卡:管理权限+访问权限**,公开 toggle+关闭时可见组织/可见个人)+新建主题域模态(名称\*/描述/图标,未选图标用首字母头像)+术语编辑模态。**浮动保存条(sysSaveBar:2792)属系统设置 P5;行级权限规划态卡(2494)属模型详情 P4b 且 mockup 自标「规划中·需后端支持」=演示态排除**;计划 §5.2 P4a 行「版本历史与浮动保存条」经查为措辞串扰——数据集后端无版本管道(viewInfo 直改),本包不实现版本历史,签字点 6 澄清。
8. **console 现状**:MIGRATED_ROUTES 7 条;i18n 懒注册基建就绪(第三刀 zh-CN-domain.ts);无全局导航壳(/model URL 直达,同 /agent /plugin);H2 种子:standalone 默认仅跑 S2VisitsDemo(`s2.demo.names` 可配,S2BaseDemo:73),程序化建主题域+术语+数据集/模型/指标;**H2 文件库跨重启持久,字段环境会演进——真机预期计数不写死**(P3-4 教训)。

## 0. 六项输入齐备度(§6.2 缺一不开工)

1) parity #4/4a/4d/4e 处置列待定→本包签字定「保留(P4a 两刀,P4a-1 迁移)」(签字点 1);2) 后端契约:domain/term/dataSet 三组端点+DTO 全部在库可读 ✓;3) Mockup 锚点 ①②③+两模态+排除项 ✓;4) fixture:域树/数据集/术语三组占位构造 ✓;5) 预算预案(§7)✓;6) 并发语义:全非版本化直接保存(后写覆盖,与旧版一致);域/数据集/术语删除均两步确认 ✓。

## 1. 范围(P4a-1)

- **`/model` 路由**:懒加载注册入 manifest(7→8);**domainId/tab 走 React Router search params**(计划 §2 已定 menuKey 进 search params):`/model?domainId=1&tab=termManage`;无 domainId 时默认选中首个域+tab=overview。
- **左侧主题域目录树**:getDomainList 平铺数据按 parentId 建两级树;搜索框客户端过滤;新建按钮(hasEditPermission 门控)→新建模态(name\*/bizName/描述,parentId=0 顶层);节点编辑模态(同字段);删除两步(文案如实提示无级联);选中域写入 search params。
- **域头**(mockup ②):图标/标题/描述+数据集计数徽标(统计徽标只做数据集数,模型/指标/维度数 P4b 补)。
- **数据集管理页签**(顶层域默认页签):工具栏(搜索框客户端过滤 name/bizName/description+状态筛选 全部/已启用/已停用+卡片/列表双视图切换);表格六列(ID/名称/英文名称/状态/创建人/更新时间);卡片视图(mockup ③ 形态,关联模型名走 getAllModelByDomainId 只读映射);行操作:启停(PUT dataSet status 切换)+删除两步;**新建/编辑入口 P4a-2 承接**(签字点 3)。
- **术语管理页签**:表格(勾选/术语名称/近义别名/业务口径说明/创建人/更新时间/操作 编辑+删除)+快速添加行(名称+别名逗号分隔+说明)+批量选择条(批量删除两步)+编辑模态(name\*/alias 逗号拆数组/description);搜索框发 queryKey。
- **权限管理页签**(hasEditPermission 才显示):mockup 双卡信息架构——管理权限卡(admins 编辑+chips、adminOrgs)+访问权限卡(设为公开 Switch+关闭时 viewOrgs/viewers);**显式保存**修正 legacy onValuesChange 即改即存+全量 spread:dirty 徽标+离开守卫+保存体白名单恰 DomainReq 键(P3-3 权限页签模式复用)。
- **子域空态**:parentId≠0 的域选中→仅显示说明空态(legacy 子域仅 modelManage 页签,P4b 承接)。
- **纯逻辑**:domain-logic.ts——平铺建树/树搜索过滤/域保存体白名单/alias 逗号拆分与拼接/数据集状态筛选,独立 .ts+单测。
- **排除**:modelManage 页签内容与画布(P4b);数据集全页编辑台+新建模态(P4a-2);面包屑(既有页头形态一致,编辑台返回用 ← 按钮,P4a-2);行级权限规划态卡(演示态);AI 描述智能填充/描述锁定(P4a-2 摸底,涉及 mockDataSetDescription 演示行为红线);浮动保存条与版本历史(P5 形态/后端无管道);主题域子域创建(仅顶层,树如实渲染后端返回的父子);mockup 演示数据;发布顺序约束本切片纯前端不适用。

## 2. 接口 × 交互(以契约为准)

| 交互 | 接口 | 要点 |
|---|---|---|
| 域树+计数 | GET /api/semantic/domain/getDomainList | 平铺 List<DomainResp>;parentId 客户端建树;hasEditPermission 门控编辑;isOpen/admins 权限页签回填 |
| 新建主题域 | POST /api/semantic/domain/createDomain | 白名单恰键{name,bizName,description,parentId=0}(SchemaItem 继承键实施时核对) |
| 编辑主题域 | POST /api/semantic/domain/updateDomain | 整对象;权限页签保存同走此端点 |
| 删除主题域 | DELETE /api/semantic/domain/deleteDomain/{id} | 两步;无级联预检挂账,文案如实 |
| 术语列表 | GET /api/semantic/term?domainId&queryKey | queryKey 可选(搜索框) |
| 术语保存 | POST /api/semantic/term/saveOrUpdate | 白名单恰五键{id?,domainId,name,alias[],description};relatedMetrics/relateDimensions 不写 |
| 术语批量删除 | POST /api/semantic/term/deleteBatch | {ids:[…]}(MetaBatchReq 仅取 ids) |
| 数据集列表 | GET /api/semantic/dataSet/getDataSetList?domainId | 勘误:parity #8 service 证据写 viewInfo,实走 dataSet 组 |
| 关联模型名 | GET /api/semantic/model/getAllModelByDomainId?domainId | 只读;卡片视图映射 |
| 数据集启停 | PUT /api/semantic/dataSet | 整对象回传+status 切换(1 启用/0 停用,实施对 enum.ts 核对) |
| 数据集删除 | DELETE /api/semantic/dataSet/{viewId} | 两步 |

## 3. Mockup 锚点与排除(supersonic_redesign_mockup.html §3.2)

- 采纳:①左侧目录(标题+新建+搜索);②域头(图标+标题+描述+数据集计数徽标);页签栏带计数徽标(数据集/术语);③数据集管理工具栏(搜索+状态筛选+卡片/列表双视图)+表格六列;术语快速添加行+批量选择条+表格六列+编辑模态;权限双卡(管理权限/访问权限+公开 toggle 联动);新建主题域模态;术语编辑模态。
- 排除:面包屑;统计徽标中模型/指标/维度数(P4b);「创建数据集」主按钮(P4a-2);数据集全页编辑台(P4a-2);模型管理页签与画布(P4b);行级权限规划态卡(演示态);浮动保存条(P5);演示数据;图标选择器首字母头像(域图标后端 SchemaItem 无图标字段——mockup 装饰形态,排除;标题用首字占位样式同既有页头)。

## 4. 契约 fixture(MSW 思路 page.route,脱敏)

- domainTreeFixture(占位主题域 A/B 顶层+占位子域挂 A 下;isOpen/hasEditPermission 覆盖可编辑/只读两态;零真实业务名——「超音数」「歌手」等不进 fixture);dataSetRowsFixture(3 条占位:启用/停用/启用,creator 占位人);termRowsFixture(占位术语含 alias 数组)。有状态副本语义对齐后端:term 按 domainId 过滤;dataSet 启停=PUT status 生效;deleteBatch 按 ids 删;域删除/编辑真实生效。
- handlers 新文件 installDomainRoutes(e2e 专属,不与 agent/plugin 共用);路由注册序注意 LIFO:精确路径先注册,`**/api/semantic/domain/*` 通配兜底 DELETE(P3-4 glob 坑:带尾段通配不匹配无尾段根路径,createDomain/updateDomain 走精确路由)。
- 红线:fixture 零真实业务名/url/密钥;遥测只含固定事件名与状态。

## 5. 状态清单(计划 §4.1 逐项)

- features/domain/api.ts:DomainResp/DomainReq/TermResp/TermReq/DataSetRow 类型+六组调用。
- features/domain/domain-logic.ts+domain-logic.test.ts:建树/过滤/白名单序列化/alias 拆拼/状态筛选。
- features/domain/domain-tree.tsx:左目录树+搜索+新建/编辑/删除入口。
- features/domain/domain-list-page.tsx:工作台壳(域头+页签栏+计数徽标+search params 同步+子域空态)。
- features/domain/dataset-tab.tsx:工具栏+卡片/表格+启停+删除两步。
- features/domain/term-tab.tsx+术语编辑模态:快速添加+批量删除+编辑。
- features/domain/permission-tab.tsx:双卡+显式保存+dirty 徽标+离开守卫。
- shared/i18n/zh-CN-domain.ts:懒注册第三刀;组件模块顶层 registerMessages;zh-CN.ts 不新增 key(首屏 270KB 红线)。
- app/router.tsx 懒加载+app/migrated-routes.ts 加 `/model`+`pnpm run manifest` 重生成(7→8)。
- e2e/domain.spec.ts+fixtures/handlers(installDomainRoutes 新文件)。

## 6. 验收用例(Given/When/Then,AI 草稿;新 spec e2e/domain.spec.ts 自编号 1-8,回归五 spec 全绿)

1. **树渲染与域切换**:3 域 fixture(含子域);树两级渲染;选中域→search params domainId 更新+域头标题/计数刷新;搜索框过滤树。
2. **主题域 CRUD**:新建模态保存体恰键;编辑回填 name/bizName;删除两步(取消无变化→确认行消失)。
3. **数据集列表与筛选**:3 行 fixture 渲染;状态筛选三档客户端过滤;搜索命中 name/bizName;卡片/列表切换。
4. **数据集启停与删除**:启停→PUT body status 翻转恰键;删除两步→行消失+计数刷新。
5. **术语管理**:列表渲染;快速添加→saveOrUpdate body {domainId,name,alias:[拆分数组],description} 恰键;编辑模态回填 alias 拼回逗号;勾选批量删除→deleteBatch body {ids}。
6. **权限页签**:hasEditPermission=false 域→页签不渲染;公开 toggle→关闭时显示 viewOrgs/viewers;修改后**不自动保存**,dirty 徽标出现→保存→updateDomain body 白名单恰键;离开守卫弹层。
7. **子域空态**:选中子域→说明空态(模型管理 P4b)。
8. **深链**:`/model?domainId=…&tab=termManage` 直落术语页签。

回归:agent/database/llm/plugin/domain 五 spec 全绿。

## 7. 交付物与 DoD(计划 §7.1)

- 六门禁全绿:typecheck/eslint/stylelint/vitest/build+manifest 漂移/size-limit。
- 预算:manifest 7→8 条目;**新 chunk 语义建模页(目录+页签区)20KB**;首屏合计 270KB 红线不动(i18n 全走 zh-CN-domain.ts 懒注册);既有各子项预算不动。
- e2e:domain.spec 8 用例+回归五 spec 全绿。
- 真机只读验收(9080 standalone,P4a-1 dist 部署):深链 `/webapp/model`;真实 S2VisitsDemo 种子渲染(域/数据集/术语计数以现场为准不写死);网络审计非 GET 仅 login/telemetry 白名单,零写端点触发,种子零接触。
- parity #4/4a/4d/4e 处置列回填「保留(P4a 两刀;P4a-1 已完工 日期)」;§9 实施注记回填;feat/docs 两笔提交(推送由用户手动执行)。

## 8. 后续

P4a-2 数据集全页编辑台(摸底项:保存端点归属 createOrUpdateViewInfo vs PUT dataSet、DataSetReq queryConfig 查询设置结构、责任人 owner 字段、描述锁定 datasetDescriptionSync 真实语义、AI 智能填充 mock 端点红线定案、字段池转移 ViewModelConfigTransfer、明细展示字段);P4b 模型与画布+modelManage 页签;P5 指标/系统/登录。后端挂账移交:主题域删除无级联预检(实况勘误见 §9-1:模型预检存在,数据集/术语不级联)。

## 9. 实施注记(2026-12-27 完工回填)

1. **勘误(任务包初稿两处,签字前摸底已自纠、随签生效)**:①deleteDomain 后端**存在模型预检**(DomainServiceImpl 抛「该主题域下还存在模型， 暂不能删除」),初稿误记无预检;数据集与术语仍不级联清理,确认文案如实告知并挂账。②StatusEnum=ONLINE 1/OFFLINE 2/DELETED 3(初稿 §2 误写 1|0);启停仅 1|2 可切,3 终态禁用。
2. **useMutation 禁用惯例(新坑)**:本刀首用 @tanstack/react-query useMutation,把 mutationObserver+useMutation 两模块首次拉入 vendor-query(+2.7KB raw)→首屏 270.33/270、vendor-query 12.25/12 双红;改用 P3-3/P3-4 手写提交态(状态变量+try/finally)后回基线 269.71/270、11.63/12(vendor-query hash 与 HEAD 一致)。**后续切片一律手写提交态,不引 useMutation。**
3. **e2e route glob 补坑(P3-4 之延续)**:Playwright glob `*` 不跨 `/`——deleteDomain 双段尾 `/deleteDomain/{id}` 须 `**/api/semantic/domain/**`;getDataSetList/saveOrUpdate 尾段路由须通配+精确两条拆分(GET 根路径带查询串用 `term*` 收尾、POST 子路径用 `term/*`),与 P3-4「无尾段根路径不匹配带尾段 glob」合成完整坑册。
4. **权限草稿与 TanStack structural sharing**:permDraft effect 依赖 [selected 行引用]——React Query 内容不变引用不变,未保存草稿不被列表 refetch 打断;保存成功 invalidate 后行=草稿,dirty 徽标自动消失,无需手动复位。
5. **编辑域防覆盖策略**:updateDomain 为 DomainReq 整对象覆盖,编辑模态保存体=permissionBody(行基线十键)+基础三键,权限草稿不在编辑模态内联(两态互不串)。
6. **树搜索语义**:命中自身保留整棵子树(antd 搜索体感),否则仅保留命中路径;孤儿域(parentId 指向不存在)按顶层兜底。
7. **域新建仅顶层**(parentId=0,mockup 树头「＋ 新建」入口;旧版亦无子域创建 UI);数据集卡片不做「关联模型」列(DataSetResp 不内联模型关联,parity #4 摸底注记兑现)。
8. **真机只读验收记录(2026-12-27,logs-p4a1-boot.log)**:dist+--dist manifest→`dist-run/.../conf/webapp-next`(classpath 首位覆盖)→9080 起服 27s;API 直发登录(name+AES-ECB 密文)token 写 SUPERSONIC_TOKEN;深链 `/webapp/model` Spring 分流进新控制台——真实种子**共 4 个主题域/树 12 节点两级/默认选中「产品数据域」(supersonic 演示域,1 数据集)/术语 2 行/权限双卡 1/1+保存键在场无 dirty(只读查看不点保存)**;回归 `/webapp/agent/1`(testid 10 命中)与 `/webapp/plugin`(2 行)正常;网络审计非 GET 共 11=telemetry 9+plugin query 2(只读语义查询 POST,P3-4 白名单同款),**写端点 0、种子零接触**;遥测载荷无敏感串(grep password/token/appKey/sk-/Bearer/prompt=0)。验收脚本仓库外临时件用后即删。
9. **交付总账**:domain feature 11 文件(api/逻辑/组件六件/单测/i18n);vitest 217=195+22;e2e 42=34+8;manifest 7→8;size-limit 新 chunk 9.32/20KB,首屏 269.71/270;route-manifest/size-limit/manifest 门禁全绿。

## 六项签字点(呈报,确认前不动工)

1. **切刀**:P4a 拆两刀——P4a-1 本包(目录+数据集列表+术语+权限),P4a-2 数据集全页编辑台(深链 /model/dataset/:domainId/:datasetId)。
2. **路由与页签**:/model 单路由入 manifest(7→8),domainId/tab 走 search params(计划 §3.3 既定);modelManage 页签本期不渲染(P4b 补位),子域选中显示说明空态;面包屑不实现。
3. **数据集列表**:搜索+状态筛选(客户端)+卡片/列表双视图(mockup ③ 采纳,legacy 仅表格)+表格六列+启停+删除两步;**新建/编辑入口本期不渲染**(P4a-2 与编辑台一并上)。
4. **权限页签重构**:双卡信息架构+**显式保存**修正 legacy onValuesChange 即改即存+全量 spread 缺陷(dirty 徽标+离开守卫,保存体白名单恰 DomainReq 键);hasEditPermission 门控显示。
5. **术语与主题域**:术语=快速添加+编辑模态(name\*/alias 逗号/description)+批量删除两步,保存体恰五键不写 relatedMetrics/relateDimensions;主题域=新建/编辑(name\*/bizName/描述)+删除两步(无级联文案如实);域图标选择器不实现(后端无字段)。
6. **预算与验收**:i18n 第三刀 zh-CN-domain.ts 懒注册(首屏 270 红线);新 chunk 20KB;e2e 新 spec 8 用例+回归五 spec;真机只读深链 /webapp/model、种子计数不写死;数据集后端无版本管道,「版本历史与浮动保存条」不实现(计划行 181 措辞串扰,浮动保存条属 P5 系统设置)。
