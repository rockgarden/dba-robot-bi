# 数据配置导入导出功能设计方案

> **计划执行状态**：未实施（方案设计待评审）
>
> - **文档状态**：方案设计（待评审，未实施）。原基于 `supersonic-en`（SuperSonic Chat BI + Headless BI）代码结构梳理
> - **制定/修订日期**：2026-12-22 制定；2027-01-02 执行状态复核
> - **代码基线**：`webapp-refactor` @ `7c724b4de`（2027-01-02 复核；工作区另有与本计划无关的未提交下钻维度 Java 改动）
> - **当前基线指标**：首屏 JS 合计 `124.42 KB gzip`（预算 `145 KB`）；Vitest 单测 `41 文件 / 480 用例` 全绿；Playwright E2E `151 / 158`（7 条失败为行操作 MoreMenu 重构后旧 testid/点击路径未同步）
> - **范围**：Web 端「语义建模 / 指标管理 / 标签管理 / 数源配置」所管理的一切业务元数据（主题域、数源、模型、维度、指标、术语、标签、标签对象、数据集、模型关联、画布）；不含问答会话、词典值等运行时数据
> - **约束**：方案设计待评审，未实施；本文为设计，不代表已有接口、代码或测试
>
> **执行核对（2027-01-02）**：该方案于 2026-12-22 入仓后无实现提交；当前无 `/api/semantic/config/export`、`validate`、`import` 接口，也未发现 `ConfigTransfer` / `ConfigImport*` 等实现、前端入口或相关测试。仓库既有的下载、批量创建能力不构成本计划落地；结论为未实施、待评审。

---

## 一、背景与现状痛点

当前环境中，语义建模的各类配置（主题域/数源/模型/维度/指标/术语/标签/数据集/模型关联）只能通过页面逐项手工创建，存在四类核心痛点：

1. **环境迁移成本高**：从 dev/test 环境向生产环境迁移一套语义配置，需要人工对照页面逐个重建模型、指标、维度，极易遗漏或出错；
2. **缺少备份/恢复手段**：配置全部存于数据库，误删、误改后没有可用的导出快照回滚；
3. **跨项目复制靠“抄”**：新项目初始化时希望复用已有项目的模型与指标模板，只能复制 SQL 与截图后手工重建；
4. **批量初始化无通道**：一次性引入几十个指标、维度、术语时，没有脚本化/文件化通道，只能逐条页面创建。

**现状代码事实**：

- 全部实体均已有独立的 create/update API（如 `POST /api/semantic/model/createModel`、`POST /api/semantic/metric/saveMetric`、`POST /api/semantic/domain/createDomain` 等），请求载体为 `*Req`（`ModelReq`/`MetricReq`/`DimensionReq`/`DataSetReq`/`TermReq`/`TagObjectReq`/`TagReq`…），它们天然就是“可移植的创建语义 JSON”；
- 仓库**不存在**任何配置级导入/导出实现（检索 `Export/Clone/copyModel` 均无命中）；
- 已有可复用的下载文件模式：`DownloadServiceImpl.downloadFile(...)`（`Content-Disposition` 文件流）与前端 `service.ts` 的 `responseType: 'blob'` + `downloadStruct()` 下载工具；
- 已有批量创建雏形：`ModelController.createModelBatch`、`TagBatchCreateReq`（按 model+itemIds 批量建标签）、`MetaBatchReq`（批量启停用），导入时可以复用其内部服务方法；
- 实体间存在跨表 ID 引用（详见下文依赖图），是导入设计的核心难点。

---

## 二、目标架构与总体设计

### 1. 总体思路（一图总览）

```mermaid
flowchart LR
    subgraph Export["导出（配置 → 文件）"]
        A["范围选择\n全量 / 按域 / 按模型 / 单实体"] --> B["EntityLoader\n按范围 + 当前用户 ADMIN 权限加载"]
        B --> C["EntitySerializer\nResp → 可移植 Req JSON\n引用替换为 bizName / 敏感信息脱敏"]
        C --> D[".json 文件下载"]
    end

    subgraph Import["导入（文件 → 配置）"]
        E["上传 .json"] --> F["结构校验\nJSON Schema / 必填 / 引用完整性"]
        F --> G["预览 D​​ry-run\n冲突识别 + 计划动作(新建/更新/跳过/报错)"]
        G --> H["用户选择策略\n统一策略或逐项勾选"]
        H --> I["拓扑排序 + IdResolver\n源bizName → 目标id 重映射"]
        I --> J["调用现有 Service\ncreate/update 复用"]
        J --> K["结果报告\n成功/失败/跳过 + 错误下载"]
    end

    D -.同版本可回导.-> E
```

