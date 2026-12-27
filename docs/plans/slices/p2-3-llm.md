# 切片任务包:P2-3 大模型连接台(`/llm` 列表 + 编辑台 + 调试抽屉 + CM6 JSON 批量编辑)

- 状态:**完工**(2026-12-27;签字与实施注记见 §9;六门禁 + e2e 8/8 全绿)
- 日期:2026-12-27 | 计划归属:P2 连接配置试点(第三刀/收官) | 模板:`docs/plans/templates/slice.md` | 参考:计划 §5.2、§6.2、§7.1

## 0.b 开工前后端语义验证(2026-12-27,源码定案)

1. **列表唯一契约源**:`GET /api/chat/model/json`(`getChatModelJsonConfig`:admin 权限过滤 + id 排序 + `maskApiKey`)。**签字稿更正(开工首日源码复核)**:`getModelList`/`getModelAppList` 后端**存在**(此前 grep 结论有误;仅 `getModelTypeList` 真不存在),但 `getChatModels` **不脱敏 apiKey**(明文回传 config),新控制台列表源仍唯一取 `/json`——不迁移理由从「端点不存在」改为「未脱敏不安全 + app 列表属 LlmSettingModal 范围」;provider 下拉用静态枚举(取值开工首日从后端 ModelFactory 支持列表定,默认 OPEN_AI)。
2. **apiKey 红线后端已内建**:读 `maskApiKey`→`"******"`;写时 `null/缺字段/"******"` 均沿用原值(`ChatModelServiceImpl` 写链),但**新增连接**带 `"******"` 直接拒(InvalidArgumentException);`debugConnection` 同语义(有 id 可用占位符,新增连接拒)。
3. **secretKey 无任何 mask/加密(新发现的现状泄露)**:明文进 config JSON 存库、明文随 GET 回传(`JsonUtil.toString` 全链)。前端红线:编辑态**内存持有**原值、DOM 不渲染;表单提交时原样随 config 回传(后端无沿用语义,缺字段=清空,同 P2-2 §0.b-1 陷阱);**JSON 文本模式渲染前把 secretKey 替换为 `"******"` 占位、保存时从内存恢复**。后端整改项(secretKey 补 maskApiKey 同款语义)记能力矩阵 §8。
4. **双保存路径并存**(旧版即如此,契约两套都在):表单走单条 `POST /api/chat/model`(新建)/`PUT /api/chat/model`(编辑,带 id);JSON 模式走 `PUT /api/chat/model/json` 全量事务(`{models[], deleteIds[]}`,内部逐条 validateConnection + 管理员校验)。
5. **getModelParameters** → `Parameter[]`(name/comment/description/defaultValue/dataType/module/value/candidateValues/dependencies),表单动态参数区按 module 分组渲染——与 P2-2 `getDatabaseParameters` 同模式。
6. **debugConnection 结构化诊断**:`ChatModelDebugResp`(success/errorType 11 类枚举 NONE/CONFIG_INVALID/DNS_ERROR/CONNECTION_REFUSED/CONNECT_TIMEOUT/READ_TIMEOUT/AUTH_ERROR/MODEL_OR_PATH_NOT_FOUND/HTTP_CLIENT_ERROR/HTTP_SERVER_ERROR/UNKNOWN_ERROR/httpStatus/latencyMs/resolvedEndpoint/effectiveConfig(含 apiKeyConfigured/apiKeyMasked)/responsePreview/tokenUsage/errorMessage/suggestion)——调试抽屉直接展示分类结论与建议,超出旧版体验。
7. **usages** → `Map<modelId, ChatModelUsageResp{agentCount, enabledAppCount, disabledAppCount, agents[]}>`,删除预检数据源(P2-1 两步删除模式的引用检查变体)。

## 0. 六项输入齐备度(§6.2 缺一不开工)

| 输入 | 状态 |
|---|---|
| 1. 功能对照表行 | ⚠️ #16 `/llm` 处置列「待定」——**开工前置:签字「保留(P2 试点)」+ 注记「JSON 文本模式保留并升级 CM6;LlmSettingModal 不迁移」** |
| 2. 能力矩阵行 | ✅ §2 接口×交互表;secretKey 现状泄露新增记矩阵 §8 后端整改 |
| 3. Mockup 锚点 | ✅ §2.9:⓺⓵ 统一页头(概览计数+搜索+新建)、⓺⓶ 表格(模型名/协议/创建人/更新时间,行点击联动)、⓺⓷ 右侧编辑台(Model/URL/Key+温度/超时+内嵌连接测试) |
| 4. 契约 | ✅ 9 端点全在 openapi.json(openapi.d.ts 已生成) |
| 5. 状态清单与验收用例 | ✅ §5、§6(AI 草稿,签字即锁定) |
| 6. 模板引用 | ✅ `templates/slice.md` |

