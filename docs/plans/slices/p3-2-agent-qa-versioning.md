# 切片任务包:P3-2 问答配置流水线与整包版本化(`/agent/:agentId` 问答配置页签 + 版本闭环 + 并发冲突方案 + 卡片视图回补)

- 状态:**完工**(2026-12-27;六门禁 + e2e 21/21 + 真机只读验收全过;签字即锁定 §5/§6;实施注记见 §9)
- 日期:2026-12-27 | 计划归属:P3 助理与插件(第二刀/P3 核心刀) | 模板:`docs/plans/templates/slice.md` | 参考:计划 §5.2 P3 行;p3-1 §8 切刀路线;前置=p3-1 完工(da309bd8f/951f23908)

## 0.b 开工前摸底结论(2026-12-27,源码定案)

1. **旧 qa 页签 = `modelConfig`(问答处理流水线)**:左侧阶段分组——`CHAT_APP_PIPELINE_GROUPS` 四阶段(01 问题理解/02 意图与问题规划/03 SQL 生成与修正/04 结果与回答)+`CHAT_APP_BRANCH_GROUPS` 分支与旁路(SMALL_TALK/REWRITE_ERROR_MESSAGE+MEMORY_REVIEW)+未分组「其他场景」兜底;场景卡片(enable 小开关+未保存点标+依赖警告图标)点击切换右侧全宽编辑器。分组常量单一数据源在 `chat-sdk/src/common/chatAppPipeline.ts`(纯常量,可复刻进新壳,零运行时依赖);14 个场景键 **UPPER_CASE**(`SMALL_TALK`/`S2SQL_PARSER`/`QUERY_PLANNER`…),与 `getModelAppList` 服务端键一致(`ChatModelController.java:63-87` ChatAppManager 键原样透出)——**P3-1 fixture 用的小写键(smallTalk/dataInterpreter)与真机不符但自洽**(新建合并透传服务端键,真机无碍);P3-2 fixture 换真实 UPPER_CASE 键,P3-1 fixture 不回改。
2. **版本闭环五接口全在契约**(list/versionDetail/diff/create/activate;versionDetail 快照 `Map<String,Object>`→前端 `AgentVersionSnapshot` 类型化;`AgentVersionDiffResp`/`FieldDiff` schema 与旧版类型逐字段一致)。语义(旧实现全链):`createAgentVersion({promptProfile?,toolConfig?,chatAppConfig?,remark?,activate?})` 整包不可变快照(remark 前端限 200/后端 500);contentHash 去重+`created` 标志→四种结果文案(已保存并生效/与当前生效一致未生成新版本/与历史版本一致直接设为生效/与已有候选一致可复用);激活=原子切换+激活后 getAgentVersionDetail 回填编辑器与基线;载入编辑=仅回填+`loadedFromVersion` 标记;抽屉 diff=基准/对比双选择器+`promptProfileDiff`/`toolConfigDiff`/`chatAppDiffs`(appKey→field→{before,after}),prompt 双栏 pre,其余 Tag→Tag(`FIELD_LABELS` 条目表 7 字段+`formatDiffValue` 格式化,chatModelId 显示「名称 (#id)」)。
3. **版本化 dirty 三路**:chatAppConfig 场景级 `normalizeChatAppForCompare` 七字段(enable/chatModelId/prompt/intercept/resultCorrectionEnabled/temperature/selfConsistencyNumber——null/字符串数字/undefined 归一)+promptProfile+tools;未保存计数三处呈现(页签 Badge+流水线 Alert+场景卡点标);保存前 `sanitizeChatAppPayload` 归一(模板∪当前键合并,字段白名单 9 键)。**toolConfig 属版本化整包但工具页签属 P3-3——P3-2 保存时只读透传当前 toolConfig,dirty 不计入**。
4. **依赖提示三套**:`getSmallTalkDependencyStatus`(缺模型/缺规划器(QUERY_PLANNER 或旧 INTENT_ANALYSIS)/缺拦截+`enablePlannerAndIntercept` 一键开启并补默认模型);`isCorrectorMissingModel`(S2SQL/PHYSICAL 修正场景开启无模型→「运行时自动安全跳过」警告);`isMemoryReviewMissingModel` 同构。QUERY_PLANNER 主开关关闭时旧场景仍生效提示+高级配置链接;QUERY_DECOMPOSE_NECESSITY 嵌套高级配置(必要性判定自定义提示词)。
5. **场景特有字段**:intercept(INTENT_ANALYSIS/QUERY_PLANNER)、resultCorrectionEnabled 三态(DATA_INTERPRETER,FOLLOW_GLOBAL/ENABLED/DISABLED,与系统设置运行模式联动语义入 tooltip)、selfConsistencyNumber(1-10)+temperature(0-1)(S2SQL_PARSER;SC>1 时提示 Token 倍数+建议 Temperature 0.2~0.5)、prompt 编辑器(除 QUERY_PLANNER 全场景:「跟随系统默认/已自定义覆盖」Tag+恢复跟随+载入系统模板+变量提示 `getPromptVariableTips` 按 S2SQL_CORRECTOR/PHYSICAL_SQL_CORRECTOR/MEMORY_REVIEW 特化)。
6. **批量设置模型=纯客户端改表单**(P3-0 已定):选目标模型→应用到已启用/全部场景(仅场景清单范围内),成功提示「点击上方按钮即可整包保存」。
7. **并发编辑真缺口**(p3-1 §0.b-4 挂账):createVersion 无 baseVersion 期望校验——A/B 双开基于 v3,A 存→v4 生效,B 再存→v5 静默生效。前端方案见签字点 2;后端整改挂账不变、不等。
8. **Mockup 增强项(旧版没有)**:Ⓕ 场景搜索+仅看已启用、Ⓖ 每阶段最多 4 项折叠+横向滚动、Ⓑ 独立变量面板(旧版为 tooltip)。取舍见签字点 5。
9. **非 admin**:版本五接口全 requireAdmin(p3-1 §0.b-5 已定)——非 admin 连版本列表都 403,qa 页签须只读降级(签字点 3)。

## 0. 六项输入齐备度(§6.2 缺一不开工)

| 输入 | 状态 |
|---|---|
| 1. 功能对照表行 | ✅ #2 处置列已签(2026-12-27;四刀划分含本刀,P3-1 已完工标注) |
| 2. 能力矩阵行 | ✅ §1 版本五行(requireAdmin/快照不可变/409/remark 载体)P3-0 已回补;本切片无新修订 |
| 3. Mockup 锚点 | ✅ §2.5 版本条(ⓋⓋ₂)+Ⓐ 横向流水线+Ⓑ 全宽编辑区+Ⓒ 参数一行+Ⓕ 搜索/仅看已启用+Ⓖ 折叠+版本抽屉;演示行为排除见 §3 |
| 4. 契约 | ✅ 版本五接口+AgentVersionDO/CreateReq/DiffResp/FieldDiff 全在 openapi.d.ts;getModelAppList 已有;LLM 选项源见 §2 安全注记 |
| 5. 状态清单与验收用例 | ✅ §5、§6(AI 草稿,签字即锁定) |
| 6. 模板引用 | ✅ `templates/slice.md`;p3-1 同构续作 |

## 1. 范围

**做**:
- qa 页签启用(替换 P3-1 禁用占位):横向流水线(四阶段+分支与旁路折叠行+其他场景)+场景卡片(enable 开关/未保存点标/依赖警告图标)+右侧全宽编辑器(阶段号+场景名+appKey+描述+参数行+prompt 编辑)
- 场景编辑字段全量(§0.b-5):enable/chatModelId(allowClear+「留空继承」占位)/intercept/resultCorrectionEnabled 三态/selfConsistencyNumber+temperature(S2SQL_PARSER)/prompt(跟随系统默认 Tag+恢复+载入模板+变量提示)
- 依赖提示三套+SMALL_TALK 一键开启(§0.b-4)
- 批量设置模型(应用到已启用/全部场景)
- 版本条(Ⓥ):实验备注(≤200)+存为候选版本+保存并生效(含 dirty 计数)+版本管理按钮(生效 vX)+载入提示+撤销修改
- 版本抽屉:版本列表(生效中/候选快照 Tag+remark+createdBy/createdAt)+与生效版对比+载入编辑+设为当前生效(Modal 确认,激活后回填编辑器+基线重置)+结构化 diff(双选择器+三区渲染)
- 保存语义:两段式对齐旧版——basic 有脏字段时先 `updateNonVersionedFields`(P3-1 路径)再 `createAgentVersion({agentId,promptProfile,toolConfig(只读透传),chatAppConfig(白名单归一),remark,activate})`;contentHash `created` 四分支文案;版本列表刷新
- **并发冲突方案(签字点 2)**:前端乐观校验——「保存并生效」前重查版本列表,生效版本较本地基线前进→确认弹窗(基于最新覆盖保存/取消);候选版本不可变、无冲突概念
- **非 admin 只读降级(签字点 3)**:qa 页签配置只读渲染(数据来自 agent 列表)+「版本管理需管理员权限」提示+无版本条/保存按钮
- 新建态(/agent/new):qa 页签可编辑,「保存并生效」=P3-1 POST 创建路径(模板合并、prompt 置空红线不变),创建后转编辑态
- 纯逻辑抽测第一批:`features/agent/version-logic.ts`(normalizeChatAppForCompare/sanitizeChatAppPayload/dirty 计算/formatDiffValue+FIELD_LABELS)+`qa-dependency.ts`(依赖三查)+单测
- 卡片视图回补(Ⓥ 列表):表格/卡片切换;卡片=名称/描述/状态/更新时间,行点击进详情;Ⓦ 对话测试不渲染(P6)
- 场景搜索+仅看已启用(Ⓕ);阶段横向滚动(Ⓖ 简版)
- 遥测:agent.qa_save/version_activate/version_load/diff_view/batch_model action(记 appKey 与计数,**零 prompt/字段值**)

**不做**:工具配置页签(P3-3;toolConfig 只读透传)、记忆/权限页签(P3-3)、用户端预览(Ⓛ P3-3)、对话测试(Ⓦ P6)、Mockup「待发布草稿/发布新版本」区块(草稿概念不存在,后端只有不可变候选快照+激活)、「每阶段 4 项折叠」完整版(Ⓖ 只做横向滚动)、独立变量面板(Ⓑ tooltip 即可)、PromptController 热重载管理界面(P5+)、并发编辑后端校验(整改挂账)、P3-1 小写 fixture 回改。

## 2. 接口 × 交互(以契约为准)

| 交互 | 接口 | 契约证据 |
|---|---|---|
| 版本列表 | `GET /api/chat/agent/versions?agentId` | data: `AgentVersionDO[]`(requireAdmin,非 admin 403) |
| 版本详情/载入/激活后回填 | `GET /api/chat/agent/versionDetail?agentId&version` | `{version, snapshot(Map→AgentVersionSnapshot), diff}` |
| 版本 diff | `GET /api/chat/agent/versions/diff?agentId&baseVersion&targetVersion` | `AgentVersionDiffResp`(chatAppDiffs: appKey→field→FieldDiff) |
| 存候选/保存并生效 | `POST /api/chat/agent/versions` | body: `AgentVersionCreateReq{promptProfile?,toolConfig?,chatAppConfig?,remark?,activate?}`→`AgentVersionDO`(`created`=去重命中标志) |
| 设为生效 | `POST /api/chat/agent/versions/activate?agentId&version` | `AgentVersionDO`;非 admin 403 |
| 场景模板 | `GET /api/chat/model/getModelAppList` | `Record<appKey,{name,description,enable,prompt,intercept?,chatModelId?}>`(UPPER_CASE 键) |
| LLM 选项(chatModelId 下拉) | `GET /api/chat/model/getChatModels` | 脱敏源(P2-3 定案:getModelList 明文不用);仅取 id+name |

**安全注记(红线)**:①prompt 内容仅存在于编辑器 DOM 与保存请求体——telemetry payload/单测快照/e2e 断言零 prompt 值;②fixture prompt 一律占位短句或空串;③LLM 选项走 getChatModels 脱敏源,不引 getModelList 明文;④chatModelId/appKey/计数为非敏感可入遥测;⑤失败真实报错(403/409/网络),不伪造成功。

## 3. Mockup 锚点与排除(docs/ui/supersonic_redesign_mockup.html §2.5、§3、版本抽屉)

- §2.5 Ⓥ 版本条(vX 生效中徽标+实验备注 Ⓥ₂+存为候选版本+保存并生效+版本管理按钮)+qaVerNotice(载入提示+撤销修改)→ 做;「发布」措辞→「生效」(后端 activate 语义,沿 p3-1 §3 排除项)。
- Ⓐ 横向流水线(01→04 阶段序号+全开关状态一屏)→ 做;Ⓕ 场景搜索+仅看已启用 → 做;Ⓖ 每阶段 4 项折叠 → 简版(仅横向滚动,折叠后置);Ⓑ 全宽编辑区+Ⓒ 参数一行 → 做(变量提示维持 tooltip,不做右面板)。
- 版本抽屉:候选版本/历史版本列表+diff → 做;「待发布草稿/发布新版本」区块 → **不实现**(草稿不存在,以候选/生效真实语义呈现);抽屉演示联动(文案随演示脚本变化)不实现。
- Ⓤ 批量设置模型 → 做;Ⓦ 对话测试 → 不渲染(P6)。
- 演示行为排除:①发布/回滚只弹提示(p3-1 §3 已排除,本刀接真实接口);②Mockup 数据联动;③任意登录(矩阵 §6-1)。

## 4. 契约 fixture(MSW,脱敏)

- `agent-fixtures.ts` 扩展:场景键换真实 UPPER_CASE(SMALL_TALK/S2SQL_PARSER/S2SQL_CORRECTOR/DATA_INTERPRETER/QUERY_PLANNER/QUERY_DECOMPOSE/MEMORY_REVIEW 等,prompt 一律占位短句或空串);版本 fixtures:v1 active(初始)/v2 snapshot(remark=占位)/v3 snapshot;`versionDetail` 返回 snapshot 整包+diff 样例;`versions/diff` 返回两场景字段差(chatAppDiffs);FORBIDDEN_ID 档对版本五接口 403;非 admin 用户 fixture(新增,供签字点 3 用例)。
- `getChatModels` 返回 2 个 LLM(id+name,无密钥字段)。
- e2e `page.route` 同构 p3-1(LIFO 注册序+`request:start` 捕获请求体);有状态副本跨用例残留约束沿 p3-1(失败档先于成功档)。

## 5. 状态清单(计划 §4.1 逐项)

| 状态 | 表现 |
|---|---|
| qa 加载中(模板/LLM 选项) | 编辑器骨架 |
| 模板/LLM 失败 | 错误态+重试+`action('agent.qa.load','fail')` |
| 场景选中 | 默认第一个(S2SQL_PARSER 置顶,沿旧版);卡片点击切换 |
| 场景 dirty | 场景卡点标+页签 Badge+Alert 计数+撤销修改 |
| 保存并生效 中/成功/失败 | 按钮 loading/`created` 四分支文案/`message`+`fail`(403 无权限文案) |
| 存候选 中/成功/失败 | 同上;成功提示「线上仍为 vX」 |
| 内容一致(created 命中) | 对应复用文案,版本列表刷新 |
| 激活 中/成功/失败 | 行 loading/激活后回填编辑器+基线重置/失败真实报错 |
| 载入版本 | 回填+「已载入 vX」标记+撤销修改可用 |
| diff 加载/无变化/有变化 | loading/「两个版本输出配置完全一致」/三区结构化渲染 |
| 非 admin | qa 只读+版本管理不可用提示(签字点 3) |
| 新建态 qa | 可编辑;保存=创建(P3-1 路径) |
| 并发冲突(保存前检测) | 确认弹窗:基于最新覆盖保存/取消(签字点 2) |
| 遥测 | qa_save/version_activate/version_load/diff_view/batch_model;payload 无 prompt |

## 6. 验收用例(Given/When/Then,AI 草稿)

1. **(单测)normalize/sanitize**:七字段对比归一(null/字符串数字/undefined);保存体场景对象白名单恰好 `{name,description,prompt,enable,chatModelId,intercept,resultCorrectionEnabled,temperature,selfConsistencyNumber}`。
2. **(单测)依赖三查**:SMALL_TALK 开+缺模型/缺规划器/缺拦截三档 reasons 正确;corrector 与 memoryReview 缺模型警告;一键开启输出=planner+intercept+默认模型。
3. **(单测)dirty 三路**:改 prompt→dirtyAppKeys 含该场景;改 promptProfile→计数+1;toolConfig 变化不计入。
4. **(e2e)qa 页签渲染**:阶段分组+序号 01-04+场景开关状态;S2SQL_PARSER 默认选中;仅看已启用过滤;搜索定位。
5. **(e2e)编辑+保存并生效**:改场景 prompt→保存体含 chatAppConfig 白名单字段+promptProfile+toolConfig(透传)+activate:true;成功文案;版本徽标前进。
6. **(e2e)存候选**:填 remark→activate:false→提示「线上仍为 vX」;版本列表出现候选快照。
7. **(e2e)版本抽屉**:列表 Tag(生效中/候选快照);与生效版对比→diff 渲染(场景卡+字段行+prompt 双栏);载入编辑→回填+载入标记;设为生效(Modal 确认)→徽标更新。
8. **(e2e)并发冲突**:后台改版本列表返回(模拟他人保存)→保存并生效→确认弹窗;取消不发版本请求。
9. **(e2e)非 admin**:非 admin 用户 fixture→qa 只读+无版本条/保存按钮。
10. **(e2e)批量设置模型**:选模型→应用到已启用→对应场景 chatModelId 更新→整包保存体含更新值。
11. **(单测)红线**:telemetry payload 断言无 prompt 键;fixture prompt 全占位/空。
12. **(e2e)卡片视图**:列表切卡片→卡片渲染+点击进详情;对话测试按钮零渲染。
13. Playwright 关键路径:用例 4/5/6/7/8/10 进 CI。

## 7. 交付物与 DoD(计划 §7.1)

- qa 页签启用替换占位;详情页 chunk 会显著变大→**预算预案**:agent-detail 现 3.04KB gz,qa 编辑器+抽屉预估 +6~8KB→detail chunk 子项 12→约 20KB;qa 域 i18n 约 80 key 进共享词典→entry 8KB 可能超(调至 9KB 预估)——均按 p2-3/p3-1 先例**完工时报实测总账申请子项调整,总账 270KB 不动**;若总账顶不住,版本抽屉拆独立懒 chunk 由详情页二次 lazy(兜底预案)。
- 代码:`features/agent/qa-pipeline.ts`(阶段分组常量复刻 chat-sdk)、`version-logic.ts`、`qa-dependency.ts`、`agent-qa-tab.tsx`、`agent-version-drawer.tsx`;列表卡片视图;照抄 features/llm 模式。
- 基建:无新前置(复用 query client/MSW/telemetry/两步确认/盲输入红线模式)。
- 测试:单测(纯逻辑三件套)+MSW 集成+Playwright 用例 4/5/6/7/8/10;lint/typecheck/test/e2e/build 双 target/size/manifest 漂移门禁全绿(manifest 应零漂移——路由未变)。
- **真机验收**:9080 深链只读导航(qa 页签真实回填+版本抽屉真实版本列表+非 admin 视角若可得);**写路径真机验收默认不做**(版本接口 requireAdmin+种子零接触红线,候选/激活写路径由 e2e/单测覆盖);如需写路径真机验证,须用户明确授权专用测试助理。
- 回退:分流清单不变(路由未增);`s2_console=legacy` 零部署回退不变。
- 矩阵/parity:无新修订(P3-0 已回补);完工后 parity #2 处置列补「P3-2 已完工」。

## 8. 后续(P3 剩余切刀)

1. **P3-3 工具/记忆/权限/预览**:工具页签(本刀只读透传的 toolConfig 转正编辑)、记忆页签(pageMemories 服务端分页+审核)、权限页签(admins/adminOrgs/viewers/viewOrgs/isOpen 显式保存)、用户端预览(Ⓛ)、纯逻辑第二批。
2. **P3-4 插件管理**:`/plugin` 列表(改发 `dataSet` 筛选)+行内编辑台;parity #3 处置列随签。
3. 遗留挂账(后端评审):deleteAgent/deletePlugin 鉴权与级联、插件 authCheck、createVersion 期望版本校验(本刀签字点 2 落前端方案后仍挂账)。

## 9. 实施注记(2026-12-27 完工回填)

**验证结果**:六门禁全绿(typecheck app+e2e 双 tsconfig / eslint+stylelint / vitest 132/132(17 文件,新增 version-logic、qa-dependency、qa-tab、drawer 四测试件)/ build 双 target(`tsc -b` + vite + manifest)/ size-limit 全子项达标 / manifest 零漂移(路由未变));Playwright e2e 全量 21/21(agent 13 条:P3-1 用例 1/3/4/6/7 + 本刀签字用例 4(qa 渲染)/5(保存并生效整包契约)/6(存候选+抽屉行)/7(抽屉 diff/载入/激活)/8(并发冲突)/9(非 admin 只读)/10(批量模型)/12(卡片视图)+ database 回归 4 + llm 回归 4;dev server 8794 由 webServer 自动起)。

**实施 delta 与发现**:

1. **并发检查 staleTime 坑(e2e 抓出的真 bug,签字点 2 的兑现修正)**:全局 QueryClient `staleTime: 30_000` 下,「保存并生效」前的 `queryClient.fetchQuery(versions)` 直接吐 30s 内缓存、从不真打网络,冲突检查形同虚设——e2e 并发用例(override 返回 active v9)翻车暴露。修复:fetchQuery 显式 `staleTime: 0` 强制 refetch。单测测不出(单测 harness 的 QueryClient 未设全局 staleTime),属「e2e 存在的独立价值」实证。
2. **Playwright route glob 两个坑**:① glob 不匹配查询串——版本五接口全带 `?agentId=…`,模式必须 `*` 收尾(`versions*` 不会误吞 `versions/diff`,因 `*` 不跨 `/`);② `?` 在 Playwright glob 中是字面量而非单字符通配(读 playwright-core globToRegexPattern 源码定案)。
3. **entry 预算子项调整(有意识决策,总账不动,§7 预案兑现)**:qa 域 ~70 条 i18n key 进共享词典 zh-CN.ts(进 entry chunk),entry 实测 gzip 9.37 KB 超 9 KB 子项 366 B → 上调 10 KB(P2-3/P3-1 同款先例);首屏合计 269.22 KB / 270 KB 内。detail chunk 实测 gzip 12.06 KB / 预算 20 KB(qa 编辑器+抽屉全进详情懒 chunk,远低于预案,拆分成立)。
4. **fixture 版本号陷阱(单测与 e2e 各踩一次)**:agent 1 版本 fixture 为 v1–v3,整包新建并生效后是 v4 而非 v2;候选新行改按备注「调参实验」唯一定位,不猜版本号。
5. **列表行内开关真 bug(单测抓出,P3-1 潜伏)**:列表测试从「MemoryRouter 裸挂」改「MemoryRouter+Routes」后,暴露行内启停开关点击冒泡到 tr onClick 误导航详情(此前被 MemoryRouter 无 Routes 时「组件不卸载」的行为掩盖)——组件补 `stopPropagation`。
6. **冲突弹窗定位三重撞名**:「取消」同时出现在 body 文案、footer 按钮、头部 ✕ 的 aria-label → e2e 按 footer 样式类 `button.s2-btn-secondary` 定位。
7. **create 态 qa 走 POST 通道落地**:buildCreateAgentPayload 增加 qaDraft 形参,仅当 qaDirty>0 时将草稿并入 chatAppConfig(9 键白名单)+visualConfig.promptProfile;P3-1 模板合并路径不变。

**真机验收记录(2026-12-27)**:dist → `dist-run/.../conf/webapp-next`(classpath 首位覆盖,同 P2-3/P3-1)→ 9080 起服 ~30s;本会话 IAB bridge 不可用,改用 Playwright(HeadlessChrome)直连 9080——同证据链且更可审计(全程 `page.on('request')` 网络审计)。legacy 登录页 AES-ECB 链路(admin,种子密码 123456,data-h2.sql:2)。`/webapp/agent` 深链:Spring 分流进新控制台,真实种子 **4 条**(超音数分析助手/企业分析助手/艺人分析助手/多数据集查询助手——P3-1 时为 3 条,新增多数据集查询助手为环境演进非本刀改动);`/webapp/agent/2`(企业分析助手)qa 页签启用:四阶段流水线渲染、7 张场景卡片真实模板回填、已启用 5 场景(REWRITE_MULTI_TURN/QUERY_PLANNER/S2SQL_PARSER/DATA_INTERPRETER/UNIT_COMPLETION_PARSER——真实模板集含 UNIT_COMPLETION_PARSER,MSW fixture 为其子集,组件按后端返回渲染无碍)、干净基线保存按钮禁用、promptProfile 选择器可用(qaReady 后渲染于基本信息 tab);版本抽屉真实列表「共 1 个版本」v1 生效中(初始版本,后端启动时自动创建——即真实后端存在版本闭环数据);telemetry.jsonl 仅 `agent.page_view`(只读导航无 qa 写事件),payload 无 prompt/appKey 值;**零触碰**:全程网络监听除 `/api/auth/**` 与 `/api/telemetry/**` 外零非 GET 请求,种子零变更(真机写路径按 §7 默认不做,由 e2e/单测覆盖)。临时验收 spec 用后即删,不入库。