**核心原则**：

1. **以 `*Req` 为统一交换载体**：导出把 `*Resp` 反序列化为“创建语义”的 `*Req` JSON；导入把 JSON 还原为 `*Req` 后调用**现有 create/update Service**。这样不新增第二套持久化语义，天然与页面上“新建”行为一致，校验逻辑全部复用。
2. **引用以 bizName 为稳定键**：跨环境 ID 必然变化，所以文件内所有跨实体引用（domainId/modelId/dimensionId/metricId…）都替换为 `{refType, bizName}` 可移植引用，导入时重新解析。
3. **导入 = 校验 + 预览 + 按策略应用**：先 dry-run 给出“将发生什么”，用户确认后再执行，避免误操作。
4. **复用现有能力**：导出文件写出复用 `DownloadService` 的文件流写法；导入应用层直接注入各实体 Service。

### 2. 功能范围界定

| 实体 | 导出 | 导入 | 说明 |
| --- | :-: | :-: | --- |
| 主题域 Domain（树） | ✅ | ✅ | parentId 引用重映射 |
| 数源 Database | ✅（可选） | ✅ | **密码默认不导出**，见敏感信息 |
| 模型 Model | ✅ | ✅ | 含 ModelDetail(字段/度量/标识/时间维度)、钻取维度 |
| 维度 Dimension | ✅ | ✅ | 含别名、枚举值映射、时间维度参数 |
| 指标 Metric | ✅ | ✅ | 原子/派生指标、字段指标；派生引用与钻取维度重映射 |
| 数据集/指标视图 DataSet | ✅ | ✅ | 内含各模型挂载的指标/维度 id 集合重映射 |
| 标签对象 TagObject | ✅ | ✅ | 绑定模型/维度/指标 |
| 标签 Tag | ✅ | ✅ | 依赖标签对象/模型 |
| 术语 Term | ✅ | ✅ | 依赖主题域 |
| 模型关联 ModelRela | ✅ | ✅ | 左右模型 id 重映射 |
| 画布 Canvas（ViewInfo） | ✅ | ✅ | 画布 schema 内模型/域 id 重映射 |
| 权限授权明细（permission） | ⚠️ 可选 | ❌ | v1 仅导出域/模型的 admin/viewers 清单（可选），授权关系本身不做迁移（依赖目标环境用户/组织体系） |
| 问答设置 queryConfig | ✅（随数据集） | ✅（随数据集） | 作为 DataSetReq.queryConfig 的一部分 |
| 词典/维度值数据（DictValue） | ❌ | ❌ | 属于运行时数据，Phase 3 提供独立 Excel 通道 |
| 问答会话/记忆/插件/Agent | ❌ | ❌ | 不属于“数据配置” |

### 3. 依赖关系与导入拓扑序

```mermaid
flowchart TD
    DB[Database] --> MODEL[Model]
    DOMAIN[Domain 树] --> MODEL
    DOMAIN --> DS[DataSet]
    MODEL --> DIM[Dimension]
    MODEL --> METRIC[Metric 原子]
    DIM --> METRIC_DERIVED[Metric 派生/钻取]
    METRIC --> METRIC_DERIVED
    MODEL --> TAGOBJ[TagObject]
    TAGOBJ --> TAG[Tag]
    DIM --> TAG
    METRIC --> TAG
    DOMAIN --> TERM[Term]
    MODEL --> RELA[ModelRela]
    MODEL --> CANVAS[Canvas]
    DOMAIN --> CANVAS
    MODEL --> DS
    DIM --> DS
    METRIC --> DS

    DB -.->|依赖先序| DOMAIN
    DOMAIN --> MODEL
    MODEL --> DIM
    MODEL --> METRIC
    DIM --> METRIC
    METRIC --> METRIC_DERIVED
    MODEL --> TAGOBJ
    TAGOBJ --> TAG
    DOMAIN --> TERM
    MODEL --> DS
    DIM --> DS
    METRIC --> DS
    MODEL --> RELA
    MODEL --> CANVAS
```