## 1. 范围

**做**:
- 列表页 `/llm`(入 `migrated-routes.ts` → 5 条):概览计数(⓺⓵)、搜索(名称/描述)、表格(模型名/provider/创建人/更新时间)、行点击 → 右侧编辑台(⓺⓷;小屏 <960px 全屏抽屉)
- 「新建大模型连接」入口 + 编辑台表单:核心字段(modelName/baseUrl/apiKey/temperature/timeOut/description)+ 高级折叠区(provider/apiVersion/endpoint/secretKey/topP/maxRetries/logRequests/logResponses/enableSearch/jsonFormat/jsonFormatType/enableThinking/reasoningEffort)+ `getModelParameters` 动态参数区
- **密钥红线**:apiKey 盲输入框,占位符「留空保持原 API Key」(编辑态回传 `"******"`);secretKey 内存持有不渲染(见 §0.b-3)
- 测试连接(`POST testConnection`)+ **调试抽屉**(`POST debugConnection`:errorType 分类图标/结论、latencyMs、resolvedEndpoint、responsePreview、suggestion;prompt 输入可选)
- 删除:Popconfirm + `usages` 引用预检(有引用时禁删并列出 agents)
- **批量编辑 JSON**(次级入口,页头「批量编辑」):CM6 JSON(`@codemirror/lang-json`,入 `codemirror-sql-editor` 共享 chunk)+ 语法错误即时提示;GET 渲染前 secretKey→`"******"`(apiKey 已是后端 mask),保存前从内存恢复 secretKey;PUT 全量事务(错误逐条提示 validateConnection 消息)
- 遥测:page_view/连接测试/保存/调试/删除 action
- 编辑台/调试抽屉/JSON 模态懒加载独立 chunk + size 预算条目(首屏 270KB 不动)

**不做**:`getModelTypeList`(后端不存在);`getModelList`(存在但 apiKey 明文,红线不允许进新控制台);`getModelAppList`(LlmSettingModal 专用,随该弹窗不迁移);provider 动态枚举(静态);`LlmSettingModal` 全局参数弹窗不迁移(与表单动态参数区重复,mockup 无锚点,记 parity 注记);agent 授权编辑(admin/viewers 透传原值);Mockup 演示行为不实现。

## 2. 接口 × 交互(以契约为准)

| 交互 | 接口 | 契约证据 |
|---|---|---|
| 列表(JSON 源) | `GET /api/chat/model/json` | data: `ChatModel[]`(apiKey="******") |
| 单条新建/编辑 | `POST / PUT /api/chat/model` | body: ChatModel(config: ChatModelConfig) |
| 批量保存(JSON 模式) | `PUT /api/chat/model/json` | body: `ChatModelJsonSaveReq{models[], deleteIds[]}` |
| 动态参数 | `GET /api/chat/model/getModelParameters` | data: `Parameter[]` |
| 测试连接 | `POST /api/chat/model/testConnection` | body: ChatModel → boolean |
| 调试 | `POST /api/chat/model/debugConnection` | body: ChatModelDebugReq → ChatModelDebugResp |
| 引用预检 | `GET /api/chat/model/usages` | data: `Map<id, ChatModelUsageResp>` |
| 删除 | `DELETE /api/chat/model/{id}` | 列表刷新 |

**安全注记(红线,签字确认)**:① apiKey/secretKey 编辑台均不回显(后端 apiKey 已 mask,secretKey 前端内存持有替代);② 盲输入框留空 = 沿用原值(apiKey 回传 `"******"` 走后端沿用;secretKey 回传内存原值);③ console 不打印任何密钥;④ 前端不实现任何解密路径;⑤ JSON 文本模式渲染前 secretKey→`"******"`;⑥ §8 整改:后端为 secretKey 补 mask 沿用语义(不阻塞本切片)。

## 3. Mockup 锚点与排除(docs/ui/supersonic_redesign_mockup.html §2.9)

