# 切片任务包：VA-B01 主题域 `description` / `icon` 持久化补齐与域级五维规模统计

- **状态**：已完工（2026-12-29，待提交 commit）
- **阶段归属**：Phase 1 — 后端改造与契约同步（第 1 刀）
- **前置依赖**：无
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §3 Task `B01`
- **实施代理**：`glm-5.3-flash`（严格遵守单任务文件白名单与 1 Task = 1 Commit）

---

## 0. 六项输入齐备度（`AGENTS.md` 切片流程核对）

| 输入项 | 状态与说明 |
| --- | --- |
| 1. 功能对照表行 | `/model` 语义建模主题域树与域头统计卡（支撑后续 `va-f17`） |
| 2. 能力矩阵 / 接口契约 | `POST /api/semantic/domain/createDomain`、`POST /api/semantic/domain/updateDomain`、`GET /api/semantic/domain/getDomainList`、`GET /api/semantic/domain/getDomain/{id}` |
| 3. Mockup 锚点与排除 | `docs/ui/supersonic_redesign_mockup.html` L2091–2148（目录树图标、域头卡 `#smDomainIcon` / `#smDomainDesc` / `#smDomainStats`、四页签计数徽标）、L2759–2790（新建/编辑主题域图标选择器 `#dcIcons`） |
| 4. 数据库与契约变更 | `s2_domain` 表补齐 `description`、`icon` 列；`DomainReq` 新增 `icon`；`DomainResp` 新增 `icon` 与 5 个资源计数字段 |
| 5. 状态清单与验收用例 | 见 §3、§4 |
| 6. 工程红线 | 严禁在循环内逐域查库造成 N+1；所有数据库方言（H2 / MySQL / Postgres）DDL 必须同步更新；对 `icon` 入参做长度与危险字符校验 |

---

## 1. 范围与严格文件白名单

### 做
1. 修复 `s2_domain` 表长期缺失 `description` 列导致主题域描述保存后丢失的缺陷，并新增 `icon` 列。
2. 在 `DomainDO`、`DomainReq`、`DomainResp`、`DomainConvert` 中打通 `description` 与 `icon` 的双向拷贝与入参安全校验。
3. 在 `DomainServiceImpl` 中按 `domainId` 批量聚合填充 `datasetCount`、`modelCount`、`metricCount`、`dimensionCount`、`termCount`。
4. 编写 `DomainServiceImpl` 单元测试覆盖持久化拷贝与批量统计聚合。

### 不做
- 不修改任何前端文件（OpenAPI 生成在 `va-b05` 执行，前端 UI 在 `va-f17` 执行）。

### 文件白名单（仅允许修改/新增以下文件）
- `launchers/standalone/src/main/resources/db/schema-h2.sql`
- `launchers/standalone/src/main/resources/db/schema-h2-demo.sql`
- `launchers/standalone/src/main/resources/db/schema-mysql.sql`
- `launchers/standalone/src/main/resources/db/schema-mysql-demo.sql`
- `launchers/standalone/src/main/resources/db/schema-postgres.sql`
- `launchers/standalone/src/main/resources/db/schema-postgres-demo.sql`
- `launchers/headless/src/main/resources/db/semantic-schema-h2.sql`
- `launchers/standalone/src/main/resources/config.update/sql-update-mysql.sql`
- `headless/server/src/main/java/com/tencent/supersonic/headless/server/persistence/dataobject/DomainDO.java`
- `headless/api/src/main/java/com/tencent/supersonic/headless/api/pojo/request/DomainReq.java`
- `headless/api/src/main/java/com/tencent/supersonic/headless/api/pojo/response/DomainResp.java`
- `headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/DomainConvert.java`
- `headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DomainServiceImpl.java`
- `[新增]` `headless/server/src/test/java/com/tencent/supersonic/headless/server/service/impl/DomainServiceImplTest.java`

---

## 2. 具体改造步骤

1. **DDL 全方言同步**：
   - 在上述 7 个 `schema-*.sql` / `semantic-schema-h2.sql` 的 `s2_domain` 建表语句末尾追加两列：
     - H2 / MySQL：`description varchar(500) DEFAULT NULL`、`icon varchar(64) DEFAULT NULL`
     - Postgres：`description VARCHAR(500) DEFAULT NULL`、`icon VARCHAR(64) DEFAULT NULL`
   - 在 `sql-update-mysql.sql` 末尾追加增量迁移语句：
     ```sql
     ALTER TABLE s2_domain ADD COLUMN description varchar(500) DEFAULT NULL;
     ALTER TABLE s2_domain ADD COLUMN icon varchar(64) DEFAULT NULL;
     ```