**导入执行顺序（强依赖先序，同层内按引用解析）**：
`Database → Domain（父->子） → Model → Dimension → Metric（原子→派生） → TagObject → Tag → DataSet → Term → ModelRela → Canvas`

---

## 三、导出设计

### 1. 导出粒度与入口

| 粒度 | 触发位置（前端） | 内容 |
| --- | --- | --- |
| 单实体 | 维度/指标/标签详情页「…」菜单 → 导出 | 该实体 + 其必要依赖（如指标附带钻取维度引用） |
| 按模型 | 模型管理页顶栏 → 导出该模型 | 模型 + 其全部维度/指标/标签对象/标签 + 相关数据集(可选) |
| 按主题域 | 语义建模概览/数据集管理页顶栏 → 导出配置 | 域树 + 域下全部数源引用/模型/维度/指标/术语/标签/数据集/模型关联/画布 |
| 全量 | 同上，选择“全量” | 当前用户有 ADMIN 权限的全部配置（超级管理员 = 全部） |

导出请求统一 `POST /api/semantic/config/export`，范围与实体类型可自由组合，因此上述四档只是 UI 预设，接口本身支持任意子集。

### 2. 文件格式（v1：单 JSON 文件）

文件名：`supersonic-config-{scope}-{yyyyMMddHHmmss}.json`，UTF-8 编码。

```jsonc
{
  "schemaVersion": 1,                          // 文件格式版本，向前兼容的关键
  "meta": {
    "exportedBy": "zhangsan",
    "exportedAt": "2026-12-21T16:00:00+08:00",
    "sourceVersion": "supersonic-0.9.x",
    "scope": { "type": "DOMAIN", "domainIds": [10] },
    "includeSensitive": false,
    "includeAccessControl": true
  },
  "entities": {
    "databases": [ { "database": { /* 可移植的 DatabaseReq JSON，不含密码 */ }, "_refId": 1 } ],
    "domains":    [ { "domain": { "name": "交易域", "bizName": "trade_domain", "parentRef": { "refType": "DOMAIN", "bizName": "" }, "...": "..." }, "_refId": 10 } ],
    "models":     [ { "model": { "name": "订单明细", "bizName": "order_detail", "domainRef": { "refType": "DOMAIN", "bizName": "trade_domain" }, "databaseRef": { "refType": "DATABASE", "bizName": "dw" }, "...": "..." }, "_refId": 100 } ],
    "dimensions": [ { "dimension": { "name": "订单状态", "bizName": "order_status", "modelRef": { "refType": "MODEL", "bizName": "order_detail" } }, "_refId": 1000 } ],
    "metrics":    [ { "metric": { "name": "订单量", "bizName": "order_cnt", "modelRef": { "refType": "MODEL", "bizName": "order_detail" }, "relateDimensionRef": [ { "refType": "DIMENSION", "bizName": "order_status" } ], "metricDefineByMetricParams": { "metrics": [ { "refType": "METRIC", "bizName": "gmv" } ] } }, "_refId": 2000 } ],
    "datasets":   [ { "dataset": { "name": "交易数据集", "bizName": "trade_dataset", "domainRef": { "refType": "DOMAIN", "bizName": "trade_domain" }, "dataSetDetail": { "dataSetModelConfigs": [ { "modelRef": { "refType": "MODEL", "bizName": "order_detail" }, "metricRefs": [ { "refType": "METRIC", "bizName": "order_cnt" } ], "dimensionRefs": [ { "refType": "DIMENSION", "bizName": "order_status" } ] } ] } }, "_refId": 50 } ],
    "tagObjects": [ { "tagObject": { "name": "用户画像", "bizName": "user_profile", "modelRef": { "refType": "MODEL", "bizName": "user" } }, "_refId": 60 } ],
    "tags":       [ { "tag": {}, "_refId": 70 } ],
    "terms":      [ { "term": { "domainRef": { "refType": "DOMAIN", "bizName": "trade_domain" } }, "_refId": 80 } ],
    "modelRelas": [ { "modelRela": { "leftModelRef": { "refType": "MODEL", "bizName": "user" }, "rightModelRef": { "refType": "MODEL", "bizName": "order_detail" } }, "_refId": 90 } ],
    "canvases":   [ { "canvas": {}, "_refId": 95 } ]
  }
}
```