- ⓺⓵ 页头:概览计数(`llmSummary`)+ 搜索(`llmSearch`)+ 新建(`btnLlmNew`);「批量编辑」为补充入口(Maskup 无,旧版有 LlmJsonConfigModal)。
- ⓺⓶ 表格:模型名/协议/创建人/更新时间;行点击加载右编辑台。
- ⓺⓷ 编辑台:Model Name/Base URL/API Key/Temperature/超时(秒)/描述 + 内嵌测试连接(`btnLlmTest`/`llmTestHint`)+ 保存/重置;高级字段折叠区为本切片补充(18 字段需收纳)。
- **演示行为排除**:Mockup 的装饰动效不实现。

## 4. 契约 fixture(MSW,脱敏)

扩展 `src/mocks/`:`GET json` 返回 3 条模型(apiKey 全 `"******"`、secretKey 占位);`getModelParameters` 2 个 module 样例;`testConnection` 成功/失败两档;`debugConnection` 成功(AUTH_ERROR 失败样例带 suggestion);`usages` 返回 1 条有引用模型;`POST/PUT model` 与 `DELETE` 有状态副本刷新列表(P2-1 教训)。单测(msw/node)与 e2e(page.route)共用。

## 5. 状态清单(计划 §4.1 逐项)

- 列表加载:loading / 空(引导新建)/ 错误(重试)/ 成功
- 编辑台:空闲(未选行)/ 加载 / 编辑中(dirty 提示)/ 保存中 / 保存成功(列表刷新)/ 保存失败(后端 validateConnection 逐条消息)
- 测试连接:未测 / 测试中 / 通过(延迟展示)/ 失败
- 调试抽屉:输入态 / 调试中 / 成功(响应预览+token 用量)/ 失败(errorType 分类+建议)
- 删除:预检中 / 有引用(禁删,列 agents)/ 确认弹层 / 删除中 / 成功
- JSON 模态:加载 / 语法错误(行内标注)/ 校验错误(后端逐条)/ 保存中 / 成功

## 6. 验收用例(Given/When/Then,AI 草稿)

1. **(e2e)列表渲染**:GET json 返回 3 条 → 表格 3 行、概览计数、apiKey 列不出现明文;`document.documentElement.outerHTML` 不含 fixture 密钥值。
2. **(e2e)行点击编辑**:选中行 → 编辑台回填 modelName/baseUrl/temperature;apiKey 输入框为空且 placeholder「留空保持原 API Key」;DOM 无 "******" 与真实密钥。
3. **(单测)编辑保存**:改 temperature 提交 → PUT /model 请求体 config.apiKey === "******"(沿用),secretKey === 内存原值;只改 apiKey 提交 → 新值上送。
4. **(单测)新增校验**:必填缺失被拦;apiKey 留空的新增不发送 "******" 占位(后端会拒)。
5. **(e2e)测试连接 + 调试**:测试连接成功 message;调试抽屉 AUTH_ERROR fixture → 红色分类 + suggestion 文案可见。
6. **(单测)删除预检**:usages 返回 agentCount=2 → 删除按钮禁用并列出 agents;无引用 → Popconfirm 两步删除(P2-1 模式)。
7. **(e2e)JSON 批量编辑**:打开模态 → CM6 渲染 3 条(apiKey="******",secretKey 不出现明文);改一条 temperature + 删除一条(删入 deleteIds)→ PUT 请求体 models 3 条中 apiKey 保持 "******" 且 secretKey 已恢复原值;语法错误时保存禁用并标行。
8. **(单测)参数渲染**:getModelParameters 按 module 分组;dependencies 隐藏联动;candidateValues 渲染 Select。

## 7. 交付物与 DoD(计划 §7.1)

六门禁全绿(lint/typecheck/test/build 双 target/size/manifest 漂移);e2e 用例 1/2/5/7 通过;`/llm` 入 migrated-routes + Spring 分流验证(深链 `/webapp/llm`);真机部署 + 真实登录态验收(密钥 DOM 零出现);telemetry 落盘抽查;任务包 §9 实施注记回填;parity #16 处置列更新。

## 8. 后续

