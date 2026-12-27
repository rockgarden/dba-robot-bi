# 切片任务包:P2 收尾整改——后端密钥脱敏(secretKey / DatabaseResp.password)+ 单条写路径沿用语义修复

- 状态:**完工**(2026-12-27;§4 四处签字点全过;§9 实施注记 + 真机验收记录已回填)
- 计划归属:P2 收尾(非新功能;契约行为变更,需签字后开工) | 模板:`docs/plans/templates/slice.md`

## 0. 摸底事实链(2026-12-27 源码定案,均给出处)

1. **读路径脱敏现状**:仅 `getChatModelJsonConfig` 有 `maskApiKey`(ChatModelServiceImpl:161,且只 mask apiKey)——即 `/json` 唯一安全列表源;`getChatModels`(:48,旧 LlmSettingModal 消费)**apiKey 与 secretKey 均明文回传**。
2. **secretKey 全链无 mask/加密**(P2-3 §0.b-3 已立):明文进 config JSON 存库、明文随 GET 回传。
3. **P2-3 新发现缺陷(本切片必修)**:apiKey 的「写沿用」语义**只存在于 JSON 批量路径** `saveChatModelJsonConfig`(validateConnection,:220-225,null/"******"→沿用既有值;新增带 "******"→拒)。**单条路径 `createChatModel`(:73)/`updateChatModel`(:87)无任何处理,config 透传 `updateById`**——console 编辑台 PUT /model 留空 apiKey 回传 "******" 会**把字面占位符写库**(真机验收只读未保存故未暴露;单测只断言前端发送体,未覆盖后端语义)。
4. **debugConnection**:ModelConfigHelper.debugConnection 对 config 走 `keyDecrypt()`(AES 解密取真钥);"******" 占位在有 id 时的沿用逻辑以开工首日代码为准补 mask/沿用(与 apiKey 对齐,secretKey 同)。
5. **DatabaseResp.password 链**:`getDatabaseList/getDatabase/getDatabaseByType` 全走 `DatabaseConverter.convertWithPassword`(:56)→ 明文**密文**(AES-256-ECB,DatabaseResp.passwordDecrypt():75)随 REST 回传;console 不渲染但网络层可见。
6. **内部消费分层约束(设计核心)**:`SqlUtils.init`(headless/core:64)用 `database.getPassword()` 建 JDBC 连接(executeSql/testConnect 链)——**脱敏只准发生在对外 REST 返回点,内部消费链必须保持真实密文**,否则执行 SQL 全断。
7. 写路径:`createOrUpdateDatabase`(DatabaseServiceImpl:60)对 password 无沿用语义(现靠 P2-2 前端回传旧密文);DatabaseConverter.convert/convertDO 透传。

## 1. 范围

**做**:
- ChatModel:读路径全面脱敏(getChatModelJsonConfig 的 mask 扩展为 apiKey+secretKey;getChatModels 补同款);单条写路径补沿用语义(updateChatModel:apiKey/secretKey 为 null/blank/"******" 且有 id → 沿用既有 config 值;createChatModel:新增带 "******" 拒——对齐 JSON 路径);debugConnection 同语义。
- DatabaseResp.password:对外 REST 返回点 mask 为 "******";`createOrUpdateDatabase` 写沿用(编辑时 password 为 null/blank/"******" → 沿用库内既有密文;新建必须真值密文);内部消费链(convertWithPassword 的既有调用点中供 SqlUtils 使用者)保持真实。
- console 前端:database-editor-panel 密码语义切换(留空回传旧密文 → 留空回传 "******",占位文案/校验同步);llm 侧无需行为变更(restoreSecretKeys 对 masked 值天然幂等),fixture 与断言补注记。
- 测试:后端单测(沿用/拒占位/脱敏三链);console 单测更新;真机验收(P2-1/P2-2/P2-3 三页回归 + **保存路径真机验证**——P2-3 验收补课)。

**不做**:
- 不改加密算法/不做密钥轮换/不做 vault(仍 AES-256-ECB 存库,仅传输面收口)。
- 不动旧前端代码(LlmSettingModal 在 mask 后展示占位符即可,新增/编辑行为由后端新语义兜住)。
- chat 消费端(agent 对话时取真钥)走内部 service 层不受影响,不改。