要点：

- **可移植引用统一形态**：`{ "refType": "<ENTITY_TYPE>", "bizName": "<目标实体bizName>", "name": "<目标实体name，冗余可读>" }`；
- `_refId` 仅为可读性保留源端 ID，导入行为**不以它为准**，以 `(type, bizName)` 匹配；
- 实体序列化采用各 `*Req` 的 JSON 形态（即“新建/更新”语义），保证导入时可直接喂给现有 Service；
- **未知字段策略**：未来新增字段时按 `schemaVersion` 升级；降版本导入时未知字段忽略并提示。

### 3. 敏感信息与权限

| 项 | 默认 | 可选 |
| --- | --- | --- |
| Database.password | ❌ 不导出（导出为空串，导入后需目标环境重填） | `includeSensitive=true` 时按 `AESEncryptionUtil` 加密导出，导入时自动解密 |
| 域/模型的 admins/viewers/adminOrgs | ✅ 导出 | `includeAccessControl=false` 时剔除 |
| 数源连接串 url / username | ✅ 导出（不含密码） | — |

**导出权限**：导出范围受当前用户权限约束——仅能导出其拥有 ADMIN 权限的主题域/模型；「全量」仅限超级管理员；`DatabaseController` 的密码返回本就仅管理员可见，与之一致。

---

## 四、导入设计

### 1. 流程（四个阶段）

```
上传 .json ──► ① 解析与结构校验 ──► ② 引用校验 + 拓扑排序 ──► ③ 预览 dry-run（返回计划动作）
                                                                            │
                                            ┌───────────────────────────────┘
                                            ▼
                                      用户选择策略（统一或逐项）确认
                                            │
                                            ▼
                                        ④ 应用：IdResolver 重映射 → 按序调用现有 Service → 汇总结果
```

### 2. 校验规则

| 校验层 | 内容 | 失败处理 |
| --- | --- | --- |
| 结构校验 | schemaVersion 支持范围、必填字段（name/bizName）、类型正确、JSON 语法 | 整体拒绝，返回 rootErrors |
| 引用完整性 | 每个 `*Ref` 指向的实体在**文件内**存在（自包含性） | 该实体项标 ERROR 并说明缺哪个依赖 |
| 业务校验 | 各 `*Req` 的 `@NotNull` 等既有约束（如 `DimensionReq.expr`） | 该实体项标 ERROR |
| 冲突识别 | 按 `(type, name+bizName)` 在目标环境查重 → 动作分类：CREATE / UPDATE / SKIP | 进入预览，由用户决定策略 |
| 权限校验 | 当前用户对落点主题域/模型是否具备 ADMIN（或超级管理员） | 该实体项标 ERROR |

### 3. 冲突处理策略（预览时选择）

| 策略 | 行为 | 适用 |
| --- | --- | --- |
| `skip`（默认） | 目标已存在同名实体 → 跳过，不产生变更 | 幂等重导、迁移已有部分配置 |
| `update` | 目标已存在 → 用导入内容覆盖（引用按目标环境重新解析） | 配置修订、回滚到快照 |
| `create` | 视为新建；若目标环境同 bizName 已存在 → `strictMode=false` 时自动追加后缀（`_2`）；`strictMode=true` 时报错 | 模板复用、多实例初始化 |

> **关键交互**：预览页展示每个实体的“计划动作”分类汇总条（新建 x / 更新 y / 跳过 z / 报错 w），支持一键统一策略，也支持逐项勾选“参与/不参与”。

### 4. ID 重映射（IdResolver）

- 输入阶段构建两张表：
  - `sourceKey → targetId`：每个成功创建/更新的实体，记录 `(type, bizName) → 新id`；
  - `sourceKey → sourceId`：文件内 `_refId` 索引（辅助可读）。