- §8 整改推进:后端 DatabaseResp.password / ChatModel secretKey 两项脱敏(P2 收尾清单)。
- ~~console 六门禁 GitLab job 移植~~ **已移植(2026-12-27,bd1f57802)**:`console-gates` job——防御式 node 自举(npmmirror tarball,不依赖 probe 结论)+ corepack pnpm@12.30.1 + .pnpm-store 缓存;e2e 不进门禁(本地 8/8 已过);首跑待用户推送后真 CI 验证(contract-drift 同款迭代方式)。
- P3 候选:agent 授权编辑、provider 动态枚举(后端补端点后)。

## 9. 实施注记(2026-12-27 完工回填)

**验证结果**:六门禁全绿(typecheck / lint / vitest 59 测含 llm 17 / build 双 target / size / manifest 漂移仅预期 `/llm` 新增);Playwright e2e 8/8(llm 用例 1/2/5/7 + database 回归 4 条,dev server 8794 由 webServer 自动起)。

**实施 delta 与发现**:

1. **typecheck 修复**:`BOOL_ADVANCED` 原为 `Set<string>`,联合键写回 `config[key]` 触发 TS7053/TS2322(联合键写回按各属性类型交集检查)→ 收紧为 4 布尔键 `as const` 元组;`ADVANCED_LABELS` 键类型改 `Record<(typeof ADVANCED_FIELDS)[number], MessageKey>`(i18n 导出 `MessageKey` type)。
2. **size 预算调整(有意识决策)**:entry 业务壳 6→7 KB——llm 约 60 条 i18n key 在共享词典 `zh-CN.ts`(进 entry chunk),gzip +530 B;i18n 按命名空间拆分属架构改动,不在本切片。4 个新 chunk 预算余量大(实测 gzip:列表 2.41/编辑台 3.12/调试抽屉 1.51/JSON 模态 1.61 KB)。
3. **e2e 三坑(均已修)**:
   - fixtures 的 `API_KEY_MASK` 值导入经 `api.ts → client.ts → auth.ts` 把 `import.meta.env` 拉进 Playwright Node 侧(vitest 走 vite 不炸)→ 常量下沉零依赖叶子 `src/features/llm/constants.ts`,`api.ts` 转 re-export;**规则:fixtures/e2e 的运行时导入只准走叶子模块,类型导入(`import type`)无碍**。
   - CM6 缺省按文档高度撑开,长 JSON 溢出 360px 容器盖住模态 footer → Playwright click 可操作性等待(命中测试被 `.cm-content` 拦截)静默卡死至全局超时;修复:`heightTheme`(`'&': height 100%` + `.cm-scroller: overflow auto`)内容内滚。**codemirror-sql-editor 同型隐患**(短文档未暴露)记遗留,不动代码。
   - label 全角括号:i18n「测试 Prompt（可选）」为全角,spec 初稿半角定位失败——与单测全角逗号同类,e2e 文案一律从 i18n 源复制。
4. **MSW 有状态副本顺序敏感**维持既知约束:列表页单测搜索用例须排在删除用例前(副本被删会影响后续断言)。
5. 单测用例 4 新增校验断言文案与 i18n 全角逗号/括号一致(`新增连接不能使用 "******" 占位符，请填写真实 API Key`)。

**真机验收记录(2026-12-27)**:dist→`dist-run/.../conf/webapp-next`(classpath 首位覆盖 jar 内资源,免重打包——比 P2-2 的 classes/webapp-next+重打 jar 换 lib 更快,resource 解析取 classpath 第一命中)→9080 起服 ~30s。IAB 登录态(admin JWT,legacy AES-ECB 'supersonic@2024' 登录链路):`/webapp/llm` 深链分流渲染新控制台(telemetry routing decision=new 佐证),真实种子 2 条(EN LLM/Local LLM,均 OPEN_AI);编辑台真实回填(BaseUrl 192.168.x/ModelName Qwen4-35B)+apiKey/SecretKey 盲输入(type=password、空值、占位文案)+动态参数来自真实 getModelParameters(接口协议 candidateValues 含 "--" 默认项、Temperature/超时 spinbutton、Thinking checkbox、reasoningEffort);JSON 模态 CM6 渲染真实数据、apiKey "******" 占位入 DOM(JSON 模式预期形态)、无原始密钥;全文档扫描:编辑态无 "******"/sk-/Bearer,JSON 态仅占位符;后端 /json 实测 apiKey 已 mask、种子 secretKey 字段存在但空串(不脱敏整改项维持);telemetry.jsonl 25 事件(/webapp/llm vitals ttfb 15.4ms/fcp 676ms + routing new),全文无敏感字段;种子零变更(未保存未删除)。
