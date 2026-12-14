# 业务模块：语义层智能描述生成（Semantic Smart Description）

**基线代码版本**：`refactor @ 568e0dc5f`

**核心入口**：
- **后端 REST / Service**：[DimensionController.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/rest/DimensionController.java#L94-L99) → [DimensionServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DimensionServiceImpl.java#L378-L570) ｜ [MetricController.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/rest/MetricController.java#L102-L107) → [MetricServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/MetricServiceImpl.java#L589-L895) ｜ [ModelController.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/rest/ModelController.java#L45-L50) → [ModelServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/ModelServiceImpl.java#L104-L192) ｜ [DataSetController.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/rest/DataSetController.java#L34-L40) → [DataSetServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DataSetServiceImpl.java#L70-L236)
- **统一生成引擎**：[AliasGenerateHelper.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/AliasGenerateHelper.java#L37-L600) → `PromptRegistry`（v2 模板）→ `ModelProvider.getChatModel()`
- **前端统一交互与同步**：[useManualCorrectionGenerate.ts](../webapp/packages/supersonic-fe/src/pages/SemanticModel/components/useManualCorrectionGenerate.ts) ｜ [datasetDescriptionSync.ts](../webapp/packages/supersonic-fe/src/pages/SemanticModel/View/components/datasetDescriptionSync.ts)

**提示词契约注册表**：[PromptRegistryContractTest.java](../common/src/test/java/com/tencent/supersonic/common/prompt/PromptRegistryContractTest.java#L42-L50)（4 类模板 × 3 套 Profile = 12 份 `revision: 2` 模板）

---

## 1. 目标与范围

- **目标**：为语义建模全链路中的 **维度（Dimension）、指标（Metric）、模型（Model）、数据集（DataSet）** 四类核心资产提供统一、高准确度、低幻觉、可观测的 LLM 智能描述生成能力，并通过 **人工修正锁（Manual Correction Lock）** 与 **跨层过期提醒（方案 A）** 在自动化效率与人工口径治理之间取得安全平衡，最终向上游语义治理和下游 ChatBI 自然语言问答提供高信噪比的元数据底座。
- **包含的 API 入口**（统一前缀 `/api/semantic`）：
  - `POST /api/semantic/dimension/mockDimensionDescription`：维度业务描述智能填充（入参 `DimensionReq`）。
  - `POST /api/semantic/metric/mockMetricDescription`：指标业务口径智能填充（入参 `MetricReq`）。
  - `POST /api/semantic/model/mockModelDescription`：模型业务描述智能填充（入参 `ModelDescReq`）。
  - `POST /api/semantic/dataSet/mockDataSetDescription`：数据集业务描述智能填充（入参 `DataSetDescMockReq`）。
- **包含的前端入口**：
  - 维度详情页 / 弹窗：[DimensionInfoForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/components/DimensionInfoForm.tsx)、[DimensionInfoModal.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/components/DimensionInfoModal.tsx)。
  - 指标详情页 / 创建弹窗：[Metric/components/MetricInfoCreateForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/Metric/components/MetricInfoCreateForm.tsx)、[components/MetricInfoCreateForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/components/MetricInfoCreateForm.tsx)。
  - 模型基本信息页：[ModelBasicForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/Datasource/components/ModelBasicForm.tsx)。
  - 数据集详情页 / 编辑弹窗：[DatasetCreateForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/View/components/DatasetCreateForm.tsx)、[ViewCreateFormModal.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/View/components/ViewCreateFormModal.tsx)、[Detail.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/View/components/Detail.tsx)。
- **不包含**：独立维度值别名生成（`VALUE_ALIAS`）、批量自动建表（`BUILD_DATA_MODEL`）、以及问答侧的 SQL 解析与解读执行（见 [agent-q&a-pipeline.md](./agent-q&a-pipeline.md)）。
- **已整合取代**：原黑盒接口 `/api/semantic/model/smartSave`（`MODEL_SMART_SAVE`）已彻底移除，由 **新建/编辑模型「AI 智能补全向导」**（`POST /api/semantic/model/smartFillFields` + `MODEL_FIELD_NAME` + v2 维指/模型描述引擎）全面取代。

---

## 2. 术语表与核心配置注册表

### 2.1 领域术语

| 术语 | 定义 |
| --- | --- |
| **语义描述金字塔（Semantic Description Pyramid）** | 四类描述在建模与问答中的层级组织：底层以物理表与字段为事实依据，中间由 **维度/指标** 与 **模型** 双向互为上下文并汇聚，顶层由 **数据集** 跨模型收敛对外暴露业务边界。 |
| **结构化元数据 JSON（`{{metadata}}`）** | 四类 v2 模板统一的唯一必填业务变量，由 `AliasGenerateHelper` 使用 `JSON.toJSONString(...)` 序列化，彻底消除 v1 伪 JSON 单引号拼接注入与空字段噪音。 |
| **人工修正锁（`manualDescription`）** | 存储在实体扩展字段（`ext.manualDescription` 或 `dataSetDetail.ext.manualDescription`）中的布尔保护标记。锁定后前端禁用智能填充并在异步回调二次校验防覆盖；模型「AI 智能补全向导」（`smartFillFields`）与 `updateModel` 同步已有维指时同样校验 `ManualCorrectionKeys.DESCRIPTION` / `ALIAS`，严禁覆盖人工口径。 |
| **模型描述快照（`descModelSnapshots`）** | 方案 A 引入的跨层同步基线，存储在 `dataSetDetail.ext.descModelSnapshots`（`Record<modelId, trimmedModelDescription>`），用于精确检测数据集所关联模型的描述是否发生变化。 |
| **在线字段优先级裁剪（Priority Capping）** | 面向宽表模型/数据集的 Token 预算保护机制：在截断至上限（`40`）之前，按 **时间维度（`time`/`partition_time`）→ 有业务描述的字段 → 其余字段** 稳定排序并去重，同时透出 `totalDimensions` / `totalMetrics` / `totalMeasures` 全量计数。 |
| **纯文本清洗（`cleanPlainDescription`）** | 对 LLM 原始返回执行的确定性后处理：去除首尾空白、剥离中英文引导前缀（如 `指标业务口径：`、`维度描述：`、`Model Description:`）、剥离 Markdown 代码围栏（```` ``` ````）以及整段对称包裹引号。 |
| **Prompt Profile（多语言套件）** | `PromptRegistry` 支持 `default`、`zh-cn`、`en-us` 三套内置模板，并可通过 `PromptRegistryContractTest` 保证 4 类模板在全部 Profile 下契约一致；`formatCustomPromptRule` 根据当前生效 Profile 自动适配中英文补充规则前缀。 |

### 2.2 四类智能描述全景注册表

| Prompt ID | 修订版 | REST 接口与入参 DTO | 后端 Service & Helper 入口 | 核心元数据依据（事实来源） | 输出字数 / 风格约束 | 前端调用入口 |
| --- | --- | --- | --- | --- | --- | --- |
| `DIMENSION_DESC` | `v2` | `POST /dimension/mockDimensionDescription`<br/>`DimensionReq` | `DimensionServiceImpl.mockDimensionDescription`<br/>→ `AliasGenerateHelper.generateDimensionDescription(DimensionDescContext)` | 维度名/英文名/别名、**所属模型上下文**（名称/描述/物理表名）、`type`、`semanticType`、`expr`、`dataType`、时间格式与粒度（`timeFormat`/`timeGranularity`/`isPrimaryTime`）、取值映射样例（`dimValueMaps` ≤10）、默认值（≤10）、语义化敏感度（`LOW/MID/HIGH`）、`isTag`、`currentDesc` | 中文 30–140 字<br/>英文 25–90 词<br/>仅 `MID/HIGH` 提示敏感度 | [DimensionInfoForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/components/DimensionInfoForm.tsx)<br/>[DimensionInfoModal.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/components/DimensionInfoModal.tsx) |
| `METRIC_DESC` | `v2` | `POST /metric/mockMetricDescription`<br/>`MetricReq` | `MetricServiceImpl.mockMetricDescription`<br/>→ `AliasGenerateHelper.generateMetricDescription(MetricDescContext)` | 指标名/英文名/别名、**所属模型上下文**、指标类型（`ATOMIC/DERIVED`）与定义方式（`MEASURE/METRIC/FIELD`）、`expr`、`filterSql`、引用度量（`agg`/`unit`/`expr`/`constraint`/`description`）或引用子指标（名称+口径）或字段（含 `dataType`）、`dataFormatType`/`dataFormat`、`classifications`、语义化敏感度、`isTag`、`currentDesc` | 中文 40–180 字<br/>英文 30–110 词<br/>未给公式时禁止臆测聚合/去重规则 | [Metric/components/MetricInfoCreateForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/Metric/components/MetricInfoCreateForm.tsx)<br/>[components/MetricInfoCreateForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/components/MetricInfoCreateForm.tsx) |
| `MODEL_DESC` | `v2` | `POST /model/mockModelDescription`<br/>`ModelDescReq` | `ModelServiceImpl.mockModelDescription`<br/>→ `AliasGenerateHelper.generateModelDescription(ModelDescReq)` | 模型名/英文名、物理表名（`tableQuery`）、主外键标识（`identifiers`，`primary` 优先）、模型下**在线维度**（含时间类型与描述）、**在线指标**（含口径）、**未发布度量**（过滤 `isCreateMetric=1` 避免已下线指标回流）、`currentDesc` | 中文 60–200 字<br/>英文 40–120 词<br/>强调业务主题、实体/事实粒度与数据边界 | [ModelBasicForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/Datasource/components/ModelBasicForm.tsx) |
| `DATASET_DESC` | `v2` | `POST /dataSet/mockDataSetDescription`<br/>`DataSetDescMockReq` | `DataSetServiceImpl.mockDataSetDescription`<br/>→ `AliasGenerateHelper.generateDataSetDescription(...)` | 数据集名/英文名、关联的**模型列表**（名称+描述）、数据集选中的**在线维度**（支持 `includesAll=true` 自动展开与显式 ID 合并去重）、**在线指标**（含口径）、兼容兜底 `dimensionNames`/`metricNames`、`currentDesc` | 中文 80–200 字<br/>英文 50–130 词<br/>面向 ChatBI 数据集路由与问答边界判定 | [DatasetCreateForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/View/components/DatasetCreateForm.tsx) |

### 2.3 核心常量、扩展键与模板文件路径

| 名称 / 键名 | 值 / 路径 | 作用与归属 |
| --- | --- | --- |
| `MAX_DATASET_DESC_FIELDS` | `40` | 模型描述与数据集描述中各类列表（模型/标识/维度/指标/未发布度量）的序列化截断上限（[AliasGenerateHelper.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/AliasGenerateHelper.java#L58)）。 |
| `MAX_METRIC_REF_ITEMS` | `20` | 指标描述中引用度量、子指标、字段的序列化上限（[AliasGenerateHelper.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/AliasGenerateHelper.java#L60)）。 |
| `MAX_DIM_VALUE_EXAMPLES` | `10` | 维度描述中 `dimValueMaps` 与 `defaultValues` 抽样上限（[AliasGenerateHelper.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/AliasGenerateHelper.java#L59)）。 |
| `ext.manualDescription` | `boolean` | 人工修正锁键（前端 `MANUAL_CORRECTION_KEYS.description`、后端 `ManualCorrectionKeys.DESCRIPTION`）；数据集位于 `dataSetDetail.ext.manualDescription`，其余三类位于 `ext.manualDescription`。 |
| `dataSetDetail.ext.descModelSnapshots` | `Record<string, string>` | 数据集保存或确认同步时记录的 `{ modelId -> trimmed(model.description) }` 快照基线（[datasetDescriptionSync.ts](../webapp/packages/supersonic-fe/src/pages/SemanticModel/View/components/datasetDescriptionSync.ts#L3)）。 |
| `ext.prompt` / `req.prompt` | `string` | 可选自定义补充提示词（维度/指标通过 `ext.prompt`，模型/数据集通过独立 `prompt` 字段传入；均渲染为规则 #7，空值不占位）。 |
| `ext.time_format` | `string` | 时间维度（`time` / `partition_time`）在数据库中的日期格式字符串，供 `DIMENSION_DESC` 消费。 |
| 12 份内置 Prompt 模板 | `common/src/main/resources/prompts/{default,profiles/zh-cn,profiles/en-us}/headless/{dimension_desc,metric_desc,model_desc,dataset_desc}.md` | 统一契约：`revision: 2`、`required: [metadata]`、`optional: [customPrompt]`、`outputContract.type: PLAIN_TEXT`。 |

---

## 3. 四类描述的逻辑关系与业务联系

### 3.1 语义金字塔与双向依赖拓扑

四类描述并非彼此孤立的文本生成功能，而是构成 **“物理事实支撑 → 双向语境增强 → 自底向上聚合 → 问答链路消费”** 的闭环体系：

```mermaid
flowchart TB
    PHY["底层物理事实: ModelDetail\ntableQuery 物理表 / fields 字段与类型 / identifiers 主外键 / measures 原始度量与聚合"]

    subgraph L1["L1 原子与派生语义层"]
        DIM["维度描述 DIMENSION_DESC\n字段 expr / 类型 / 时间粒度 / 值映射样例 / 敏感度"]
        MET_A["基础指标口径 METRIC_DESC\nMEASURE 或 FIELD 表达式 / 聚合 agg / 过滤 filterSql / 单位与格式"]
        MET_D["派生指标口径 METRIC_DESC\nMETRIC 公式 expr / 引用子指标名称与口径"]
        MET_A -- "子指标名称与口径注入\nresolveReferencedMetrics" --> MET_D
    end

    subgraph L2["L2 业务模型聚合层"]
        MOD["模型描述 MODEL_DESC\n业务主题 / 实体或事实粒度 / 在线维指与未发布度量覆盖边界"]
    end

    subgraph L3["L3 面向问答的主题组装层"]
        DS["数据集描述 DATASET_DESC\n跨模型业务主题 / 已选维度指标视角 / 问答数据边界"]
        SYNC["方案 A 过期检测与同步\ndataSetDetail.ext.descModelSnapshots\n过期提醒 + 一键重生成 / 忽略确认"]
    end

    subgraph L4["下游 ChatBI 问答链路消费"]
        Q_ROUTE["QueryPlanner 意图覆盖判定\nAgentDataSetMapper 数据集路由\nAgentCapabilityContextBuilder 能力介绍"]
        Q_SQL["LLMSqlParser / S2SQLCorrector\nQUERY_CLARIFICATION 口径消歧\nSchema COMMENT 语义理解"]
    end

    PHY -- "字段类型 / 日期格式" --> DIM
    PHY -- "度量 agg/unit/expr / 字段类型" --> MET_A
    PHY -- "tableName / identifiers / 未发布 measures" --> MOD

    MOD -. "提供所属模型上下文\nname / tableName / description" .-> DIM
    MOD -. "提供所属模型上下文\nname / tableName / description" .-> MET_A
    MOD -. "提供所属模型上下文" .-> MET_D

    DIM -- "在线维度与描述汇聚" --> MOD
    MET_A -- "在线指标与口径汇聚" --> MOD
    MET_D -- "在线指标与口径汇聚" --> MOD

    MOD -- "关联模型名称与描述" --> DS
    DIM -- "已选在线维度与描述" --> DS
    MET_A -- "已选在线指标与口径" --> DS
    MET_D -- "已选在线指标与口径" --> DS

    MOD -. "变更触发快照差异检测\n不自动覆写" .-> SYNC
    SYNC -- "用户确认后触发重生成" --> DS

    DS --> Q_ROUTE
    DIM --> Q_SQL
    MET_A --> Q_SQL
    MET_D --> Q_SQL
```

### 3.2 四类描述的业务定位与差异矩阵

| 对比维度 | 维度描述（`DIMENSION_DESC`） | 指标口径（`METRIC_DESC`） | 模型描述（`MODEL_DESC`） | 数据集描述（`DATASET_DESC`） |
| --- | --- | --- | --- | --- |
| **抽象粒度** | 单字段 / 派生维度属性级 | 单指标度量 / 复合公式级 | 单物理表或逻辑 SQL 的业务实体/事实表级 | 单模型或多模型裁剪拼装后的问答主题级 |
| **核心回答的问题** | “这个筛选/分组维度代表什么？取值长什么样？时间粒度与敏感度如何？” | “这个数怎么算出来的？聚合/过滤/单位/格式口径是什么？用来监控什么？” | “这张模型表记录什么实体或事实？主键粒度是什么？包含哪些维指与度量？” | “这个数据集面向什么业务场景？能回答哪类自然语言问题？覆盖哪些核心维指？” |
| **核心防幻觉焦点** | 禁编造未出现的枚举值、时间格式或错误敏感度注意事项 | 禁编造未提供的聚合方式（如 `SUM` vs `COUNT DISTINCT`）、过滤条件与周期 | 禁编造未出现的字段或已下线指标（通过 `isCreateMetric=1` 隔离） | 禁编造未勾选的维指，仅总结**已选在线字段**构成的数据边界 |
| **在语义链路中的上下游角色** | 接收 `Model` 上下文；向上喂给 `Model` 与 `DataSet` | 接收 `Model` 与子指标上下文；向上喂给 `Model` 与 `DataSet` | 向下为 `Dimension/Metric` 提供业务主体锚点；向上为 `DataSet` 提供模型主题并驱动方案 A 过期检测 | 语义层最高聚合面，承接多模型收敛并直接面向 `Agent` 暴露 |
| **在 ChatBI 中的直接消费点** | 注入 Schema `COMMENT`，指导 `WHERE` 过滤、`GROUP BY` 分组与时间条件拼接 | 注入 Schema `COMMENT`，指导指标选列、聚合校验与 `QUERY_CLARIFICATION` 口径消歧 | 语义治理、建模理解与跨模型数据集编排参考 | 直接驱动 `AgentDataSetMapper` 路由召回、`QueryPlanner` 覆盖判定/拆解与 `SMALL_TALK` 能力介绍 |

### 3.3 跨层联动与保护策略（非自动级联 + 方案 A）

1. **为什么严禁“上游更新 → 自动静默覆写下游描述”？**
   - **保护人工资产**：业务人员在模型或数据集层常人工补充口径说明、业务场景与数据边界，静默级联会覆盖人工成果，与 `manualDescription` 人工修正锁理念冲突。
   - **防止级联幻觉与不可控成本**：单次修改一个字段或模型描述，若触发多模型/多数据集批量 LLM 重写，会带来不可控延迟、Token 消耗与未审阅文本直接上线污染 ChatBI 路由的风险。
   - **生命周期差异**：一个模型可能被多个定位不同的数据集按不同字段子集引用，模型描述更新并不必然意味着所有下游数据集描述都要改变。
2. **分级联动评估矩阵（为什么两跳不能一刀切）**：

| 联动方向 | 是否自动覆写 | 是否需要过期提醒（弱联动） | 决策依据 |
| :--- | :---: | :---: | :--- |
| **`MODEL_DESC → DATASET_DESC`** | 否 | **强需要（已落地方案 A）** | 1. 变更频率低（1 个数据集通常关联 1–5 个模型），提醒信噪比高；<br>2. `DATASET_DESC` 直接决定 ChatBI 的数据集路由与意图覆盖判定，过期会导致错路由；<br>3. 改模型与配数据集常跨页面/跨角色，存在信息盲区。 |
| **`DIMENSION/METRIC_DESC → MODEL_DESC`** | 否 | **不做逐字段描述联动**（仅后续按需做结构级弱提示） | 1. **防告警疲劳**：宽表模型常有 20–50 个维指，逐个润色描述即弹窗会令用户麻木；<br>2. **抽象层级差异**：`MODEL_DESC` 是 60–200 字宏观摘要，单字段口径微调通常不改变模型主题；<br>3. **问答消费直达**：Text2SQL 直接消费 `Dimension/Metric.description`（Schema `COMMENT`），不靠 `MODEL_DESC` 转述单字段细节。 |
| **`DIMENSION/METRIC_DESC → DATASET_DESC`** | 否 | **不需要** | 跨两层穿透噪声更大；仅在数据集增删关联模型或增删勾选字段时，在当前页顺手重生成即可。 |
| **反向：`MODEL_DESC → DIMENSION/METRIC`** | 否 | **不需要** | 模型描述仅提供背景语境，润色模型描述不应使下层全部维指标记过期。 |

3. **四层间的推荐治理顺序与实际联动机制**：
   - **推荐建模顺序**：先完善 **模型基本信息 / 物理表字段** → 再智能填充 **维度描述 & 指标口径**（此时已有模型表与公式依据）→ 再智能填充 **模型描述**（吸收全部在线维指描述）→ 最后智能填充 **数据集描述**（吸收关联模型描述与已选维指描述）。
   - **已落地的跨层受控同步（`Model → DataSet` 方案 A）**：当任一已关联模型的 `description` 发生变更（或数据集新增关联了带非空描述的模型），数据集详情页弹出黄色提醒条，列出发生变更的模型名称：
     - 未锁定时提供 **「立即重新生成」**（复用 `mockDataSetDescription` 一键重生成并刷新本地基线）与 **「忽略提醒」**；
     - 已锁定时隐藏重生成按钮，提示用户按需核对或解锁，提供 **「已知晓」**；
     - 仅在用户点击保存且已改动描述或已确认同步时，才将最新快照持久化到 `dataSetDetail.ext.descModelSnapshots`。

---

## 4. 领域实体与核心不变量（Invariants）

| 实体 / 组件 | 关键字段 | 约束 / 不变量（修改代码时不可违背） |
| --- | --- | --- |
| `DimensionDescContext` | `name`, `bizName`, `modelName/tableName/modelDescription`, `type`, `semanticType`, `expr`, `dataType`, `timeFormat`, `typeParams`, `sensitiveLevel`, `dimValueMaps`, `defaultValues` | - `name` 与 `bizName` 不可同时为空，否则在 Service 入口抛 `InvalidArgumentException`。<br>- `sensitiveLevel`（`0/1/2`）序列化进 JSON 前**必须**经 `formatSensitiveLevel` 转为语义字符串 `LOW / MID / HIGH`，严禁直接喂给 LLM 裸整数。<br>- `timeFormat`、`timeGranularity`、`isPrimaryTime` **仅在 `time` / `partition_time` 维度时**输出；非时间维度不得透出模型 `Dimension` 默认构造的 `dateFormat="yyyy-MM-dd"`。<br>- 时间维度若 `semanticType` 仍为默认值 `"CATEGORY"`，序列化时自动省略；已有维度在局部请求下若库中 `semanticType` 为非默认（如 `ID`/`DATE`），**禁止**被 `DimensionReq` 默认值 `"CATEGORY"` 覆盖。 |
| `MetricDescContext` | `name`, `bizName`, `model*`, `metricType`, `defineType`, `expr`, `filterSql`, `measures`, `referencedMetrics`, `fields`, `dataFormatType/dataFormat`, `classifications`, `sensitiveLevel`, `isTag` | - `MetricController.mockMetricDescription` 必须使用 `MetricReq`（而非父类 `MetricBaseReq`）接参，保证三类定义参数完整反序列化。<br>- 仅当对应定义参数实际非空（`expr`、`filterSql` 或引用列表至少一项非空）时，才写入 `defineType` 与 `metricType`；前端新建第 1 步发送空 `{ expr: "", measures: [] }` 时**严禁**伪造 `defineType="MEASURE"` 或 `metricType="ATOMIC"`。<br>- 同定义方式下前端编辑态缺失 `filterSql` 时，自动兜底保留库中 `filterSql`。<br>- 编辑态显式传 `name`/`bizName` 且 `isTag=0` 时，必须尊重用户关闭标签开关，不得被库中 `isTag=1` 覆写。 |
| `ModelDescReq` | `modelId`, `name`, `bizName`, `tableName`, `identifiers`, `dimensions`, `metrics`, `measures`, `description`, `prompt` | - 仅聚合模型下 `StatusEnum.ONLINE` 的维度与指标；原始 `measures` 必须过滤 `isCreateMetric == 1`（已发布为指标的度量由指标表统一控制上下线，**严禁**已下线指标借由 `measures` 回流）。<br>- 维度、指标、标识、未发布度量四者均为空时直接抛 `InvalidArgumentException`，禁止空上下文调用 LLM。 |
| `DataSetDescMockReq` | `name`, `bizName`, `dataSetDetail`, `dimensionNames`, `metricNames`, `description`, `prompt` | - `dataSetModelConfigs` 中仅纳入 `includesAll == true` 或勾选了至少一个维度/指标的模型；`includesAll == true` 直接拉取该模型全部在线维度/指标并复用结果，避免二次查库。<br>- 所有维度与指标查询必须过滤 `StatusEnum.ONLINE`。<br>- 关联模型集合优先取实际查出维指的 `modelId`，无可用维度且无可用指标时直接抛 `InvalidArgumentException`。 |
| `AliasGenerateHelper` | `PROMPT_*_DESC`, `MAX_*`, `LEADING_DESC_PREFIX_PATTERN` | - 四类方法均同时注入 v2 变量（`metadata`, `customPrompt`）与 v1 兼容旧变量，防止外部自定义 v1 覆盖模板失效。<br>- 所有 LLM 调用必须通过 `KeyPipelineLogUtils.timedCall(...)` 记录统一耗时与渲染后 Prompt 日志，返回文本必须经 `cleanPlainDescription(...)` 清洗。<br>- 去重规则以 `bizName`（忽略大小写）优先、`name` 兜底，冲突时优先保留有 `description` 的条目；截断前稳定排序：`time/partition_time` → 有描述字段 → 其余。 |
| `useManualCorrectionGenerate` | `form`, `lockPath`, `targetField`, `generate`, `onSuccess` | - **双向锁不变量**：发起请求前校验 `form.getFieldValue(lockPath)`，已锁定直接返回；异步响应返回后**二次校验** `lockPath`，若等待期间用户点击了锁定则仅提示“未覆盖”，不写表单、不触发 `onSuccess`。 |
| `datasetDescriptionSync` | `DATASET_DESC_MODEL_SNAPSHOTS_KEY`, `detectStaleModelDescriptions`, `resolveSnapshotsForSave` | - **空选择尊重不变量**：当 `activeModelConfigs` 为显式数组（含 `[]`）时，必须以其为准，不得回退到旧的 `datasetItem.dataSetDetail.dataSetModelConfigs`。<br>- **保活不变量**：已有数据集处于过期状态，用户仅保存其他无关字段（未改动描述且未确认忽略/重生成）时，`resolveSnapshotsForSave` **严禁**把过期模型写入最新快照（历史无快照数据集须为未变动模型写基线、缺省过期模型，避免保存刷新 `updatedAt` 后静默吞掉提醒）。<br>- **非竞态同步不变量**：`DatasetCreateForm` 通过 `ViewModelConfigTransfer.onConfigsChange` 同步关联配置，禁止在 `useEffect([activeKey, datasetItem])` 中读取尚未水合的 `configTableRef`。 |

---

## 5. 状态机

### 5.1 前端智能填充与人工修正锁状态机（`useManualCorrectionGenerate`）

| 当前状态 | 触发事件 | 前置校验 | 目标状态 / 动作 |
| --- | --- | --- | --- |
| `LOCKED`（`manualDescription=true`） | 点击「智能填充」 | 按钮 `disabled`，入口再检 `lockPath` | 保持 `LOCKED`，不发请求，不改写表单 |
| `UNLOCKED`（未填名称） | 点击「智能填充」 | `kind=='description' && !form.getFieldValue('name')` | 弹出 `requireName` 警告，保持 `UNLOCKED`，不发请求 |
| `UNLOCKED`（名称有效） | 点击「智能填充」 | 通过前置校验 | 进入 `LOADING`，调用后端 `mock*Description` |
| `LOADING` | 后端返回 `code==200 && !!data`，此时仍未锁定 | 二次检查 `!form.getFieldValue(lockPath)` | 写入 `targetField` → 执行 `onSuccess(data)`（如数据集刷新快照基线）→ 提示成功 → 回到 `UNLOCKED` |
| `LOADING` | 后端返回成功，但异步期间用户点击了「锁定」 | 二次检查 `form.getFieldValue(lockPath)==true` | **丢弃生成结果**，提示 `messages.locked`（未覆盖），不触发 `onSuccess` → 处于 `LOCKED` |
| `LOADING` | 后端返回非 `200` / 空文本 / 网络异常 | `else` 或 `catch` | 弹出服务端错误 `msg` 或 `generateFailed`，保留表单原值 → `finally` 结束 `LOADING` |

### 5.2 数据集关联模型描述过期检测与保存状态机（方案 A）

| 数据集基线状态 | 当前场景 | `detectStaleModelDescriptions` 结果 | UI 展示 | 保存时 `resolveSnapshotsForSave` 动作 |
| --- | --- | --- | --- | --- |
| 新建数据集（无 `id`） | 任意 | `isStale=false` (`none`) | 不展示过期提醒 | 写入当前全部有效关联模型的最新快照 |
| 已有数据集（有 `descModelSnapshots`） | 关联模型描述均与快照一致 | `isStale=false` (`none`) | 不展示过期提醒 | 写入当前全部有效关联模型的最新快照 |
| 已有数据集（有 `descModelSnapshots`） | 任一已选模型描述与快照不同，或新增关联了非空描述模型 | `isStale=true` (`snapshot_diff`) | 展示 warning Alert，列出变更模型名 +「立即重新生成」（未锁时）+「忽略提醒/已知晓」 | 若修改了描述或已点击确认/重生成 → 写入最新快照；若仅保存无关字段 → 按当前 `activeModelIds` 裁剪保留旧快照（维持过期态，不吞提醒） |
| 历史数据集（无 `descModelSnapshots`） | 存在已选模型 `description` 非空且 `model.updatedAt > dataset.updatedAt` | `isStale=true` (`timestamp_fallback`) | 展示 warning Alert | 若修改了描述或已点击确认/重生成 → 写入全量最新快照；若仅保存无关字段 → **仅为未变动模型写基线、缺省过期模型**，使保存后转为 `snapshot_diff` 继续保活提醒 |
| 任意已有数据集 | 先忽略模型 A，又新增未确认的模型 B（描述非空）后直接保存 | `isStale=true` (`snapshot_diff`，仅含模型 B) | Alert 仅提示模型 B | 保留模型 A 已确认基线、缺省模型 B，并裁剪已移除模型键；刷新后仅模型 B 继续提醒 |
| 任意已有数据集 | 用户在「关联信息」清空全部关联模型（`activeModelConfigs=[]`） | `isStale=false` (`none`) | Alert 立即消失 | 写入空快照 `{}` |

---

## 6. 核心业务规则（Business Rules）

### A. 入口校验与请求/库值合并规则

| 规则 ID | 条件 | 动作 | 例外 | 优先级 |
| --- | --- | --- | --- | --- |
| **BR-001** | 四类接口收到空请求体或缺失必填锚点 | `Dimension`/`Metric`：`name` 与 `bizName` 均为空抛 `InvalidArgumentException`；`Model`：`modelId` 为空或回填后 `name` 为空抛异常；`DataSet`：`name` 为空抛异常。 | `Dimension`/`Metric` 传入已有 `id` 时先尝试按库中记录回填 `name`/`bizName` 后再校验 | 极高 |
| **BR-002** | `Dimension`/`Metric` 请求携带已有 `id` | 尝试按 `id` 查库回填未传字段；**请求中的当前编辑值优先于库值**（如用户清空 `description` 为 `""`，因 `"" != null` 尊重清空，不复活旧描述）。 | `DimensionReq.semanticType` 在前端隐藏不可编辑，若库中为非默认 `ID`/`DATE` 且请求为默认 `"CATEGORY"` 时保留库值 | 高 |
| **BR-003** | 请求 `ext` 中存在 `{"prompt": null}` 或纯空白 | `extractCustomPrompt` / `extractExtString` 判 `val == null` 直接返回 `null`，禁止 `String.valueOf(null)` 将字面量 `"null"` 拼入 Prompt。 | 无 | 极高 |

### B. 指标与维度上下文补齐规则

| 规则 ID | 条件 | 动作 | 例外 | 优先级 |
| --- | --- | --- | --- | --- |
| **BR-004** | `mockMetricDescription` 解析定义参数 | ① 仅当活动 `defineType` 对应的参数对象包含非空 `expr`/`filterSql` 或非空引用列表时，才输出 `defineType` 与 `metricType`；② `MEASURE` 匹配模型 `ModelDetail.measures` 补齐 `agg`/`unit`/`expr`/`description`；③ `METRIC` 查同模型指标（未命中时按子指标 `id` 单查兜底）补齐子指标名称与口径；④ `FIELD` 匹配模型 `fields` 补齐 `dataType`。 | 请求未传任何定义参数对象且存在库中记录时，完整回退库中定义 | 极高 |
| **BR-005** | `mockDimensionDescription` 补齐模型与字段属性 | 根据 `modelId` 查模型上下文（`name`/`bizName`/`tableName`/`description`）；匹配 `ModelDetail.dimensions` 回填缺失的 `type`、`dataType`（跳过 `DataTypeEnums.UNKNOWN`），仅对 `time`/`partition_time` 回填 `timeFormat` 与 `typeParams`；再按 `ModelDetail.fields` 兜底 `dataType`。 | 查模型异常时记 `warn` 日志并降级继续，不阻断生成 | 高 |
| **BR-006** | 敏感度与枚举值映射序列化 | `sensitiveLevel` 经 `formatSensitiveLevel` 映射为 `LOW/MID/HIGH`；`dimValueMaps` 与 `defaultValues` 分别截断至最多 `MAX_DIM_VALUE_EXAMPLES (10)` 条。 | 未知数值透传字符串，为 `null` 时省略该键 | 高 |

### C. 模型与数据集在线字段聚合与截断规则

| 规则 ID | 条件 | 动作 | 例外 | 优先级 |
| --- | --- | --- | --- | --- |
| **BR-007** | `mockModelDescription` 聚合模型元数据 | 从 `ModelDO` 补充 `name`/`bizName`/`tableQuery`/`identifiers`/`measures`；仅查 `StatusEnum.ONLINE` 的维度与指标；原始 `measures` 剔除 `isCreateMetric == 1` 且与已发布指标同 `bizName`/`name` 的项；若在线维指、标识、未发布度量均为空，抛 `InvalidArgumentException`。 | `identifiers` 中 `type == "primary"` 优先排在 `foreign` 之前 | 极高 |
| **BR-008** | `mockDataSetDescription` 解析多模型配置 | 遍历 `dataSetModelConfigs`：`includesAll=true` 直接拉取该模型全部在线维度/指标并记录 `fetchedIds`；否则收集显式 ID 减去已拉取 ID 后批量查询在线字段；再以实际有效模型 ID 批量拉取 `ModelResp` 获取模型名称与描述；最后兼容补充 `dimensionNames`/`metricNames`。 | 最终维度与指标皆为空时抛 `InvalidArgumentException` | 极高 |
| **BR-009** | 宽表字段去重与截断（`Model` / `DataSet`） | 先按 `bizName`（不区分大小写，缺失回退 `name`）去重且优先保留带 `description` 的项；再按 **时间维度 → 有描述字段 → 其余** 稳定排序；截断至 `MAX_DATASET_DESC_FIELDS (40)`，超限时写入 `totalDimensions` / `totalMetrics` / `totalMeasures`。 | 字段数 ≤40 时不输出 `total*` 键 | 高 |

### D. Prompt v2 渲染、调用与输出清洗规则

| 规则 ID | 条件 | 动作 | 例外 | 优先级 |
| --- | --- | --- | --- | --- |
| **BR-010** | 渲染四类 Prompt 模板 | 统一通过 `PromptRegistry.getInstance().render(PROMPT_*_DESC, variable)` 渲染；`metadata` 为标准 JSON 字符串；`customPrompt` 经 `formatCustomPromptRule` 仅在非空时追加 `\n7. 补充要求：...` / `\n7. Additional requirement: ...`，为空时返回 `""` 不产生断裂编号。 | 同时注入 v1 兼容旧变量，防止外部覆盖模板报缺参 | 极高 |
| **BR-011** | 调用 LLM 与结果清洗 | 统一使用 `KeyPipelineLogUtils.timedCall(...)` 调用 `getChatCompletion(prompt)`；输出经 `cleanPlainDescription` 剥离引导前缀、Markdown 代码块围栏及整段包裹引号；若清洗后仍为空，Service 抛 `CommonException` 给出可行动错误提示。 | 句内多组引号（如 `“歌手”与“专辑”`）不得误删首尾引号 | 极高 |

### E. 前端传参、防覆盖与跨层提醒规则

| 规则 ID | 条件 | 动作 | 例外 | 优先级 |
| --- | --- | --- | --- | --- |
| **BR-012** | 四个实体表单构造智能填充请求 | 统一将 `modelId` 置于对象展开之后防被 `undefined` 覆盖；`ext` 采用深合并 `{ ...(item?.ext || {}), ...(fieldsValue.ext || {}) }`；指标表单同步传入实时 `activeDefineType` 与合并了历史 `filterSql` 的 `exprTypeParamsState`；维度表单传入归一化 `type` 与最新 `dimValueMaps`。 | 数据集表单实时读取 `configTableRef.current.getViewModelConfigs()` 构造 `dataSetModelConfigs` | 极高 |
| **BR-013** | 数据集详情页与弹窗保存（方案 A） | `DatasetCreateForm` 与 `ViewCreateFormModal` 保存时统一合并保留既有 `dataSetDetail.ext` 并调用 `resolveSnapshotsForSave` 计算 `descModelSnapshots`；`Detail.tsx` 通过 `onSubmit` 触发 `queryDetailData(detailId)` 刷新服务端最新详情，防止连续二次保存复用旧 `datasetItem`。 | 仅点击「忽略提醒」未保存时，不写数据库，刷新页面后提醒恢复 | 极高 |

---

## 7. 端到端主流程

```mermaid
flowchart TB
    U["用户点击「智能填充」或数据集「立即重新生成」"] --> LOCK1{"useManualCorrectionGenerate\n前置检查: lockPath 已锁定?"}
    LOCK1 -- 是 --> STOP1["直接返回 不发请求"]
    LOCK1 -- 否 --> NAMECHK{"名称字段非空?"}
    NAMECHK -- 否 --> WARN1["提示 requireName 警告并终止"]
    NAMECHK -- 是 --> PAYLOAD["前端组装实时编辑载荷\n深合并 ext / 补齐 modelId\n指标附带 defineType 与实时 exprTypeParams\n维度附带归一化 type 与 dimValueMaps\n数据集附带实时 dataSetModelConfigs"]

    PAYLOAD --> API["POST /api/semantic/{type}/mock*Description"]
    API --> SVC_VAL["Service 入口校验\n必要时按 id 查库回填缺失字段\n校验必填名称与非空字段集合"]
    SVC_VAL -- 校验不通过 --> ERR_ARG["抛 InvalidArgumentException"]

    SVC_VAL -- 通过 --> ENRICH["上下文与关联元数据补齐\nDimension/Metric: 查所属 ModelResp + 模型字段/度量/子指标\nModel: 查 ModelDO + 在线维度/指标 + 过滤未发布度量\nDataSet: 展开 includesAll + 批量查在线维指 + 查关联 ModelResp"]

    ENRICH --> HELPER["AliasGenerateHelper\n去重 / 优先级排序 / 截断\n敏感度语义化 LOW-MID-HIGH\n标准 JSON 序列化 metadata + formatCustomPromptRule"]
    HELPER --> PROMPT["PromptRegistry.render v2\n按活跃 Profile 选用 default / zh-cn / en-us"]
    PROMPT --> LLM["KeyPipelineLogUtils.timedCall\nModelProvider.getChatModel().generate"]
    LLM --> CLEAN["cleanPlainDescription\n剥离前缀 / 代码块围栏 / 对称包裹引号"]

    CLEAN --> EMPTYCHK{"清洗结果非空?"}
    EMPTYCHK -- 否 --> ERR_SYS["抛 CommonException 提示检查默认大模型配置"]
    EMPTYCHK -- 是 --> RESP["返回纯文本描述"]

    RESP --> LOCK2{"前端异步响应二次校验\n等待期间用户是否锁定?"}
    LOCK2 -- 已锁定 --> DROP["丢弃结果 提示「已锁定，未覆盖」\n不触发 onSuccess"]
    LOCK2 -- 未锁定 --> FILL["form.setFieldValue 填充描述\n触发 onSuccess\n数据集同步刷新 syncedSnapshots 隐藏过期 Alert"]
```

### 四类接口后端补齐差异对照

1. **维度（`DimensionServiceImpl.mockDimensionDescription`）**：`id` 查库兜底 → `modelId` 查 `ModelResp` → 从 `ModelDetail.dimensions` 与 `fields` 补齐 `type`/`dataType`/时间维度的 `timeFormat` 与 `typeParams` → 构造 `DimensionDescContext`。
2. **指标（`MetricServiceImpl.mockMetricDescription`）**：`id` 查库兜底 → `modelId` 查 `ModelResp` → 按有效 `MEASURE`/`METRIC`/`FIELD` 分别补齐度量详情、子指标口径或字段类型，并兜底同定义方式 `filterSql` → 构造 `MetricDescContext`。
3. **模型（`ModelServiceImpl.mockModelDescription`）**：`modelId` 查 `ModelDO` 补齐表名/主外键/原始度量 → 查模型下 `ONLINE` 维度与指标 → 校验非空字段集合 → 传入 `ModelDescReq` 由 Helper 过滤 `isCreateMetric=1` 并优先排序截断。
4. **数据集（`DataSetServiceImpl.mockDataSetDescription`）**：解析 `dataSetModelConfigs` 展开 `includesAll` 并合并显式 ID 查询 `ONLINE` 维指 → 反查关联 `ModelResp` → 补充兜底名称 → 校验非空 → 由 Helper 优先排序截断。

---

## 8. 异常、降级与补偿矩阵

| 异常 / 边界场景 | 系统确定性处理与补偿机制 | 代码位置 |
| --- | --- | --- |
| 请求体为 `null` 或 `name`/`bizName` 皆空 | 直接抛 `InvalidArgumentException` 返回明确中文提示，不触发 LLM 调用。 | [DimensionServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DimensionServiceImpl.java#L380-L402)、[MetricServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/MetricServiceImpl.java#L591-L612)、[ModelServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/ModelServiceImpl.java#L105-L146)、[DataSetServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DataSetServiceImpl.java#L71-L73) |
| 模型或数据集尚未配置任何可用在线字段 | 直接抛 `InvalidArgumentException` 引导用户先配置字段或关联模型，避免模型看名编造。 | [ModelServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/ModelServiceImpl.java#L158-L168)、[DataSetServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DataSetServiceImpl.java#L187-L189) |
| 辅助查库失败（查所属模型、已有记录、关联模型或 `includesAll` 展开抛异常） | 捕获并记录 `warn` 日志，**降级保留已有请求元数据继续生成**，不因非核心上下文查库异常阻断主流程。 | [DimensionServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DimensionServiceImpl.java#L387-L393)、[MetricServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/MetricServiceImpl.java#L625-L631)、[DataSetServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DataSetServiceImpl.java#L170-L180) |
| LLM 返回空字符串、超时或默认模型未配置 | Service 捕获并统一包装为 `CommonException(SYSTEM_ERROR, ...)` 透出可读错误信息；前端保留原表单内容并结束 loading。 | [MetricServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/MetricServiceImpl.java#L753-L768)、[DimensionServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DimensionServiceImpl.java#L516-L530) |
| LLM 输出包含前缀（如 `指标业务口径：`、`Business Definition:`）、Markdown 围栏或首尾引号 | `cleanPlainDescription` 依次剥离前置标题、围栏、二次前缀与对称包裹引号（保护句内多组引号不被误拆）。 | [AliasGenerateHelper.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/AliasGenerateHelper.java#L63-L65)、[L741-L763](../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/AliasGenerateHelper.java#L741-L763) |
| `ext` 中含 `{"prompt": null}` 或空白字符串 | `extractCustomPrompt` / `extractExtString` 安全返回 `null`，`formatCustomPromptRule` 返回 `""`，彻底杜绝 `"null"` 污染。 | [MetricServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/MetricServiceImpl.java#L807-L816)、[DimensionServiceImpl.java](../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DimensionServiceImpl.java#L533-L542) |
| 异步生成请求进行中，用户点击「人工锁定」 | `useManualCorrectionGenerate` 在响应回调处二次检查 `form.getFieldValue(lockPath)`，命中锁定则丢弃结果且不调用 `onSuccess`。 | [useManualCorrectionGenerate.ts](../webapp/packages/supersonic-fe/src/pages/SemanticModel/components/useManualCorrectionGenerate.ts#L79-L98) |
| 历史数据集缺少 `descModelSnapshots` 基线 | 自动降级比较 `model.updatedAt > dataset.updatedAt`（同时兼容日期字符串与数字时间戳）；仅保存其他字段时为未变动模型写基线、缺省过期模型，防止 `updatedAt` 刷新吞掉提醒。 | [datasetDescriptionSync.ts](../webapp/packages/supersonic-fe/src/pages/SemanticModel/View/components/datasetDescriptionSync.ts#L69-L78)、[L135-L199](../webapp/packages/supersonic-fe/src/pages/SemanticModel/View/components/datasetDescriptionSync.ts#L135-L199) |
| `SchemaItem.sensitiveLevel` 父类默认 `0`（已知 DTO 边界） | 裸接口仅传 `{id}` 且省略 `sensitiveLevel` 时 Jackson 默认为 `0(LOW)`；前端 4 个表单均将其设为必填并实时回传，页面交互不受影响。 | [SchemaItem.java](../headless/api/src/main/java/com/tencent/supersonic/headless/api/pojo/SchemaItem.java#L35) |

---

## 9. 核心决策伪代码

### 9.1 统一后端生成流水线（Service 上下文补齐 → Helper 渲染与清洗）

```text
function mockDescription(req, user):
    assert req != null
    saved = req.id != null ? loadSavedRecordSafely(req.id) : null
    name, bizName = coalesceNonBlank(req, saved)
    assert hasRequiredAnchor(name, bizName, req.modelId)

    // 1. 补齐上下游元数据上下文（查库异常记 warn 降级，不阻断）
    if type in [DIMENSION, METRIC]:
        modelResp = loadModelSafely(req.modelId ?? saved?.modelId)
        if type == METRIC:
            defineParams = resolveEffectiveDefineParams(req, saved)
            // 仅当 expr/filterSql/引用列表非空时才输出 defineType 与 metricType
            enrichMeasuresOrSubMetricsOrFields(defineParams, modelResp)
        else:
            backfillTypeDataTypeAndTimeParamsForTimeDimOnly(req, saved, modelResp)
    else if type == MODEL:
        backfillFromModelDO(req)  // tableName, identifiers, measures
        req.dimensions, req.metrics = queryOnlineFields(req.modelId)
        assert hasAnyOnlineFieldOrIdentifierOrUnpublishedMeasure(req)
    else if type == DATASET:
        dims, metrics, models = resolveOnlineItemsFromDataSetModelConfigs(req)
        assert not (dims.isEmpty() and metrics.isEmpty())

    // 2. AliasGenerateHelper 序列化与生成
    metadataJson = serializeCompactJson(context) // 去重、优先排序、截断、敏感度转 LOW/MID/HIGH
    vars = { metadata: metadataJson, customPrompt: formatCustomPromptRule(prompt), ...v1LegacyVars }
    rendered = PromptRegistry.getInstance().render(PROMPT_ID, vars)
    raw = KeyPipelineLogUtils.timedCall(log, opName, name ?? bizName, rendered, () -> chatModel.generate(rendered))
    cleaned = cleanPlainDescription(raw)

    if isBlank(cleaned):
        throw CommonException("大模型返回空内容，请检查系统默认大模型配置")
    return cleaned
```

### 9.2 数据集过期检测与保存快照裁决（方案 A）

```text
function detectStaleModelDescriptions(datasetItem, activeModelConfigs, modelList, currentSnapshots):
    if !datasetItem?.id or modelList.isEmpty():
        return { isStale: false, changedModels: [], reason: "none" }

    effectiveConfigs = isArray(activeModelConfigs)
        ? activeModelConfigs
        : datasetItem.dataSetDetail?.dataSetModelConfigs
    activeIds = getActiveAssociatedModelIds(effectiveConfigs) // includesAll || dims>0 || metrics>0
    if activeIds.isEmpty():
        return { isStale: false, changedModels: [], reason: "none" }

    if isPlainObject(currentSnapshots):
        changed = [m for id in activeIds where m = modelMap[id] and (
            (hasKey(currentSnapshots, id) and trim(currentSnapshots[id]) != trim(m.description))
            or (!hasKey(currentSnapshots, id) and trim(m.description) != "")
        )]
        return { isStale: !changed.isEmpty(), changedModels: changed, reason: changed ? "snapshot_diff" : "none" }

    // 历史无快照回退：比较 updatedAt
    dsTs = parseTimestamp(datasetItem.updatedAt)
    changed = [m for id in activeIds where m = modelMap[id] and trim(m.description) != ""
               and parseTimestamp(m.updatedAt) > dsTs]
    return { isStale: !changed.isEmpty(), changedModels: changed, reason: changed ? "timestamp_fallback" : "none" }

function resolveSnapshotsForSave(isCreate, descriptionChanged, staleResult, existingSnapshots, activeIds, modelList):
    if isCreate or descriptionChanged or !staleResult.isStale:
        return buildModelDescriptionSnapshots(activeIds, modelList)
    if isPlainObject(existingSnapshots):
        // 仅按当前关联模型裁剪保留未确认快照，既保留未确认差异又清理已移除模型键
        return pickKeys(existingSnapshots, activeIds)
    // 历史无快照过期数据保存无关字段：为未变动模型写基线，缺省过期模型保活提醒
    unchangedIds = activeIds - ids(staleResult.changedModels)
    return buildModelDescriptionSnapshots(unchangedIds, modelList)
```

---

## 10. 关键示例场景（验收与回归契约）

### 场景 1：派生指标与新建第 1 步空公式防伪造
- **Given**：模型 `7`（歌手内容模型，表 `dw_singer_content`）下存在子指标 `downloads`（口径“有效下载总数”）；用户新建派生指标 `dl_rate`。
- **When**：(a) 在第 1 步仅填名称尚未填公式时点智能填充；(b) 在第 2 步选择 `METRIC` 定义并填写 `expr="downloads / impressions"` 与引用子指标后点智能填充。
- **Then**：
  - (a) 后端识别定义参数为空，不输出 `defineType`/`metricType`，LLM 仅依据名称与所属模型客观阐述含义，不臆测聚合公式；
  - (b) 后端反查子指标完整口径，连同公式、`dataFormatType="percent"` 一并序列化为 JSON 喂给 `METRIC_DESC` v2，生成精准业务口径。

### 场景 2：时间分区维度与枚举值映射维度描述生成
- **Given**：歌手模型下存在时间维度 `imp_date`（`type=partition_time`，`ext.time_format="yyyy-MM-dd"`，`sensitiveLevel=0`）及枚举维度 `channel_type`（`expr="CASE WHEN ch = 1 THEN 'APP' ELSE 'WEB' END"`，`dimValueMaps=[1->APP]`，`semanticType="ID"`）。
- **When**：分别触发 `mockDimensionDescription`（含仅传 `{id, name}` 的局部请求）。
- **Then**：时间维度输出 `timeFormat`/`timeGranularity`/`isPrimaryTime`、过滤默认 `semanticType="CATEGORY"` 并将 `sensitiveLevel` 转为 `"LOW"`；枚举维度保留库中 `semanticType="ID"`、不透出模型默认 `dateFormat`、携带 `expr` 与抽样 `valueExamples`。

### 场景 3：宽表模型描述生成与已下线指标隔离
- **Given**：订单事实模型含 45 个维度（含 1 个排在末尾的 `partition_time` 维度与 1 个有描述的维度）、主外键标识、1 个已发布在线指标 `order_amount`、1 个已下线但 `isCreateMetric=1` 的度量 `offline_cost`、1 个未发布度量 `shipping_fee`（`isCreateMetric=0`）。
- **When**：调用 `POST /api/semantic/model/mockModelDescription`。
- **Then**：`primary` 标识排在首位；维度截断至 40 条前将时间维度与有描述维度排至前 2 位并附 `totalDimensions=45`；`measures` 仅保留未发布的 `shipping_fee`，`offline_cost` 不得回流。

### 场景 4：数据集多模型关联（`includesAll` + 显式勾选）与过期提醒方案 A
- **Given**：数据集已保存 `descModelSnapshots={"1": "旧歌手模型描述", "2": "专辑模型描述"}`；随后管理员将模型 `1` 的描述更新为“新版歌手与作品活跃模型”。
- **When**：
  1. 用户打开数据集详情页，在未改描述的情况下修改「责任人」并点击保存；
  2. 用户刷新页面后点击 Alert 上的「立即重新生成」并保存。
- **Then**：
  1. 首次打开立即展示仅含「歌手模型」的过期 Alert；仅保存责任人时 `resolveSnapshotsForSave` 保留旧快照，保存回刷后 Alert 仍存在，不会被静默吞掉；
  2. 点击「立即重新生成」写入新描述并更新 `syncedSnapshots`（Alert 立即消失），点击保存后最新快照落库，`Detail.tsx` 重新拉取最新详情。

### 场景 5：异步生成期间点击「人工修正锁」的竞态保护
- **Given**：用户点击「智能填充」后，在后端 LLM 响应返回前点击了「锁定」图标将 `manualDescription` 置为 `true`。
- **When**：后端请求 3 秒后成功返回新描述。
- **Then**：`useManualCorrectionGenerate` 二次校验发现 `lockPath` 已锁定，弹出“已锁定，未覆盖”提示，**不改写输入框原值，也不触发 `onSuccess` 更新快照基线**。

---

## 11. AI Coding 修改护栏清单（防逻辑矛盾 Checklist）

后续对语义层智能描述模块做任何扩展或修复时，**必须逐项核对以下铁律**：

1. **严禁手拼伪 JSON 到 Prompt 模板**：任何新增元数据字段必须先放入 `AliasGenerateHelper` 的 `Map<String, Object>` 经 `JSON.toJSONString(...)` 序列化进 `{{metadata}}`，禁止使用 `'key':'{{val}}'` 拼接，防止 SQL 表达式或描述中的单引号/换行注入。
2. **三套 Prompt Profile 必须同步维护并通过契约测试**：修改任意 `*_desc.md` 的变量契约或规则编号时，必须同步更新 `default`、`zh-cn`、`en-us` 三份文件，且保持 6 条编号规则以兼容 `formatCustomPromptRule`（`\n7. ...`），并运行 `PromptRegistryContractTest` 验证。
3. **保持 DTO 与外部自定义 v1 模板向后兼容**：`MetricController.mockMetricDescription` 必须保持 `MetricReq` 接参；`AliasGenerateHelper` 必须保留旧重载方法签名与 v1 兼容变量，避免破坏已有单测或外部覆盖模板。
4. **严守在线状态与已下线指标隔离**：模型与数据集聚合维度/指标时必须过滤 `StatusEnum.ONLINE`；模型原始 `measures` 必须排除 `isCreateMetric == 1`，禁止已下线指标借由原始度量回流至模型描述。
5. **严禁凭空伪造元数据默认值**：指标定义参数对象非空但内容全空时不得输出 `defineType`/`metricType`；`ext.prompt == null` 禁止 `String.valueOf(null)`；敏感度必须映射为 `LOW/MID/HIGH`；非时间维度不得透出 `timeFormat`。
6. **人工修正锁必须前端双检 + 后端不级联覆写**：所有描述填充入口统一复用 `useManualCorrectionGenerate` 并在锁定态禁止覆盖；严禁在上游模型/指标/维度保存接口中静默改写下游已保存描述。
7. **方案 A 快照状态机严禁静默吞提醒与首屏竞态**：任何保存数据集的入口（详情页与弹窗）都必须合并保留 `dataSetDetail.ext` 并经 `resolveSnapshotsForSave` 裁决快照；`DatasetCreateForm` 关联模型变更须通过 `ViewModelConfigTransfer.onConfigsChange` 同步，禁止在 `datasetItem` 刚变化时读取未水合的 `configTableRef`。
8. **统一可观测性与输出清洗**：新增或调整描述生成方法必须接入 `KeyPipelineLogUtils.timedCall(...)` 与 `AliasGenerateHelper.cleanPlainDescription(...)`，清洗结果为空时抛明确 `CommonException`。

---

## 12. 后续演进 TODO 列表

> 以下规划均遵循“**绝不自动静默覆写人工口径**”与“**高信噪比、显式触发**”原则。

- [ ] **TODO-1：模型页「结构变化弱提示」**
  - **背景**：日常维护中逐个微调维度/指标文案不需要惊动模型描述，但模型长期新增/下线一批维度或指标后，`MODEL_DESC` 容易与最新字段结构脱节。
  - **设计要点**：
    - 在模型 `ext` 中记录上次生成/确认模型描述时的在线维指结构快照（例如在线维度/指标 ID 集合与计数，或字段列表摘要）；
    - 仅当发生**字段结构变化**（新增/下线了维度或指标，或变更字段数 ≥ 3 / 占比 ≥ 20%）时，在 [ModelBasicForm.tsx](../webapp/packages/supersonic-fe/src/pages/SemanticModel/Datasource/components/ModelBasicForm.tsx) 描述框上方展示一行温和提示，提供「立即重新生成」（未锁定时）与「忽略提醒 / 已知晓」；
    - 复用方案 A 的保活不变量：仅保存模型其他无关字段时不得静默吞掉未确认的结构变化提示；严格尊重 `ext.manualDescription` 人工修正锁。

- [x] **TODO-2：新建模型「批量补空维指描述 → 生成模型描述」显式向导（已落地并取代 `smartSave`）**
  - **已实现能力**：
    - 彻底移除黑盒 `/api/semantic/model/smartSave`、`ModelSchemaAIHelper` 与 `model_smart_save.md`；
    - 新增 `POST /api/semantic/model/smartFillFields` + `MODEL_FIELD_NAME` 三套 Profile 模板，支持 **L1 数据库表 Schema 注释提取 → L2 安全只读前 5 行抽样（含 PII 脱敏）推测字段名称**，并有界并发（并发度 4，透传 `PromptScopeContext` 与 MDC）复用 v2 `DIMENSION_DESC` / `METRIC_DESC` 与 `NAME_ALIAS` 批量生成空白维指描述与别名；
    - 升级 `mockModelDescription` 支持新建草稿模式，在前端 `ModelSmartFillWizardModal` 两步显式审阅后回填表单，通过标准 `createModel` / `updateModel`（含已有未锁定维指同步）原子落库。