- 每个实体的 `domainRef/modelRef/databaseRef/dimensionRef/metricRef/...` 在应用前解析为目标 id；解析不到（依赖项被跳过或失败）→ 该实体记 ERROR 并跳过，避免产生坏引用。
- 绑定型实体（指标/维度挂在模型下）在 `create` 策略下若目标模型是**新建**的，更新其 `modelRef` 解析即可；若目标是**既有模型**，仍指向新创建的同名模型可能不是用户想要的——预览中对该类情况额外标注“落点模型（bizName）已存在，将解析到：xxx（id=N）”。

### 5. 事务策略

| 模式 | 行为 |
| --- | --- |
| 友好模式（默认） | 逐实体独立提交；某实体失败仅记录原因，其余继续 → **部分成功**，结果报告完整呈现 |
| 严格模式 `strictMode=true` | 采用「全量校验通过后才执行」策略：应用前再跑一遍完整校验，任一实体校验失败 → 整体拒绝，零变更 |

> 不采用“整体大事务 + 失败回滚”是因为跨多 Service 的较长事务锁竞争大、回滚语义复杂；严格模式已能覆盖“要么全要、要么全不要”的场景。

### 6. 结果报告

`ImportResultResp` 逐实体输出 `{type, key, action(CREATE/UPDATE/SKIP/ERROR), success, message, newId}`，前端以表格 + 汇总条展示，并支持下载错误明细 CSV（便于批量修复后重导）。

---

## 五、API 设计

新增 `ConfigController`，统一前缀 `/api/semantic/config`（鉴权沿用 `UserHolder.findUser` + 域/模型 ADMIN 校验；超级管理员全量）。

### 1. 导出

```
POST /api/semantic/config/export
Content-Type: application/json
Body: ExportConfigReq
→ 200, application/json; charset=utf-8，带 Content-Disposition 附件头
```

```java
public class ExportConfigReq {
    private ExportScopeEnum scope;        // ALL | DOMAIN | MODEL | ENTITY
    private List<Long> domainIds;         // scope=DOMAIN 时
    private List<Long> modelIds;          // scope=MODEL 时
    private List<EntityTypeEnum> entityTypes; // 实体类型过滤，默认全选
    private boolean includeSensitive;     // 是否导出数源密码（加密）
    private boolean includeAccessControl; // 是否导出 admins/viewers 清单，默认 true
}
```

### 2. 导入校验（预览）

```
POST /api/semantic/config/import/validate
Content-Type: multipart/form-data
Form: file=<.json>, strategy=JSON 字符串, strictMode=true|false
→ 200, ImportPreviewResp
```

```java
public class ImportPreviewResp {
    private boolean ok;                  // 结构校验是否通过（rootErrors 为空）
    private List<String> rootErrors;     // 文件级错误（格式/版本/必填）
    private int schemaVersion;
    private int total;
    private Map<ImportActionEnum, Integer> byAction;  // CREATE/UPDATE/SKIP/ERROR 计数
    private List<ImportPreviewItem> items;
    // ImportPreviewItem: { type, key(name+bizName), action, reason, errors[], targetNote }
}
```

### 3. 导入执行

```
POST /api/semantic/config/import
Content-Type: multipart/form-data
Form: file=<.json>, strategy=JSON 字符串, strictMode=true|false, dryRun=true|false
→ 200, ImportResultResp   （dryRun=true 时等价于 validate，返回计划而不落库）
```

```java
public class ImportResultResp {
    private int createCount;  private int updateCount;
    private int skipCount;    private int failCount;
    private List<ImportResultItem> items;
    // ImportResultItem: { type, key, action, success, message, newId }
    private String errorReportUrl;   // 失败明细 CSV 下载地址
}
```

> 三个接口全部 POST：导出用 JSON body 承载复杂范围；导入用 multipart 承载大文件。

---

## 六、前端设计

### 1. 入口点位（复用现有页面，不新增路由）