## 2. 设计要点

1. **mask 收口为单一方法**:ChatModelConfig 增加 `maskSecrets()`(apiKey+secretKey → "******",blank 跳过);DatabaseConverter 增加 `convertMasked`(或 convertWithPassword 加 boolean 参数,看改动面最小原则,开工定)。
2. **写沿用合并实现**:updateChatModel 先读既有 DO 取旧 config,逐字段合并(apiKey/secretKey 占位或缺失→旧值,其余→新值);与 saveChatModelJsonConfig 的 validateConnection 语义一致(抽公共私有方法避免双实现漂移)。
3. **DatabaseResp 内外分层**:`getDatabaseByType` 等被内部消费的方法不 mask;对外 REST controller 返回点 mask——开工首日逐一列消费矩阵后再定改动点。
4. 前端 database 编辑台:`passwordDecrypt` 相关断言改为 mask 断言;「留空保持原密码」占位文案不变,发送体从旧密文改为 "******"。

## 3. 兼容性影响(签字须知)

- 旧 LlmSettingModal:getChatModels 脱敏后已存连接显示 "******" 占位;编辑提交回传 "******" → 新语义沿用 ✓;**新增连接填真值行为不变**。
- 第三方/脚本消费 /api/semantic/database 列表拿密文的(若有)会拿到 "******"——属安全整改预期行为变化。
- console P2-2 编辑台在**后端先行上线、前端未更时**的中间态:前端回传旧密文 → 后端视为新值原样写回 ✓ 无损;前端先行上线而后端未更则提交 "******" 会被写库 ✗——**发布顺序:必须后端先发**。

## 4. 签字点(四处)

> **已签字(2026-12-27 对话内「确认」)**:1/2/3/4 全部通过。

1. **P2-3 缺陷修正纳入本切片**(单条写路径 keep-old + 新增拒占位)——必修项,确认。
2. **secretKey 语义全链对齐 apiKey**(读 mask/写沿用/debug 沿用)——确认。
3. **getChatModels 一并脱敏**(旧 LlmSettingModal 显示占位符的行为变化)——确认。
4. **DatabaseResp.password 脱敏 + 前端 database 编辑台同步切盲输入**;发布顺序后端先行——确认。

## 5. 验收用例(Given/When/Then,AI 草稿)

1. **(后端单测)JSON 路径回归**:saveChatModelJsonConfig 既有语义不回归(mask/沿用/拒)。
2. **(后端单测)PUT /model 沿用**:编辑带 apiKey="******" → 库内保持原 key;secretKey 同;真值 → 覆盖。
3. **(后端单测)POST /model 拒占位**:apiKey/secretKey 带 "******" → InvalidArgumentException。
4. **(后端单测)读脱敏**:getChatModels/getChatModelJsonConfig 响应 config.apiKey==secretKey=="******"。
5. **(后端单测)Database 对外 mask**:getDatabaseList/getDatabase 响应 password=="******";内部 SqlUtils 链拿到真实密文(executeSql 单测回归)。
6. **(后端单测)Database 写沿用**:编辑带 password="******" → 库内密文不变;新建空密文 → 拒。
7. **(console 单测)database 编辑台**:留空保存 → 请求体 password=="******";DOM 不含旧密文(既有红线回归)。
8. **(真机)三页回归 + 保存补课**:/database 编辑留空保存 → testConnect 通过(真钥未损);/llm 编辑留空保存 → GET /json 后 apiKey 仍 "******" 且对话可用;/webapp/llm 深链、telemetry 抽查。

## 6. DoD

后端 mvn 编译 + 相关单测全绿;console 六门禁全绿;真机验收通过(含 P2-3 保存补课);任务包 §9 实施注记回填;能力矩阵 §8 两项整改标记完成。

## 9. 实施注记(2026-12-27 回填)