2. **DO 与 DTO 扩展**：
   - `DomainDO.java`：新增 `private String description;` 与 `private String icon;`（由 Lombok `@Data` 生成 getter/setter）。
   - `DomainReq.java`（已继承 `SchemaItem.description`）：新增 `private String icon;`。
   - `DomainResp.java`（已继承 `SchemaItem.description`）：新增：
     ```java
     private String icon;
     private Integer datasetCount = 0;
     private Integer modelCount = 0;
     private Integer metricCount = 0;
     private Integer dimensionCount = 0;
     private Integer termCount = 0;
     ```
3. **入参校验与转换（`DomainConvert` & `DomainServiceImpl`）**：
   - 对 `DomainReq.getIcon()` 做安全清洗/校验：非空时去首尾空白，长度超过 `64` 或包含 `<`、`>`、`"`、`'` 控制字符时抛出 `InvalidArgumentException("主题域图标格式非法")`（防 XSS 注入）。
   - `DomainConvert.convert(DomainReq)` 与 `DomainConvert.convert(DomainDO)` 确保 `description` 与 `icon` 完整双向映射。
   - `DomainServiceImpl.updateDomain`：当 `domainReq.getDescription() != null` 时更新 `domainDO.setDescription(...)`，当 `domainReq.getIcon() != null` 时更新 `domainDO.setIcon(...)`。
4. **零 N+1 批量统计填充**：
   - 新增私有辅助方法 `populateDomainCounts(List<DomainResp> domainResps)`，在 `getDomainList`（重载方法源头）与 `getDomain(Long id)` 返回前调用：
     - 若 `domainResps` 为空直接返回；
     - 一次性批量查询所涉域的数据集列表、模型列表、指标列表、维度列表、术语列表（复用现有 Service / Repository 批量查询方法，**严禁在 `for (DomainResp d : domainResps)` 内发 SQL**）；
     - 指标与维度若自身 `domainId` 为空，可通过 `modelId -> model.domainId` Map 归集到对应 `domainId`；
     - 将聚合计数写入每个 `DomainResp` 的 `datasetCount`、`modelCount`、`metricCount`、`dimensionCount`、`termCount`（缺省为 `0`，绝不为 `null`）。

---

## 3. 验收用例（Given / When / Then）

1. **Given** `DomainReq` 携带 `description="核心经营指标域"` 与 `icon="📊"`，**When** 调用 `createDomain` 再 `getDomain`，**Then** 落库 `DomainDO` 与返回 `DomainResp` 的 `description` 和 `icon` 均保持原值不丢失。
2. **Given** `DomainReq` 携带 `icon="<script>alert(1)</script>"` 或超 64 字符字符串，**When** 调用 `createDomain` / `updateDomain`，**Then** 抛出 `InvalidArgumentException` 拦截。
3. **Given** 域 `1` 下有 2 个数据集、2 个模型（模型下共 5 个指标、4 个维度）及 3 条术语，域 `2` 下无资源，**When** 调用 `getDomainList`，**Then** 域 `1` 返回 `{ datasetCount: 2, modelCount: 2, metricCount: 5, dimensionCount: 4, termCount: 3 }`，域 `2` 五个计数均为 `0`，且数据库查询次数为常数级（无 N+1）。

---

## 4. 门禁命令与提交规范

```bash
mvn -B -pl headless/api,headless/server test
```

- **建议 Commit Message**：
  `feat(headless): persist domain description/icon and populate domain resource counts`

---

## 5. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：待提交（建议 `feat(headless): persist domain description/icon and populate domain resource counts`）
- 门禁执行摘要：
  - `mvn -B -pl headless/api,headless/server test` → **Tests run: 144, Failures: 0, Errors: 0, Skipped: 0**（BUILD SUCCESS）
  - 说明：`schema-*-demo.sql` 不包含 `s2_domain` 建表语句，仅同步了 4 份全量 DDL（`schema-h2.sql` / `schema-mysql.sql` / `schema-postgres.sql` / `semantic-schema-h2.sql`）与 `sql-update-mysql.sql`；`DomainServiceImpl` 直接通过 5 个 `BaseMapper` 做仅投影 `id`/`domain_id`/`model_id` 的批量查询（零 N+1、零循环依赖、零大 JSON 列读取）。