| 位置 | 按钮 | 行为 |
| --- | --- | --- |
| 语义建模 → 数据集管理页（`OverviewContainer`/`DomainList`）顶栏右侧 | 「导出配置」「导入配置」 | 导出：全量/按域范围弹窗；导入：三步向导 |
| 模型管理页（`ModelManager`）顶栏 | 「导出模型」 | 直接导出当前模型及附属 |
| 指标管理（`Metric/Market`）顶栏 | 「导出（选中）」「批量导入」 | Phase 2/3 |
| 维度/指标/标签详情页「⋯」菜单 | 「导出」 | 单实体导出 |

### 2. 导出弹窗（`ConfigExportModal.tsx`）

1. 选择范围：全量 / 指定主题域（多选，树选择）/ 指定模型（多选）；
2. 勾选实体类型（域/数源/模型/维度/指标/术语/标签/数据集/关联/画布，默认全选，随范围联动预勾）；
3. 高级选项：包含数源密码（加密）、包含权限清单；
4. 确认 → 调 `exportConfig`（`responseType: 'blob'`）→ 复用现有 `downloadStruct()` 落盘。

### 3. 导入向导（`ConfigImportModal.tsx`，三步）

| 步骤 | 内容 |
| --- | --- |
| 1. 上传 | 拖拽/选择 `.json`（≤50MB），自动调 `validateImport`，loading；rootErrors 时直接失败提示并展示原因 |
| 2. 预览 | 汇总条（新建/更新/跳过/报错计数）+ 统一策略选择（同名时：跳过/覆盖/新建）+ 可展开实体明细表格（每行可勾选是否参与）+ 落点提示（"将解析到已有模型 xxx(id=N)"） |
| 3. 执行 | 调 `importConfig` → 结果页：成功/更新/跳过/失败汇总，失败明细可“下载错误报告 CSV”，“查看详情”跳转对应实体编辑页 |

### 4. 前端代码落点

- `service.ts` 新增：`exportConfig(params): Promise<blob>`、`validateImport(file, strategy)`、`importConfig(file, strategy, strictMode, dryRun)`；
- 新增组件：`pages/SemanticModel/components/ConfigImportModal/`、`ConfigExportModal/`（含类型定义与预览表格子组件）；
- `locales/zh-CN`、`locales/en-US` 补充菜单与文案；
- `routes.ts` 无需改动（挂载于现有页面内）。

---

## 七、实现拆解（代码变更清单）

| 模块 | 新增 / 修改 | 说明 |
| --- | --- | --- |
| `headless/api` | `pojo/request/ExportConfigReq.java`、`pojo/request/ImportConfigReq.java`（或策略 DTO）、`pojo/response/ImportPreviewResp.java`、`ImportResultResp.java`、`pojo/enums/ImportActionEnum.java`、`ExportScopeEnum.java` | 接口 DTO 与枚举 |
| `headless/server` | `rest/ConfigController.java` | 三个接口入口 + 鉴权 |
| `headless/server` | `service/ConfigTransferService.java` + `impl/ConfigTransferServiceImpl.java` | 编排导出/导入主流程 |
| `headless/server` | `service/impl/transfer/EntityLoader.java` | 按范围 + 权限加载实体（注入各 Service/Repository） |
| `headless/server` | `service/impl/transfer/EntitySerializer.java` / `EntityDeserializer.java` | `*Resp ↔` 可移植 `*Req` JSON、引用替换/还原、脱敏/解密 |
| `headless/server` | `service/impl/transfer/IdResolver.java` | `(type, bizName) → targetId` 映射与解析 |
| `headless/server` | `service/impl/transfer/DependencySorter.java` | 依赖图拓扑排序 |
| `headless/server` | `service/impl/transfer/ImportValidator.java` | 结构/引用/业务/冲突/权限校验 |
| `headless/server` | `service/impl/transfer/ImportApplier.java` | 按序调用现有 `ModelService.createModel/updateModel` 等 |
| `headless/server` | 复用 `DownloadServiceImpl.downloadFile` 写法 | 导出文件流 |
| `webapp` | `service.ts`、`ConfigExportModal/`、`ConfigImportModal/`、locales | 前述前端落点 |

> 依赖注入注意：`ImportApplier` 直接注入 `DomainService`/`ModelService`/`MetricService`/`DimensionService`/`DataSetService`/`TermService`/`TagMetaService`/`TagObjectService`/`ModelRelaService`/`CanvasService`/`DatabaseService`，与 Controller 层解耦，且天然继承各 Service 的既有校验与副作用（如指标校验、状态维护）。

