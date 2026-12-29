# 切片任务包：VA-B02 数源连接 `ConnectInfo` 补齐 `host` / `port` / `schema` 往返序列化

- **状态**：已完工（2026-12-29，待提交 commit）
- **阶段归属**：Phase 1 — 后端改造与契约同步（第 2 刀）
- **前置依赖**：无（建议在 `va-b01` 后顺序执行）
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §3 Task `B02`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度

| 输入项 | 状态与说明 |
| --- | --- |
| 1. 功能对照表行 | #15 `/database` 数源配置编辑台（支撑后续 `va-f06`） |
| 2. 能力矩阵 / 接口契约 | `POST /api/semantic/database/createOrUpdateDatabase`、`GET /api/semantic/database/getDatabaseList`、`GET /api/semantic/database/{id}` |
| 3. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L1559–1595（`#dbHost`、`#dbPort`、`#dbVersion`） |
| 4. 契约与持久化说明 | `DatabaseDO.config` 存储 `ConnectInfo` JSON；当前 `ConnectInfo` 漏定义 `host`、`port`、`schema`，导致保存后重新拉取变为 `null`（`version`、`admin`、`viewer` 已在 `DatabaseDO` 独立列持久化） |
| 5. 安全红线 | `DatabaseConverter.maskPassword` 密码脱敏（返回 `"******"` 或空）逻辑 **100% 不得改变或绕过**；老库无 `host`/`port` JSON 必须向后兼容反序列化 |
| 6. 验收测试 | 新增 `DatabaseConverterTest` 并通过既有 `DatabaseServiceImplPermissionTest` |

---

## 1. 范围与严格文件白名单

### 做
1. 在 `ConnectInfo` 中补齐可选字段 `host`、`port`、`schema`。
2. 在 `DatabaseConverter` 的 `DatabaseReq -> ConnectInfo`、`DatabaseResp -> ConnectInfo`、`DatabaseDO -> DatabaseResp` 三处转换中同步映射 `host`、`port`、`schema`。
3. 补充 `DatabaseConverterTest` 验证新字段往返、历史 JSON 兼容及密码脱敏不变。

### 不做
- 不改动数据库 DDL（`s2_database.config` 为 JSON 文本列，天然兼容新键）。
- 不修改前端代码（留待 `va-f06`）。

### 文件白名单
- `headless/core/src/main/java/com/tencent/supersonic/headless/core/pojo/ConnectInfo.java`
- `headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/DatabaseConverter.java`
- `[新增]` `headless/server/src/test/java/com/tencent/supersonic/headless/server/utils/DatabaseConverterTest.java`

---

## 2. 具体改造步骤

1. 打开 `headless/core/src/main/java/com/tencent/supersonic/headless/core/pojo/ConnectInfo.java`：
   - 在现有 `userName`、`password`、`url`、`database` 字段旁新增：
     ```java
     private String host;
     private String port;
     private String schema;
     ```
2. 打开 `headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/DatabaseConverter.java`：
   - 在构造 `ConnectInfo` 的转换分支中拷贝 `host`、`port`、`schema`（例如 `connectInfo.setHost(databaseReq.getHost())`、`setPort(databaseReq.getPort())`、`setSchema(databaseReq.getSchema())`；若前端传了 `host`/`port` 则原样保留，未传时为 `null`）；
   - 在 `convert(DatabaseDO databaseDO)` 生成 `DatabaseResp` 时回填：
     ```java
     databaseResp.setHost(connectInfo.getHost());
     databaseResp.setPort(connectInfo.getPort());
     databaseResp.setSchema(connectInfo.getSchema());
     ```
   - 确认 `maskPassword` 对 `DatabaseResp` 的密码脱敏行为完全保持原样。
3. 编写 `DatabaseConverterTest.java`：
   - 测试 1：`DatabaseReq` 传入 `host="127.0.0.1"`, `port="3306"`, `schema="public"`, `database="bi"`, `version="8.0"`, `password="secret"`，经 `convert -> DatabaseDO -> convert` + `maskPassword` 后，`host`/`port`/`schema`/`version` 完整保留且 `password` 被脱敏（不暴露 `"secret"`）。
   - 测试 2：使用仅含 `{"url":"jdbc:h2:mem:test","userName":"sa","password":"123"}` 的历史 `DatabaseDO.config` JSON 反序列化转换不抛异常，`host`/`port`/`schema` 为 `null`。

---

## 3. 门禁命令与提交规范

```bash
mvn -B -pl headless/core,headless/server test -Dtest=DatabaseConverterTest,DatabaseServiceImplPermissionTest
```

- **建议 Commit Message**：
  `fix(headless): preserve host, port, and schema in DatabaseConverter ConnectInfo`

---

## 4. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：待提交（建议 `fix(headless): preserve host, port, and schema in DatabaseConverter ConnectInfo`）
- 门禁执行摘要：
  - `mvn -B -pl headless/api,headless/core install -DskipTests && mvn -B -pl headless/server test -Dtest=DatabaseConverterTest,DatabaseServiceImplPermissionTest` → **Tests run: 12, Failures: 0, Errors: 0, Skipped: 0**（BUILD SUCCESS）
  - 补充说明：`DatabaseResp` 原先未定义 `host`/`port` 字段仅靠 `url` 正则解析（且 `url==null` 时 NPE），本次同步在 `DatabaseResp` 新增 `host`/`port` 字段并保留无值时的 `url` 正则兼容回退。