1. **mask 收口**:`ChatModelConfig.maskSecrets()`(apiKey+secretKey,blank 跳过);`getChatModels`/`getChatModelJsonConfig` 统一 `.peek(this::maskSecrets)`,原 `maskApiKey` 删除。
2. **单条写路径**:`updateChatModel` 先 `getById` 旧 DO 经 `inheritSecretKeysFromExisting` 合并;`createChatModel` 对 apiKey/secretKey 占位拒(`rejectSecretPlaceholderOnCreate`);JSON 批量路径改用同一 `inheritSecretKeys`——**语义微加强:blank 输入从「原样写库」变为「沿用旧值」**(console 永不发 blank,仅影响直接 API 调用,方向更安全)。
3. **debugConnection 连带坑(实施中发现)**:getChatModels 脱敏后,`ChatModelDebugController.resolveDebugConfig` 从列表拿到的 saved.config 已是占位符,沿用会把 "******" 当真钥——改两步取数:列表趟只做可见性判定,通过后 `getChatModel(id)` 取原始 config(不新增暴露面);secretKey 按同款继承+跨源拒+新增占位拒。
4. **Database 分层**:`DatabaseConverter.maskPassword` 只在 `DatabaseController` 三个对外返回点(getDatabase/getDatabaseList/createOrUpdateDatabase)套用;service/convert 层保持真实密文,SqlUtils JDBC 链零影响。
5. **Database 写沿用**:`testConnect`(带 id 时)与 `createOrUpdateDatabase`(编辑分支)对 password 为 blank/"******" 时取 `storedPassword`(DO.config ConnectInfo JSON);**新建空密码直接拒**;`DemoSupport` 种子链自加密真值、`addChatModelIfNotExist` 仅按名字查存在性——均不受影响(已核)。
6. **前端 database 编辑台**:留空回传 `PASSWORD_MASK`(新叶子 `features/database/constants.ts`,同 llm 约定);**新建态密码必填**(联动后端新建拒空);不再持有旧密文(oldCipher 状态删除);llm 编辑台仅改注释(内存沿用对 masked 值天然幂等)。
7. **真机验收方法(可复用)**:debugConnection 基线对比 + 本地回显服务器捕 `Authorization` 头——PUT 占位沿用后 debug 仍以真钥出网,是比 GET 读回更强的「真钥未损」证据;Database 用 executeSql 前后对比;全程一次性数据(p2fix-*),种子零接触,DELETE 清理。
8. **探针坑**:SqlExecuteReq.sqlVariables 是 List(发 `{}` 直接 500 JSON parse,根本没到业务);登录密文用仓内 crypto-js 复算(`Utf8.parse('supersonic@2024')` 15 字节 key + ECB)。
9. **DoD「两项整改」实际落地**:矩阵「数据库连接」行(现状问题)标记完成;矩阵「访问令牌」行不在本切片范围仍开放。种子 debug 基线:EN LLM 打通真实端点(httpStatus 200),Local LLM CONNECTION_REFUSED(端点已停,基线即如此)。
10. **发布顺序铁律不变:必须后端先发**(前端先行会提交 "******" 被旧后端写库)。

### 真机验收记录(2026-12-27)

- 后端:全量重打包(dist-p2fix 新目录解包 + console dist 覆盖 conf/webapp-next),30s 起服。
- API 级:getDatabaseList 密码="******"、getChatModelJsonConfig apiKey/secretKey="******";一次性 ChatModel(debug 回显服务器证 PUT "******" 后 Authorization 仍真钥)、一次性 Database(testConnect/executeSql 占位沿用前后全通);种子库 executeSql 零接触回归通过;一次性数据全清理。
- UI 级:/webapp/llm 深链渲染种子 2 模型;EN LLM 编辑台留空保存 → PUT body `config.apiKey="******"`(fetch 钩子捕获 wire 证据)→ **debugConnection 仍 success:true/httpStatus:200 打通真实端点(P2-3 缺陷修复真机实证)**;/webapp/database 列表+种子编辑台密码框空+占位文案+DOM 零密钥零密文。
- telemetry:routing decision=new(rolloutPercent 100)、vitals 落盘、`action llm.save success 19ms`、无任何敏感字段。