---

## 八、分阶段实施计划

### Phase 1 — 导出（预估改动最小、可独立上线）

- [ ] `EntityLoader` + `EntitySerializer` + 导出接口（全量/按域/按模型/单实体 + 实体类型过滤）
- [ ] 敏感信息脱敏与 `includeSensitive` 加密选项
- [ ] 前端「导出配置」弹窗 + 详情页单实体导出
- [ ] 单测：序列化、引用替换、权限裁剪；集成：导出全量与手工比对

### Phase 2 — 导入（核心）

- [ ] `EntityDeserializer` + `IdResolver` + `DependencySorter` + `ImportValidator`
- [ ] `validate`（预览）与 `import`（应用 + 严格模式）接口
- [ ] 前端三步向导（上传 / 预览+策略 / 结果报告 + 错误 CSV）
- [ ] 集成测试：全量 round-trip（导出→导入到空库→对账）、幂等重导、update/create/skip 三策略、strictMode 回滚

### Phase 3 — 增强（按需）

- [ ] 指标/维度 **Excel 模板批量导入**（表头=字段元数据，逐行生成 dimension/metric Req，复用 `createDimension/createMetric`）
- [ ] 异步导出/导入任务（实体数超上限时走任务表 + 轮询进度 + 结果下载）
- [ ] OpenAPI 通道：`/openapi/semantic/config/export|import` 供外部脚本/CI 迁移
- [ ] 标签（Tag）批量导入复用 `TagBatchCreateReq`
- [ ] 词典/维度值数据独立 Excel 导入通道（区别于配置导入）

---

## 九、测试计划

| 层级 | 用例 |
| --- | --- |
| 单元 | 序列化/反序列化往返一致；引用替换与还原；拓扑排序（含环检测）；冲突识别；校验器各规则；脱敏/加密 |
| 集成（H2 双库） | 全量导出→导入空库→SQL 对账（数量 + 关键字段）；增量 update/skip/create；派生指标引用解析；数据集挂载集合重映射；strictMode 全量拒绝；二次导入幂等 |
| 前端 | Jest 组件测试（弹窗、向导步骤、预览表格勾选、策略切换）；Puppeteer 冒烟（导出下载、导入向导走通） |
| 手工 | 同环境导出→导入 round-trip 前后页面比对；含密码/不含密码两档；权限越界导出被拒 |

---

## 十、风险与取舍

| 风险/取舍 | 应对 |
| --- | --- |
| 文件格式演进 | `schemaVersion` + 未知字段宽松解析；v1 定为 JSON，未来可加 zip/多文件 |
| 数源密码跨环境 | 默认不导出，导入后目标环境在「数源配置」重填密码；文档明确提示 |
| bizName 需唯一 | 冲突识别与引用解析均依赖 `(type, bizName)`；对目标环境重名实体，预览阶段明确标注落点，避免 update 策略下误覆盖 |
| 派生指标/钻取维度引用断裂 | 引用完整性前置校验 + 依赖拓扑序 + IdResolver 缺失即标记失败 |
| 大数据量性能 | 单文件实体数上限（如 2 万）与体积上限（50MB）；超出走 Phase 3 异步任务 |
| 权限越界 | 导出按当前用户 ADMIN 范围裁剪；导入逐实体校验落点权限 |
| 明确不做 | 问答历史/会话、词典值数据、用户与组织体系、授权关系的迁移 |

---

## 十一、验收标准（Definition of Done）

1. 「语义建模」页可一键导出全量/按域/按模型配置，下载 JSON 文件；
2. 将导出的 JSON 导入一个**空库**实例，全部实体创建成功且引用关系正确（SQL 对账一致）；
3. 将同一个 JSON 二次导入，所有实体命中 SKIP（幂等），零变更；
4. update/create/skip 三策略行为符合预期，strictMode 全量拒绝时零变更；
5. 失败/跳过有明确原因与报告，可下载错误 CSV；
6. 数据库密码默认不落入文件；权限越界操作被拒绝；
7. 后端单测 + 集成测试通过，前端 TS 校验 0 错误，Puppeteer 冒烟通过。
