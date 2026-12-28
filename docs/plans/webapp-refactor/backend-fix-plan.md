# 后端安全修复计划（backend-audit-report 响应）

- 日期：2026-12-28
- 依据：[backend-audit-report.md](backend-audit-report.md)（审计基线 `4bdc27155..69794edb7`，10 条编号问题 + 授权债 + 文档问题）
- 分支：`webapp-refactor` 直接提交（沿用 supersonic-git-workflow 约定，push 用户手动）
- 总原则：
  1. **服务层鉴权为准**——不依赖 Controller 传参自觉、不依赖前端门控；每条修复的权限校验落在 service（或经 UserHolder 后立即校验）。
  2. **每条修复必须带回归测试**（401/403/回显脱敏断言），先测后修或同 commit 提供。
  3. **visit 用户陷阱**：`UserHolder.findUser` 无 token 返回 visit 用户（`name="visit"`，非 null，[User.java:41-43](../../../common/src/main/java/com/tencent/supersonic/common/pojo/User.java#L41-L43)）。一切登录校验不得用 `user == null` 判断，统一走新 helper `requireRealUser(user)`（visit 视同未登录抛 401）。
  4. 分批提交、每批门禁绿后进下一批；不顺手重写「已核实不是问题」清单里的组件（见文末 guard）。

## 批次总览

| 批次 | 内容 | 对应审计条目 | 性质 | 前置 |
|---|---|---|---|---|
| B1 | 阻断级五条 | #1–#5 | 合并/验收前置条件 | 无 |
| B2 | 遥测加固 | #6 | 高优先级 | B1 |
| B3 | 授权债（Agent 写路径/Memory/语义层/令牌/Plugin） | 第三部分 | 正式对外前必清 | B1 |
| B4 | 分流/占位符/构建脚本/契约 | #7–#10 | 中优先级 | B1（#7 依赖 B1-3 落定） |
| B5 | 验收文档更正 + §8 后端整改清单补建 | 第五部分 | 随批回填 | 每批完工即更正 |

---

## B1 阻断级（先修）

### B1-1 ChatModel 写路径权限 + 响应脱敏（审计 #1）

- 现状：[ChatModelServiceImpl.java:89-103](../../../common/src/main/java/com/tencent/supersonic/common/service/impl/ChatModelServiceImpl.java#L89-L103) `updateChatModel` 无权限校验，沿用真钥后直接 `return chatModel`；[ChatModelController.java:29](../../../headless/server/src/main/java/com/tencent/supersonic/headless/server/rest/ChatModelController.java#L29) 双挂载，/openapi 无 token 即 PUT。
- 修法：
  1. `updateChatModel`：先 `getById` 旧 DO，不存在→404；`checkAdminPermission(user, existingDO)`（复用 ：148 已有 DO 重载）不过→`InvalidPermissionException`。沿用逻辑仅在权限通过后执行。
  2. 响应脱敏：`updateById` 成功后对返回对象 `maskSecrets`（复用 ：286），保证任何写路径响应 `apiKey/secretKey=="******"`。
  3. `createChatModel`：入口 `requireRealUser`（visit 拒 401）；新建人语义不变。
  4. `testConnection`（Controller :94-97）：补 `UserHolder` + `requireRealUser`；并复用 `ChatModelDebugController` 的同源守卫——入参 config 带占位符时拒绝（占位符只能沿库内值，测试连接不存在沿用场景）。
  5. `inheritSecretKeysFromExisting` 增加 baseUrl 同源校验（对齐 [ChatModelDebugController.java:93-105](../../../headless/server/src/main/java/com/tencent/supersonic/headless/server/rest/ChatModelDebugController.java#L93-L105) 的 `hasSameOrigin`）：跨域改 baseUrl + 占位符 → 4xx。
- 回归（新增 `ChatModelPermissionTest`，common 模块）：
  - 非 admin 更新他人模型 → 403；visit 用户（无 token）任意写 → 401/403；
  - 合法占位符更新：响应仍 `******`、库内旧钥不变（debug 基线对比法）；
  - 跨域 baseUrl + 占位符 → 4xx；
  - **响应回显断言：PUT 响应体 config.apiKey/secretKey 恒为 `******`（防回归核心）**。

### B1-2 Database 沿用权限 + 元数据入口收口（审计 #2）

- 现状：[DatabaseServiceImpl.java:57-95](../../../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DatabaseServiceImpl.java#L57-L95) 两处沿用无权限校验；`getCatalogs/getDbNames/getTables/getColumnsByName/listColumnsBySql`（DatabaseController:88-118）连 UserHolder 都没有。
- 修法：
  1. 带 id 的 `testConnect` 与 `createOrUpdateDatabase` 编辑分支：先 `getDatabaseDO(id)` → 转 Resp 后 `checkAdminPermission(user, database)`（复用 ：145），不过→403；`testConnect` 的 `user` 参数真正用起来。
  2. **沿用加一致性守卫**：password 为占位/空时，要求请求 `type/url/username` 与旧记录一致；不一致（如改了 URL）→ 4xx「修改连接信息需重新输入密码」。堵死「旧密码连任意地址」的外带通道。
  3. 五个元数据入口：Controller 层补 `UserHolder`，service 层统一 `getDatabase(id, user)`（自带 `checkPermission`）替代 `getDatabase(id)`。
- Console 前端联动（同 commit）：`database-editor-panel.tsx` 当 url/username 相对旧值变化且密码为占位时，保存前提示「修改连接地址需重新输入密码」并聚焦密码框（`features/database/`，e2e 补 1 例）。
- 挂账（不阻塞）：JDBC URL 白名单/SSRF 全面治理需运维定义可连主机策略，单独立项 `jdbc-ssrf-hardening`。
- 回归：非 owner/非 admin testConnect 他人 id → 403；改 URL+占位 → 4xx；owner 原连接测试成功；普通登录者 `getTables` 他人库 → 403；e2e 全绿。

### B1-3 /openapi 写面收口（审计 #3）

- 现状：7 个 Controller 双挂载（Agent/ChatConfig/ChatManage/ChatQuery/ChatModel/DataSet/Schema，grep 实证恰 7 个），include 默认 `/api`，/openapi 整体匿名，写接口全裸。
- 消费方盘点（已实证）：legacy supersonic-fe 源码 **0 处** `/openapi` 调用；唯一消费方是 chat-ui 移动 UA 分流（[chat-logic.ts:33-34](../../../webapp/packages/chat-ui/src/chat-logic.ts#L33-L34)，mobile→`/openapi`），且全部为**读**（getAgentList/getAll/pageQueryInfo/schema）。→ 收窄不破坏任何现存前端。
- 修法（配置级主方案）：
  1. standalone `s2-config.yaml`：`s2.authentication.include.path: /api,/openapi` —— /openapi 全部纳入认证，写方法自动 401。
  2. **精确读白名单**加入 `exclude.path`（逐条 URI，禁止按前缀放宽）：至少 `/openapi/chat/agent/getAgentList`、`/openapi/chat/agent/getAll`、`/openapi/chat/manage/pageQueryInfo`、`/openapi/semantic/schema/*` 读集（以 chat-ui mobile 实际调用清单为准，实现时 grep chat-ui 产出）。
  3. 实现前先核 `UserConstants.isExcludedUri` 匹配语义（前缀 or 精确）；若为前缀匹配，白名单必须写到叶子路径。
  4. 其余模块（launchers 等若复用默认配置）同步评估 include 覆盖。
- 可选加固（挂账）：拆只读白名单 Controller 显式标注匿名面——本次不做，exclude 精确即可。
- 回归（新增 `OpenApiAuthTest`，launchers/standalone 层 MockMvc）：
  - 无 token `DELETE/PUT /openapi/chat/agent`、`PUT /openapi/chat/model`、`DELETE /openapi/semantic/dataSet/{id}`、`PUT /openapi/chat/conf` → 401 且库不变；
  - 白名单读（getAgentList 等）无 token → 200；
  - 带 token 全部照常。

### B1-4 SystemConfig 提权链切断（审计 #4）

- 现状：[SystemConfigController.java](../../../common/src/main/java/com/tencent/supersonic/common/rest/SystemConfigController.java) GET/POST 无鉴权；[UserHolder.java:30-38](../../../auth/api/src/main/java/com/tencent/supersonic/auth/api/authentication/utils/UserHolder.java#L30-L38) 按 `SystemConfig.admins` 置 `isAdmin=1`（= `isSuperAdmin()`，[User.java:54-56](../../../common/src/main/java/com/tencent/supersonic/common/pojo/User.java#L54-L56)）→ 自助提权闭环。
- 修法：
  1. GET/POST 均要求 `isSuperAdmin`（`UserHolder` 后显式校验，403）。
  2. **generic save 忽略 `admins` 字段**（`SystemConfigServiceImpl.save` 剥离），admins 不随参数保存——提权链断。
  3. GET 对 `type=="password"` 的 Parameter 值脱敏为 `******`（对齐 P2 mask 约定）；save 遇 password 型参数值为 `******`/空 → 保留库内既有值（沿用语义，参照 B1-1 模式）。
  4. admins 变更剥离到独立 `POST /api/semantic/parameter/admins`（仅 isSuperAdmin 可调 + 审计日志）；**圈内互推风险挂账**（现有 admins 成员仍可互加，产品确认后加 seed-admin 限制）。
- 回归：普通用户 GET/POST → 403；把名字塞进 admins 的 POST 后下一请求仍非管理员；superAdmin 保存参数成功且 admins 不变；GET 中 password 型值不出现明文；password 占位保存后库内旧值不变。

### B1-5 getModelDatabase 第四出口补脱敏（审计 #5）

- 现状：[ModelController.java:119-122](../../../headless/server/src/main/java/com/tencent/supersonic/headless/server/rest/ModelController.java#L119-L122) 无鉴权无脱敏，[ModelServiceImpl.java:1612-1619](../../../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/ModelServiceImpl.java#L1612-L1619) 走 `getDatabase(Long)`（`convertWithPassword` 真密文）。
- 修法：Controller 补 `UserHolder`；service 改走 `getDatabase(databaseId, user)`（自带对象权限）；出口 `DatabaseConverter.maskPassword`（P2 三出口同款，第四出口收口）。
- 盘点步骤：grep `convertWithPassword` 全部调用方，确认无第五个 REST 出口（`getDatabaseByType` 等）暴露到 controller。
- 回归：任意登录者 GET → `password=="******"`；无对象权限用户 → 403；内部 executeSql/JDBC 真密文不受影响（现有测试兜底）。

### B1 验收（真机，standalone）

凭据姿势复用 standalone-login-acceptance（POST /api/auth/user/login，AES-ECB 密文 admin/123456，token 写 localStorage / Authorization）：

| # | 请求 | 期望 |
|---|---|---|
| 1 | 无 token `PUT /openapi/chat/model`（占位沿用体） | 401，库不变 |
| 2 | 无 token `DELETE /openapi/chat/agent/1` | 401，库不变 |
| 3 | 普通账号 `PUT /api/chat/model` id=他人 | 403 |
| 4 | 普通账号 `POST /api/semantic/database/testConnect` id=他人 | 403 |
| 5 | 普通账号改 URL+占位 testConnect（own id） | 4xx |
| 6 | 普通账号 `GET/POST /api/semantic/parameter` | 403 |
| 7 | 任意账号 `GET /api/semantic/model/getModelDatabase/{id}` | `data.password=="******"` |
| 8 | 无 token `GET /openapi/chat/agent/getAgentList` | 200（白名单读保持） |
| 9 | mobile UA 真机 /chat/mobile 欢迎卡 | 正常渲染（读接口未断） |
| 10 | B1-1 PUT 合法更新响应体 | `config.apiKey=="******"` |

门禁：`mvn -pl common,headless/server,chat/server,launchers/common,launchers/standalone -am test`（新增测试类全绿）+ 既有 56 项不回归；B1-2 前端改动过 console 六门禁。

### B1 实施注记（2026-12-28 回填）

已入库：B1-1 `d5d6919aa`、B1-4 `1478c7d42`、B1-2/B1-5 `317590b73`、B1-3 `e1fdb861f`；B1-2 前端联动+e2e flake 修复同日另行提交（Mimosa L3 起 commit 前扫描，既有测试已知答案向量误报 high，用户手动提交）。

实施差异（相对上文设计）：

1. **错误契约**：RestExceptionHandler 全局映射为 HTTP 200 + JSON envelope code——验收表的 401/403/4xx 实际表现为 `code`（ACCESS_ERROR/INVALID_PERMISSION/INVALID_REQUEST），真机断言按 code+库状态而非 HTTP status。
2. **B1-4 Controller 迁址**：`SystemConfigController` 自 common/rest 迁 headless/server/rest（common 不能依赖 auth-api，UserHolder 校验只能放在有 auth 依赖的模块），URL 不变。
3. **B1-3 白名单实盘**：chat-ui mobile 实际消费 = service.ts 全部 `${prefix}` 端点 17 条（含 save/delete/updateChatName/updateQAFeedback 会话写=legacy-parity 匿名通道，IDOR 挂账）；白名单逐条精确 + `/openapi/chat/query/` 整子树（12 端点全查询语义，debugTrace 带 `{queryId}` 无法逐条）；manage 子树 `updateChatIsTop/getChatQuery/{id}/DELETE /{queryId}` 与 schema 面不消费故不放行。AuthenticationInterceptor include/exclude split 条目补 trim（yaml 折行不产生带前导空格失效条目）。
4. **B1-2 元数据签名**：getCatalogs/getDbNames/getTables 改带 user 签名（仅 DatabaseController 调用）；getColumns 保留单参重载（内部信任链：ModelServiceImpl 注释补全/getDbColumns）+ 新增 user 变体；testConnect 同步 normalizeEngineType（OTHER+databaseType）使守卫 type 比较成立；SecretsTest fixture 补 createdBy/username 适配守卫。
5. **回归落位**：ChatModelServiceImplPermissionTest 9 例 + SystemConfigServiceImplPermissionTest 4 例（common 189 全绿）；DatabaseServiceImplPermissionTest 10 例（headless/server 114 全绿）；OpenApiAuthConfigTest 6 例（standalone，plain JUnit+ContextUtils 静态注入）；console 六门禁 e2e 150/150（新增数源编辑台一致性守卫 1 例 + p5-shell-account 搜索断言时序 flake 修复：fill 的 focus 先于 input，refetchOnWindowFocus 无参重取落在 name 请求后冲掉尾部，at(-1) 改 toContain）。
6. **验收清单（上行表）真机已执行（2026-12-28）**：重打包 standalone（in-memory H2）起服后 10 项全过——#1/#2 匿名 /openapi 写 → code 403 ACCESS_ERROR；#3/#4/#6 普通用户越权 → code 401 INVALID_PERMISSION（「没有权限修改该大模型/数据库连接」「需要超级管理员权限」）；#5 一致性守卫 → code 400「修改连接信息(连接地址/用户名)需重新输入密码」；#7 getModelDatabase 密码 ******；#8 白名单读保持 code 200；#10 占位沿用合法更新 code 200。清单 #9（mobile UA 欢迎卡渲染）为浏览器渲染项，API 层等价已由 #8（getAgentList 白名单放行 + 返回数据）覆盖。
7. **验收附带发现并已修复（同日）**：`updateChatModel` PUT 不带 config 时库内 LLM 配置被整段抹掉——`convert` 经 `JsonUtil.toString(null)` 得空串（`asString(null)→""`），空串绕过 MyBatis-Plus NOT_NULL 更新策略覆盖 config 列（存量缺陷，非 B1 引入，真机探针模型实证：建带 apiKey 模型 → 无 config PUT → 列表回查 config=null）。修复=`updateChatModel` 对 config==null 沿用库内既有配置（ChatModelServiceImpl），回归用例 `updateWithoutConfigPreservesStoredConfig`；重打包后真机复验：无 config PUT 后列表回查 `apiKey=******` 且 baseUrl/provider 原样。

---

## B2 遥测加固（审计 #6）

对 [TelemetryController.java](../../../launchers/common/src/main/java/com/tencent/supersonic/telemetry/TelemetryController.java)：

1. **按事件原子配额**：`WindowCount.value` 改 `AtomicInteger`；每请求先按剩余量收取（不足收部分并返回实际 accepted；0 剩余整批拒）。文档语义「120 条/分钟/IP」真实成立。
2. **XFF 默认不信任**：新配置 `s2.telemetry.trust-xff:false`（standalone 默认无代理，用 `remoteAddr`）；置 true 才取 XFF 首跳。永不 `rateLimiter.clear()` 全表清空——溢出时仅清扫过期窗口条目，仍超限则拒绝新 IP 计数（返回限流丢弃）。
3. **请求体上限**：`/api/telemetry/events` 增加轻量 Filter，`Content-Length > 128KB` → 413（先于 Jackson 反序列化）。
4. **type 白名单** `{error,vitals,action}`（与客户端实际发送集合一致，实现时 grep chat-ui 上报类型核对）：白名单外整条丢、记 `dropped:type`、不计 accepted。
5. **logback**：telemetryAppender 改 `SizeAndTimeBasedRollingPolicy`，`maxFileSize=100MB`、`totalSizeCap=2GB`（保留 maxHistory 30）。
6. **routing 行统一信封** ~~：`ConsoleRouteService.emitRoutingDecision` 改产 `{serverTs,ipHash,event:{type:"routing",...}}`~~（**已随 P7 核销**：emitRoutingDecision/ConsoleRouteService/RoutingTelemetryTest 均已删除，全仓 grep 0 残留，2026-12-28 实证；runbook routing jq 亦随 P7 退役注记）。

回归：7 请求×20 条只收 120；并发不超限；固定 remoteAddr 换 XFF 仍 120；413 路径；~~匿名 `type:"routing"` 不入库~~（核销）；~~routing 行与客户端事件同信封~~（核销）。

### B2 实施注记（2026-12-28 回填）

范围=条目 1–5；条目 6 与回归两项按上注核销。实施差异：

1. **配额语义收紧（有意）**：type 白名单外事件**先占配额再丢弃**——否则丢弃行本身可被无限刷穿（dropped 日志洪水搬家）；「120 条/分钟/IP」实为「120 次上报/分钟/IP」，白名单外不计 accepted 不入库。dropped:type 按请求聚合一行（`count=N`）；dropped:rate-limit 每请求至多一行。
2. **可测性注入**：`s2.telemetry.max-tracked-ips`（默认 10000）与包可见 `clockMillis` 时钟可注入——单测驱动溢出清扫与窗口翻转路径、消除分钟边界 flake；`s2.telemetry.trust-xff:false` 显式落 s2-config.yaml。
3. **413 层语义**：`TelemetryPayloadLimitFilter`+`TelemetryFilterConfig`（FilterRegistrationBean 限 `/api/telemetry/events`，HIGHEST_PRECEDENCE）；Filter 层不经 RestExceptionHandler，直写 HTTP 413 + envelope 风格 JSON（code/msg/data）——真机断言按 HTTP status（与权限类错误按 envelope code 断言不同源）；`SC_PAYLOAD_TOO_LARGE` 需 Servlet 6.0、本仓版本无此常量，用字面量 413。MockHttpServletRequest 无 Content-Length setter（spring-test 6.1），测试用 `setContent(byte[])` 推导。
4. **门禁**：五模块 -am 全绿（common 190 / headless-server 114 / chat-server 305 / launchers-common 17 / standalone 74，剔除项见 5）。**附带修复（门禁拦下）**：`ErrorMsgRewriteProcessorTest` 断言过期——12-02 测试断言英文句 "NEVER invent dataset"，12-08 `6fab6dcbc` 将 default 改写模板中文化（反幻觉红线保留为规则 2「严禁编造…」、en-us 档案保留英文原文），chat-server 全量自那以后未跑、红而未察；修复=断言对齐现行语义（注册 prompt==PromptRegistry 生效模板 + default 含「严禁编造」+ en-us 含英文原句），单类 3/3 绿。
5. **既有失败登记（挂账，非本批引入）**：standalone 层 4 个集成测试在 HEAD 上既有红——`TranslatorTest`（UNION ALL bad grammar）、`DetailTest`（DETAIL_DIMENSION→METRIC_GROUPBY）、`CandidateWorkflowIntegrationTest`、`MultiFactQueryIntegrationTest`（12-07 建测，疑被 12-25 `3685d3a78` 多需求拆解演进打破，无人跑过）。**stash 对照实证与本批零关联**（干净 HEAD 同 17 tests 3F+1E）。本批门禁口径=剔除这 4 类全绿；修复属语义/解析域，单独立项定责。
6. **真机验收（2026-12-28，standalone H2 重打包起服）**：六点全过——① type 混批 data=2、全垃圾 data=0；② 140KB→HTTP 413+envelope 体、128KB 边界放行；③ 120/分钟/IP 真实成立且**真实复现部分收取**（前序探针耗 5 条后 req6 收 15 凑满 120、第 7 请求 0）；④ 6 个不同 XFF 同桶（默认不信任）；⑤ ::1 独立桶；⑥ jsonl 信封行 137 条=恰为 accepted 总数、dropped 聚合行全对上；前端管道实证 action 8/error 136/vitals 64 全部正确入库。it-real.mjs 25/25 PASS。本批无前端源码改动，console 六门禁不触发。---

## B3 授权债（正式对外前必清）

### B3-1 Agent 旧写路径（审计债 1）
- `updateAgent`/`deleteAgent` 服务层补 agent 级 `requireAdmin`（复用版本五接口的 permissionService）；`deleteAgent` Controller 补 `UserHolder`、service 增 user 参数。`createAgent` 保持 `requireRealUser`（新建人即 admin，语义不变）。
- 回归：普通用户 update/delete 他人 agent → 403；admin 正常；版本自动同步仍仅 admin 可触发。

#### B3-1 实施注记（2026-12-28 回填）
- 落点：`AgentServiceImpl.updateAgent/deleteAgent` 开头调 `agentVersionPermissionService.requireAdmin`（404/403 语义与版本五接口一致）；`AgentService.deleteAgent` 签名改 `(Integer, User)`，唯一外部调用方 `S2MultiDataSetQueryDemo` 传 defaultUser（superAdmin）不受影响；`AgentController.deleteAgent` 补 `UserHolder.findUser`。
- **附带修复（系统性错误契约缺陷）**：`RestExceptionHandler` 原无 `ResponseStatusException` handler，全 chat-server 30+ 处按状态码抛的业务拒绝（版本五接口/PromptController/DebugTraceService 的 400/403/404/409）全部落入 `Exception.class` 兜底被误报为 `code:500 SYSTEM_ERROR`；新增映射后按 `statusCode.value()` 进统一 envelope（HTTP 仍 200）。真机实证：版本五接口越权由修复前 500 变 `code:403`，delete 不存在 id 返回 `code:404 Agent not found`。
- 回归：`AgentServiceImplTest` +4 案（普通用户 update/delete 他人 agent→FORBIDDEN 且三表数据不动、创建人放行、superAdmin 删除级联 version/appConfig/agent 全走），真实 `AgentVersionPermissionServiceImpl`+mock mapper/userService 装配验证。chat-server 305→309。
- 门禁：五模块剔除 4 既有红全绿（common 190/headless-server 114/chat-server 309/launchers-common 17/standalone 74）。
- 真机探针 9/9（重打包起服，H2 mem 全新库+demo 播种完成后）：普通用户 update/delete 他人 agent→403 "Agent admin permission required" 且数据原样；创建人 update 自己 agent→200；superAdmin update/delete（级联三表）→200；delete 不存在 id→404；版本五接口越权→403（原 500）；匿名 delete→403 拦截器级。探针用户经 `POST /api/auth/user/register` 创建（B1-4 强制 isAdmin=0 生效）。
- it-real 25/25 PASS（整体回归，含 C22 写面审计零越权响应）。
- 验收插曲（运维知识修正，非本批代码问题）：登录密码契约实证——console 前端 `crypto.ts` 用 key `supersonic@2024` AES-ECB 加密明文（'123456'→`e6+jQ26AESREiBBuKM1u1A==` 固定可复用），后端 `getUserWithPassword` 把提交值当明文做 PBKDF2 加盐比对；H2 种子哈希即由该密文生成。密码自救路径=h2-console UPDATE s2_user（哈希可用同算法重算）。

### B3-2 Memory（审计债 2）
- `updateMemory/pageMemories/batchDelete` 按 agent 可见性过滤（复用 AgentService 视图/管理权限）；`batchDelete` 强制 ids 非空或 agentId 非空，否则 400（消除无 WHERE 全删）。
- 回归：他人 agent 记忆不可读/改/删；空条件 batchDelete → 400。

#### B3-2 实施注记（2026-12-28 回填）
- **权限校验放 Controller 层而非服务层**：`MemoryReviewTask`（defaultUser）与 `ExecutionFeedbackCorrector:968`/`DataInterpretProcessor:458`（对话反馈闭环，以查询发起的普通用户身份）在服务层内部调 `updateMemory`——服务层收紧会打死反馈闭环。`MemoryController` 三个写端点先 `memoryService.getMemoryById(id)` 取 agentId 再 `agentVersionPermissionService.requireAdmin`（查不到不拦，保持原 not-found no-op 语义）；batchDelete 按 agentId 直查、按 ids 逐条查后校验。
- `pageMemories` 加 user 参数按 agent 可见性过滤：superAdmin 全量；其余按 `agentService.getAgents(user, null)`（VIEWER 语义）取可见 agentId 集注入 `ChatMemoryFilter.agentIds`（新增字段，getMemories 里 IN 过滤而非事后裁剪，保分页正确）；可见集为空直接回空页（防 `IN ()` SQL 错）。`MemoryServiceImpl` 注入 `AgentService`（@Lazy 断与 AgentServiceImpl 的互注环）。
- `batchDelete` 服务层兜底：ids 与 agentId 双空抛 `InvalidArgumentException`（envelope code 400），双层防御。
- 回归：`MemoryServiceImplTest` +4 案（空条件 400 且不触库、非 admin 注入可见集断言 SQL 含 `agent_id IN`、可见集空回空页不查库、superAdmin 不含过滤），4→8 全绿。注：mock 环境下 PageHelper 分页靠 MyBatis 拦截器填充，total 断言不适用单测（生产路径经真实 mapper 正常）。
- 门禁：五模块剔除 4 既有红全绿（chat-server 309→313）。
- 真机探针 8/8：probe pageMemories 只见自己 agent 的记忆（他人 agent 记忆缺席）；update/batchDelete(agentId)/batchDelete(ids) 越权全 403；空条件 400；superAdmin update 200；creator 改自己 agent 记忆 200。it-real 25/25。

### B3-3 语义层对象授权（审计债 3，最大件，拆 3 个子提交）
- 范围：Domain/DataSet/Term/Model/Metric/Dimension/AuthGroup 的 create/update/delete。
- 最小授权矩阵（先行，产品确认后调）：`superAdmin ∨ createdBy ∨ 所属 domain/model admins`；抽公共 `SemanticObjectPermissionChecker` 服务层统一套用，逐控制器推进（每个子提交 2-3 个控制器 + 403 回归）。
- 风险标注：legacy 语义建模页同用这些接口；若存在多管理员协作场景与「admin 字段为空」的存量数据，按「admin 空=仅 createdBy+superAdmin」处理并在能力矩阵登记差异。

#### B3-3 实施注记（2026-12-28 回填，S1/S2/S3 三子提交）

**公共件**：
- `SemanticObjectPermissionChecker` 接口落 auth-api（`auth.api.authorization.service`），实现落 auth/authorization（`SemanticObjectPermissionCheckerImpl`）：superAdmin ∨ createdBy ∨ admins∋user ∨ adminOrgs∩getUserAllOrgId(user)，拒绝抛 ResponseStatusException(FORBIDDEN)，由 B3-1 的 RestExceptionHandler 映射为 envelope code:403。语义与 `DomainServiceImpl.checkAdminPermission`/`ModelServiceImpl.checkAdminPermission`（产品既有 admin 语义）对齐。
- S3 需要 auth 模块解析 model 管理面：新增 auth-api `ModelAdminInfoResolver`（接口）+ headless/server `ModelAdminInfoResolverImpl`（用 ModelService.getModel，null 安全）桥接，auth 模块不反向依赖 headless。
- auth/authorization pom 补 junit-jupiter+mockito-inline（test scope，此前无测试目录）。

**接线原则（B3-2 同款）**：校验放 Controller 层（服务层语义留给内部调用方与 demo 播种）；辅助方法为包私有并接收 User（绕开 UserHolder.findUser 的 ContextUtils 静态依赖，可纯单测）。create 语义：根对象（Domain）保持登录即可（创建人即属主，与 B3-1 createAgent 口径一致）；子对象 create 按所属父对象管理面（DataSet/Term→domain 管理面，Model→domain 管理面，Metric/Dimension→model 管理面，AuthGroup→model 管理面）。

**S1（Domain/DataSet/Term）**：
- DomainController.updateDomain/deleteDomain 补 UserHolder+对象校验（deleteDomain 原先连 UserHolder 都没有）；DataSetController save（父域管理面）/update/delete（数据集自有 admins/adminOrg/createdBy）；TermController saveOrUpdate/delete/{id}+deleteBatch（delete/deleteBatch 补 UserHolder；术语挂 domain 管理面+术语创建人自有权限；新增 TermService.getTerm）。
- domain 不存在时跳过校验保持原 not-found 行为；DataSet update/delete 对不存在 id 走 getDataSet 的既有 NPE→500（与原行为一致，仅 delete 从静默 no-op 变 500）。
- **产品既有缺陷（顺手发现，挂账产品确认）**：updateDomain 走 BeanMapper，DomainReq.admins(List)→DomainDO.admin(String) 类型不匹配被丢弃——domain 的 admins/viewers 创建后无法经 updateDomain 修改（DomainConvert.create 有手工 join、update 路径没有）。同样 ModelConverter 的 create+update 均无 join——**model 的 admins 从 API 根本不落库**（DatabaseConverter 有 join）。实际效果：三者管理面普遍退化为 superAdmin ∨ createdBy，属于差异登记「admin 空=仅 createdBy+superAdmin」的普遍情形。

**S2（Model/Metric/Dimension）**：
- ModelController createModel/createModelBatch（父域管理面）/updateModel/deleteModel/batchUpdateStatus（逐模型）；MetricController createMetric（model 管理面）/updateMetric/deleteMetric/5 个 batch*（逐指标，挂所属 model 管理面+指标创建人）/saveMetricQueryDefaultConfig（同面）；DimensionController createDimension/updateDimension/updateDimValueAlias/deleteDimension/2 个 batch*（同面，新增 DimValueAliasReq.id→dimension 解析）。
- smartFillFields/mock* 端点不落库排除；getModelDatabase 读接口归 B1-5 管辖未动。
- Metric/Dimension 无自有 admin 字段：管理面=model.admins∪model.createdBy（产品语义创建人等价管理员），对象自有 createdBy 并行保留。

**S3（AuthGroup）**：
- AuthController createGroup/removeGroup/updateGroup 补 UserHolder+model 管理面校验（原先三者连 UserHolder 都没有）；group 无自有 createdBy → 仅 model 管理面（model.admins∪model.createdBy，orgs 求交）；model 悬空/modelId 缺失 → 空管理面=仅 superAdmin。
- queryGroup/queryAuthorizedRes 读接口未动。

**回归与门禁**：
- 新增 39 案：SemanticObjectPermissionCheckerImplTest 9（矩阵九态，含 visit 用户不误放行/admin 空跳过 org 查询）、DomainControllerTest 4、DataSetControllerTest 5、TermControllerTest 5、ModelControllerTest 5、MetricControllerTest 5、DimensionControllerTest 2、AuthControllerTest 4。
- 门禁：五模块剔除 4 既有红全绿（两轮：S1 后一轮 + S2/S3 后一轮）。
- 真机探针：S1 17 断言 + S2/S3 22 断言（403 路径用 admin 自建 fixture 且校验先于服务层校验故请求体随意；200 路径用 probe 自建空 detail 模型避免 updateModel 最小体覆盖 demo 模型 detail——updateModel 合并路径会用 req.modelDetail 覆写库内值，属既有行为）；it-real 25/25。
- 验收插曲（运维知识，非本批代码问题）：后端包替换 dist-run 的 conf+lib 会连带丢掉 console 静态资源——webapp-next 不在后端包内，是单独部署到 conf/ 下的；it-real 首跑 C01 登录 30s 假红（`/webapp/login` 404）。按 P7 配方把 `webapp/apps/console/dist` 拷到 `conf/webapp-next` 后恢复（免重启），25/25。

**差异登记（产品确认后调）**：
1. admin 字段空=仅 createdBy+superAdmin 可写（本批普遍成立，见上述 update 路径不落库缺陷）。
2. batchUpdateStatus/batchPublish 等批量状态写纳入 checker（同越权面）。
3. 子对象 create 需父对象管理面（DataSet/Term/Model→domain，Metric/Dimension/AuthGroup→model）；根对象 Domain create 保持登录即可。
4. AuthGroup 无自有 createdBy：model 悬空时仅 superAdmin。
5. 挂账：domain/model 的 admins 无法经 API 修改（见上），产品确认修复方式前矩阵以 createdBy 为主。

### B3-4 访问令牌（审计债 4）
- `getUserToken/deleteUserToken`（[UserController.java:124-132](../../../auth/authentication/src/main/java/com/tencent/supersonic/auth/authentication/rest/UserController.java#L124-L132)）补属主/superAdmin 校验；`getUserTokens` 与 `getUserToken` 响应 token 值脱敏（掩码，仅保留前 8 位），**原始值仅 generateToken 创建响应返回一次**（[DefaultUserAdaptor.java:312](../../../auth/authentication/src/main/java/com/tencent/supersonic/auth/authentication/adaptor/DefaultUserAdaptor.java#L312) 处收敛）。
- 回归：读/删他人 tokenId → 403；列表无完整 token；新建响应含原始值一次。

### B3-5 Plugin（审计债 5，顺手修）
- `deletePlugin` 补创建人/superAdmin 校验 + UserHolder；`authCheck`（[PluginServiceImpl.java:173-176](../../../chat/server/src/main/java/com/tencent/supersonic/chat/server/service/impl/PluginServiceImpl.java#L173-L176)）按用户可见 dataset 过滤（对齐 agent 工具集过滤语义）；删除时清理 agent.toolConfig 悬空引用（版本快照级联挂账）。

### B3 挂账（登记版本与负责人，不阻塞）
- 版本并发编辑 expectedVersion/409（需产品确认编辑锁交互）。
- 删除级联（chat_memory/chat/chat_query 孤儿、deleteDomain→dataset/term、deleteModel→ModelRela/AuthGroup/viewInfo）：产品确认保留策略后做归档或级联。

---

## B4 中优先级

### B4-1 分流决策统一（审计 #7）
- 抽无副作用纯函数 `decideRoute(mode, cookieOverride, rolloutPercent, manifestMatch, bucketCookie)` 返回完整 Decision，Filter/404 兜底/打点三方共用；404 兜底不再绕过 cookie/percent/桶。
- 新配置 `s2.webapp.console.overrides-enabled:false`（默认 false = 交付环境忽略 cookie 与 percent，对齐 [webapp-refactor-plan.md §5.1](../webapp-refactor-plan.md)「交付环境默认 auto 且忽略」）；自有环境显式置 true。
- `s2.webapp.console` 非法值启动时 fail-fast（不再静默当 auto）。
- `ErrorPageConfigTest` 移除 `isManifestRoute` mock，改真实服务补 cookie/percent/桶交互测试。

### B4-2 占位符语义统一（审计 #8）
- 抽 `SecretPolicy` helper 固定四规则：null→keep；空串→显式拒绝或清空（按域定死，不许两栈漂移）；trim 后 `******`→仅既有记录沿用；新建一律拒占位符。
- 收口点：ChatModel 单条+JSON 批量、Database testConnect/createOrUpdate、ChatModelDebugController——五处共用一个实现；补单测（PUT 空串、JSON 新建 secretKey 占位符、DB 新建 password 占位符、带空格占位符）。

### B4-3 构建脚本硬化（审计 #9）
- sh：逐命令检查（或 `set -e`）；`cp -r` 失败即 exit；打包后断言 `webapp-next/index.html` 与 `route-manifest.json` 存在，缺失即 fail。
- bat：每个 `call :build*` 后 `if errorlevel 1 exit /b 1`；buildConsole 前先清旧 console-dist（防失败残留混入 release）；xcopy 后校验目标存在。
- 同步更正 `ops-runbook.md §4`：`mvn clean package` 会抹掉先复制的 target/classes 产物——发布顺序说明改为与 build.sh 流程一致（或明确两条互斥路径）。

### B4-4 OpenAPI 契约收窄（审计 #10）
- grep 全部返回 `Object` 的 2xx 操作（预估 26 处），逐个收窄为具体 DTO/List（优先 chat/query、schema 域），重新生成 openapi.d.ts。
- console-gates 新增 CI 检查：解析 openapi.json，2xx `data` 为无属性 object/map 即红。
- springdoc 声明 Authorization securityScheme 与 401/403 错误信封（挂账可后置）。

---

## B5 验收文档更正（随批回填）

1. capability-matrix.md 补 **§8 后端整改清单**：本计划批次映射为表（条目/阻断级/负责人/截止版本/验收测试），此后各 slice 挂账指向 §8 才可追踪。
2. capability-matrix.md:55「数据库连接整改完成」勘误：改「读路径三出口已脱敏；getModelDatabase 第四出口与对象权限见 §8 B1-2/B1-5」。
3. p2-fix-secrets-masking.md §9、p6-recon-slicing.md:235 注记更正：`/openapi` 结论改写（写面已收口、读白名单精确），「读路径 mask 收口」补写响应回显边界。
4. ops-runbook.md：jq 查询按 B2-6 统一信封后复核；容量结论按 totalSizeCap 更新；补 bucket cookie 无 Secure/SameSite 的低优先级加固注记。
5. 本计划与审计报告一并 `git add` 入库。

---

## Guard：已核实不是问题，禁止顺手重写

- `ResponseAdvice`/`OpenApiEnvelopeCustomizer`：DTO/String/void 的 2xx 信封匹配正确，无双包。
- `ConsoleRouteService` 分段前缀匹配、contextPath 剥离、manifest 缺失保守回旧、`/webapp-next/**` 404 不回落。
- `DatabaseController` 三出口 mask、`ChatModelDebugController` 两步取数+同源守卫、`DatabaseServiceImpl` delete/executeSql 的既有校验。
- `/api/telemetry` exclude 已在 s2-config.yaml 正确维护（application.yaml 同名键会被覆盖，勿移）。

## 非目标

- live 渗透测试/红队（审计为静态确认，exploit 复现不属本计划）。
- JDBC SSRF 全面白名单治理（挂账专项）、版本并发编辑锁、删除级联策略（需产品决策）。
- P7 旧工程下线、mockup 视觉对齐（另专项）。

## 实施注记（完工后回填）

（待回填：每批 commit hash、真机验收结果、与审计报告条目的核销对照）
