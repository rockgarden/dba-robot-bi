# 字典文件生成、发布与加载治理执行计划

> **计划执行状态**：未实施（方案待评审）
>
> - **文档状态**：待评审，未实施；本文件只定义执行方案，不包含功能性代码改动
> - **制定/修订日期**：2026-12-25 制定（原“更新时间”）；2027-01-02 执行状态复核
> - **代码基线**：`webapp-refactor` @ `7c724b4de`（2027-01-02 复核；工作区另有与本计划无关的未提交下钻维度 Java 改动）
> - **当前基线指标**：首屏 JS 合计 `124.42 KB gzip`（预算 `145 KB`）；Vitest 单测 `41 文件 / 480 用例` 全绿；Playwright E2E `151 / 158`（7 条失败为行操作 MoreMenu 重构后旧 testid/点击路径未同步）
> - **范围**：`headless-chat`、`headless-server`、`headless-api`、词典运行时资源及数据库 schema 的字典生成、发布、加载、映射、触发与迁移回滚
> - **约束**：待评审，未实施，不含功能性代码改动；计划定义的 manifest/catalog/Snapshot、稳定 key、完成状态与隔离校验等均尚未实现
>
> **执行核对（2027-01-02）**：计划各项均无代码、DDL、测试或提交：`DictionaryArtifactStore`/`Catalog`/`RuntimeSnapshot`/`Reconciler`、manifest/catalog/generation/fingerprint/quarantine 及新 runtime 目录零命中。旧流程仍在（字典项文件名仍为数字式 `modelId/itemId`、目录扫描加载、运行目录覆盖、任务无条件成功并回写 `dimValueMaps`，三套 schema 未改）。计划正文写受跟踪 `dic_value_*` 文件 137 个，当前实际 133 个，需勘误。

## 1. 背景、目标与边界

### 1.1 目标

把当前“按数字 ID 命名文件、扫描目录加载、单个任务覆盖文件并立即 reload”的字典流程，改成一条可验证的链路：

1. 字典身份不依赖可能复用的 `modelId`、`dimensionId`；
2. 只有当前语义 schema 和字典配置认可的、完整写入的一代字典才能加载；
3. 生成失败、查询失败、合法空结果、写入失败和 reload 失败有明确且不同的结果；
4. 一批字典构建完成后，由一次原子发布和一次运行时快照切换生效；
5. 查询映射使用固定快照，不能用数字 nature 直接证明 VALUE 归属；
6. 生成的字典不再进入源码和 classpath，旧目录只做隔离，不做信任加载。

本计划覆盖“生成 → 版本与发布 → 加载 → 映射校验 → 触发时机 → 迁移和回滚”全链路，不只是修改文件名。

### 1.2 本期约束与不在范围

- 本期以当前**单 JVM 部署、单机运行时目录**为提交范围。多实例同时 generation/reload 需要把 catalog 和 CAS 下沉到数据库或共享协调服务，不在本期实现；但 manifest 字段和存储接口要预留该演进空间。
- 不改变 HanLP 分词算法、同义词召回或 LLM 划词逻辑；只改字典的来源、格式校验、加载和归属验证。
- 不把现有 `schemaValueMaps` 升级为完整值域。它仍是人工维护的别名配置；自动观察到的值不能写回其中。
- HDFS 部署不能静默退回旧的全目录扫描。首期实现本地 `DictionaryArtifactStore`；启用 HDFS 的部署必须提供同契约适配器，在适配器完成前 fail closed，并明确提示不支持。
- 不立即引入不可变的业务 UUID 列。本计划先用业务名组成的稳定 key；如以后新增不可变模型/维度 key，再通过 manifest 版本迁移重建。

### 1.3 关键现状证据

| 问题 | 现状 | 影响 |
|---|---|---|
| 数字 ID 成为唯一归属 | 文件名和 nature 使用 `modelId + itemId`，见 [DictItemResp.java](../../headless/api/src/main/java/com/tencent/supersonic/headless/api/pojo/response/DictItemResp.java#L30-L36) | 模型或维度重建后 ID 复用，旧值自然映射到新维度 |
| 扫描全部生成文件 | [FileHelper.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/helper/FileHelper.java#L59-L83) 把目录下所有 `.txt` 交给 HanLP | 缺少归属校验的旧文件仍参与匹配 |
| 映射入口只验元素存在 | [KeywordMapper.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/mapper/KeywordMapper.java#L65-L97) 只按 namespace/type/id 取元素；[ValueBindingResolver.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/mapper/ValueBindingResolver.java#L90-L115) 只在同字面值命中多个维度时消歧 | 单个维度命中旧值不会被拦；无法判定的冲突仍可能保留候选 |
| 写入或查询失败被吞 | [FileHandlerImpl.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/file/FileHandlerImpl.java#L218-L242) 对空列表不写入，对 IO 异常只打日志；[DictUtils.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/DictUtils.java#L140-L172) 查询异常返回空列表 | 旧文件原样保留，任务仍可能显示 `SUCCESS` |
| 生成定义与事务脱节 | [DictUtils.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/DictUtils.java#L264-L305) 无指标时直接拼 `bizName` 物理 SQL；[DictTaskServiceImpl.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DictTaskServiceImpl.java#L100-L132) 没有冻结 schema 或比较发布前版本 | 语义表达式、时间规则、字段映射变化可能查错或查不到；旧任务可覆盖新定义 |
| 静态派生索引不随 reload 清空 | [KnowledgeBaseService.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/KnowledgeBaseService.java#L24) 的 `dimValueAliasMap` 从未整体替换；[MultiCustomDictionary.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/MultiCustomDictionary.java#L44) 的 `NATURE_TO_VALUES` 未清空 | 即使替换磁盘文件，旧小写别名和旧维度值查询结果仍存在 |
| 生成有隐式回写副作用 | [DictTaskServiceImpl.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DictTaskServiceImpl.java#L326-L383) 把生成值写入维度 `dimValueMaps` | 旧值继续留在 schema 别名中，成为 `ValueBindingResolver` 的“证据”；若别名影响 fingerprint，还会使刚生成的结果立即失效 |
| 生命周期触发不完整 | [SchemaDictUpdateListener.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/listener/SchemaDictUpdateListener.java#L25-L42) 只异步改名称；[DictionaryReloadTask.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/task/DictionaryReloadTask.java#L14-L44) 启动只加载目录、每分钟只比较内存词表 | 维度表达式、配置、数据集发布变化不会自动校准；定时 reload 发现不了 manifest 缺失或过期 |
| 生成资源来自源码 | 当前源码目录含 137 个受 Git 跟踪的 `dic_value_*` 文件；[dic_value_2_DIMENSION_4.txt](../../launchers/standalone/src/main/resources/data/dictionary/custom/dic_value_2_DIMENSION_4.txt#L1-L5) 仍为旧的用户名值 | 运行时删除后，下一次构建又从 classpath 带回来 |

### 1.4 必须始终成立的不变量

后续实现和评审以以下不变量为准：

- **I1**：`modelId`、`dimensionId` 只用于定位和数据关联，不作为长期归属证据。
- **I2**：有 manifest、key 匹配、fingerprint 匹配、文件校验和匹配，且处于当前 catalog，才允许进入运行时词典。
- **I3**：空结果是合法的 READY 快照；失败不是空结果；失败不得替换旧的活动快照。
- **I4**：一次 catalog 切换对应一批完整产物；运行时只能看到旧的一代或新的一代，不能看到半代。
- **I5**：一次查询从创建 `ChatQueryContext` 到映射结束固定同一份 schema + 字典快照，不在中途读取“最新”全局状态。
- **I6**：生成任务不修改人工维度别名配置；快照不能依赖积累式静态集合。
- **I7**：生成文件只在运行时目录产生，不提交到源码或打入 classpath。

## 2. 目标设计

### 2.1 字典身份和指纹

#### 2.1.1 稳定 key

建议 key：

```text
<scope>/model:<modelBizName>/dimension:<dimensionBizName>/VALUE
```

示例：

```text
default/model:s2_pv_uv_statis/dimension:page/VALUE
```

- `scope` 使用现有命名空间；当前没有租户字段时固定为 `default`，不要把未来租户隔离推迟成隐式约定。
- key 的各段做统一的 Unicode NFC、首尾去空格和路径安全编码；段内非法 `/` 等字符必须转义，展示名和 key 分开。
- **不把 `datasetId` 放入模型维度的默认 key**。当前字典是模型维度级，`NatureHelper` 在查询时把 model 投影成数据集；同一模型可被多个数据集引用。将 dataset 放入 key 会造成重复字典，且与 nature 无法一一对应。只有将来明确存在数据集级字典配置时，才增加 dataset 维度并引入对应的运行时投影。
- `modelId`、`dimensionId` 仍可写入 manifest 作为诊断信息，但不是加载和匹配依据。
- bizName 改名会生成新 key，旧条目成为 orphan；改名后再改回来由 fingerprint 与 `generatedAt`  freshness 约束，不能仅凭 key 重用旧值。

#### 2.1.2 fingerprint 和 revision

至少拆成三个层次，不能合成一个字段：

| 字段 | 内容 | 用途 |
|---|---|---|
| `schemaFingerprint` | 规范化后的模型表/SQL 定义、数据源标识、字段映射、维度表达式/类型/时间格式、实际取值 SQL 的语义定义 | 发现“同一 key 的定义已变化” |
| `configFingerprint` | `metricId`、`limit`、黑白名单、规则、`dateConf`、影响输出的 `s2.item.value.*` 默认值、编码/生成器版本 | 发现查询条件或输出策略变化 |
| `valuesHash` | 规范化、排序后的 `(真实值, frequency)` 语义内容 | 判断值内容是否变化；不等同于文件字节校验 |

实现要求：

- 以确定性的 canonical JSON 序列化后计算 SHA-256；map key 排序、数组保留语义顺序、数字不使用格式化文本、SQL 使用语义规范化结果而不是简单去空白。
- `schemaFingerprint` 不包含实际值、运行日期和自动观察的维度别名。`schemaValueMaps` 仍属于人工匹配配置，不应因生成回写而反复改变指纹。
- `sourceRevision` 是来源单调版本，不是内容哈希。使用模型/维度已有的更新时间戳，并为字典配置补充更新版本；退化情况下必须补齐所有变更路径的 revision，以保证 A→B→A 也能被发现。
- fingerprint 和 revision 必须来自**一次冻结的读取**。不能先生成一次 fingerprint，再从另一个时刻重新读取 bizName 或配置拼接查询。

### 2.2 运行时目录与产物布局

新增独立运行时根目录，例如配置项 `s2.dict.runtime.directory`，必须是可写且跨重启保留的目录；不要再用 `ResourceUtils.getFile("classpath:hanlp.properties")` 派生生成目录：

```text
<runtime-root>/
  catalog.json
  artifacts/
    <keyHash>/<generationId>/
      dictionary.txt
      manifest.json
  staging/<batchId>/
  quarantine/<timestamp>-<reason>/
  cache/
```

`dictionary.txt` 使用新编码版本；`manifest.json` 是该文件的自描述；`catalog.json` 是活动条目的权威索引。加载器只按 catalog 取文件，不再枚举目录中的 `.txt`。

每项 manifest 最小字段：

```json
{
  "manifestVersion": 2,
  "key": "default/model:s2_pv_uv_statis/dimension:page/VALUE",
  "generationId": "01J...",
  "schemaFingerprint": "sha256:...",
  "configFingerprint": "sha256:...",
  "sourceRevision": "...",
  "generatorVersion": "dict-v2",
  "encodingVersion": 2,
  "fileName": "dictionary.txt",
  "valueCount": 5,
  "valuesHash": "sha256:...",
  "fileSha256": "sha256:...",
  "status": "READY",
  "taskId": 123,
  "createdAt": "2026-12-25T..."
}
```

`catalog.json` 包含 `formatVersion`、`catalogGeneration`、`publishedAt` 和完整的活动 manifest 列表。manifest 和 catalog 中的同一条目必须一致；不能依赖文件名猜 key 或 fingerprint。后续可增加 `expiresAt`、`lastVerifiedAt`，但不把当日日期放进稳定指纹。

旧目录中的手工 HanLP 自定义词典不属于生成产物，必须通过单独显式配置的静态词典入口加载；不要把它们一起 manifest 化，也不要因为扫描被取消而静默丢弃。

### 2.3 生成和原子发布

#### 2.3.1 冻结来源

新增一个唯一的 `DictionarySourceSnapshot` 构造入口，在任务开始时一次性冻结并校验：

- 稳定 key、当前模型/维度业务名、模型/维度 ID；
- 数据源、模型表/SQL、字段映射、维度表达式、数据类型、时间格式；
- 当前配置行及其 revision（包括 `metricId`、过滤、日期和 limit）；
- 计算得到的 fingerprint、sourceRevision、生成器版本。

后续查询、校验和提交都只使用该快照。提交前重新读取来源，比较 `sourceRevision` 和两个 fingerprint；不一致则任务标记为 `STALE`，不发布，不写活动目录。

同时解决现有配置选择的歧义：`DictConfService` 的“先查再插”不是唯一约束；`queryDictConf` 选择第一条且没有稳定排序。需要：

- 清理重复配置后为 `(type, item_id)` 增加唯一约束（迁移脚本覆盖 H2/MySQL/PostgreSQL）；
- 字典配置增加更新时间/revision；
- 任务显式绑定配置 ID 与版本，不能按 ID 随时取“第一条”；
- 生成只处理 ONLINE 配置；状态是否允许跑任务在入口统一判断。

#### 2.3.2 查询和内容规范化

- 修改 `DictUtils` 为返回 `GenerationResult`（`SUCCESS_EMPTY`、`SUCCESS_VALUES`、`FAILED`），不再用空 `List` 表示所有失败。
- 统一使用按 `dimensionId` 绑定的语义查询请求，让语义层处理字段表达式、时间格式和指标聚合。若某些路径必须返回原生 SQL，只能使用语义层编译后的 SQL，禁止把 bizName 当物理列裸拼。
- 对返回列做严格校验：确认结果列属于请求维度、返回结构符合预期；异常、缺少列、额外列、类型不符均为失败，不能逐行 `continue` 后得到“成功的空字典”。
- 过滤条件尽可能用结构化过滤器；黑白名单值不得直接落入 SQL 字面量。规则 SQL 作为兼容入口时需集中校验和参数化，不能静默跳过失败的行。
- 输出前完成：真实值去空白后的非空判断、按明确规则合并重复值、去重白名单、frequencies 合并、int 范围处理（HanLP 频率是 int，不能把任意 `Long` 写入）、排序。排序后的序列用于 `valuesHash`。
- 写入和加载共用一个新的 `DictionaryTextCodec`。不再用 `#` 同时表示多值分隔和空格转义；空格、`#`、Tab、换行、百分号等必须有可逆编码，非法字符要显式失败。加载时先解码 token，再成为 HanLP 的实际词；所有读取展示路径一并去掉盲目的 `replace("#", " ")`。
- 生成后先做行格式、值数量、重读解码和校验和验证。任何一行不合法要让整个条目失败；不能被 `MultiCustomDictionary.load` 吞掉后返回部分成功。

#### 2.3.3 写入与提交顺序

1. 在 `staging/<batchId>/` 写临时文本；成功后写 manifest，计算 `valuesHash`、`fileSha256`。
2. 从磁盘重读并验证，再把产物移到不可变的 `artifacts/<keyHash>/<generationId>/`。**活动文件绝不原地覆盖。**
3. 新一次生成若内容相同，可复用已有 generation，不写文件、不触发 reload。
4. 重新读取来源校验 `sourceRevision`、fingerprint 和配置状态。
5. 所有本批脏条目都成功后，写同目录临时 catalog，原子替换 `catalog.json`；任何一条失败时 catalog 不变。
6. 触发运行时加载该 catalog；成功后任务才记为最终 `SUCCESS`。若 catalog 已切换但运行时切快照失败，幂等重试加载，不倒退文件。

发布失败不能删除上一代活动文件。旧代 artifact 在 catalog 切换且无查询快照引用后按保留策略回收；`quarantine` 至少保留一个运维回溯周期。

### 2.4 运行时快照和加载

当前 reload 同时改 HanLP 字典、`SearchService` trie、`dimValueAliasMap`、`NATURE_TO_VALUES`、`preDictWords` 和静态 `HanLP.Config.CustomDictionaryPath`，中间状态可被其它线程看到。目标是把这些全部放进一个不可变对象：

```text
DictionaryRuntimeSnapshot
  catalogGeneration
  acceptedArtifacts（manifest + key -> membership）
  HanLP 自定义词典/切分器
  prefixTrie / suffixTrie
  dimValueAlias index（按 key 或 namespace，不再只按 dimId）
  NATURE_TO_VALUES（仅属于本代）
```

实施要点：

- 取消 `FileHelper.resetCustomPath` 把目录所有 `.txt` 写回全局 `HanLP.Config.CustomDictionaryPath` 的行为。不再修改进程全局配置来表示当前字典。
- 从 catalog 读取本代已接受清单，验证 hash 后加载。缓存 `.bin` 只能位于 `cache/<generationId>/`，键中包含文件 hash、编码版本、HanLP 版本和加载器版本；不允许共用 `mainPath.bin` 或为了刷新粗暴删除整个目录的缓存。
- 在 staging 中构建全新的 HanLP 字典和全部派生索引，不向全局静态集合累加。
- 所有 schema 生成的维度名、指标名、TERM 和人工 VALUE 别名仍在 staging 中与“当前 schema”一起构建；这些不是 generated artifact，不能用 manifest 去拒绝。它们也不能与 generated artifact 的成员集合混淆。
- 快照构建成功后在一个写锁/原子引用下整体切换。读取路径通过读锁或不可变引用取快照；已经开始的查询继续持有旧快照，不中途看到下一代。
- 失败时继续使用上一代有效快照。新 schema 已生效而快照 fingerprint 不匹配时，generated VALUE 必须不参与，不能因为“加载失败”继续放行旧值。
- 移除 `KnowledgeBaseService` 的静态别名 Map 和 `MultiCustomDictionary.NATURE_TO_VALUES` 的全局可变生命周期；保留公共查询 API，但内部读当前快照。`getDimensionValue`、`KeywordMapper` 直接调用路径统一到一个快照入口。
- `HanlpHelper` 只负责构建/持有显式词典对象，不再通过全局 `CustomDictionary` 单例和 `RELOAD_LOCK` 的副作用完成全量刷新。`Segment` 需与对应字典一起创建，避免只换 dat 而旧段仍引用旧对象。

### 2.5 映射时的归属硬校验

`ValueBindingResolver` 保留作为同字面值冲突的第二层启发式，但不承担归属校验。

建议在语义 schema 组装时为每个 VALUE 维度写入一个 `DictionaryExpectation`（可放独立字段或 `extInfo`）：

```text
dictionaryKey + expectedSchemaFingerprint + expectedConfigFingerprint
```

查询开始时，`ChatQueryContext` 同时持有该 schema 的 expectation 和启动时获得的字典 `DictionaryRuntimeSnapshot`。`KeywordMapper` 命中 VALUE 后必须验证：

1. nature 解析后的模型/维度和当前 element 一致；
2. snapshot 中存在当前 key 的已接受 artifact；
3. artifact 的 fingerprint/revision 与 schema 中 expectation 一致，而不是只与进程启动时的“当前值”一致；
4. 命中词属于该 artifact 的 membership，或属于当前 schema 明确配置的人工别名/值；
5. 不满足时在写入 `SchemaMapInfo` 之前丢弃，并记录结构化的 drop reason（如 `NO_BINDING`、`STALE_FINGERPRINT`、`NOT_IN_SNAPSHOT`）。

这样 schema 变了而新字典尚未构建的窗口内，旧 generation 的 `_2_4` 即使仍被 HanLP 切出来，也不可能形成 VALUE 匹配。人工 schema 别名仍可直接回退使用，不依赖文件。HanLP 对英文大小写的 original/lowercase 规则必须纳入 membership 的规范化，不能只做简单区分大小写的 contains。

### 2.6 触发、批次和并发

新增一个单例协调器（如 `DictionaryReconciler`）负责“计算期望 → 比对 catalog → 生成缺失 → 发布 → 单次 reload”，而不是由每个任务各自写文件、各自 reload。

触发入口：

- 启动期间、开放查询映射前执行一次完整对齐；可用 readiness 状态报告 `INITIALIZING/READY/DEGRADED`。至少保证 `INITIALIZING` 时不会把未校验旧 catalog 当作当前字典使用。
- 模型/维度/数据集配置发生影响取值 SQL 的变更、字典配置启停或编辑后，在事务完成后显式标记相关 key 或触发 sweep。不要只依赖可能丢失的 `@Async` 事件。
- 每日刷新、手动“重建维度字典”、手动全局刷新都进入同一个协调器。每日全量是一个 batch，不是 N 个任务各 reload 一次。
- 保留周期性对账作为兜底：读取当前语义 schema 与 catalog 比较，发现缺失、过期、orphan、校验和失败时排队处理；这个兜底不能依赖 `preDictWords.equals`。

并发和任务语义：

- generation 阶段由协调器串行或按 key 加锁；“读取/构建”期间允许旧快照继续服务，只在新快照切换时短暂排他。
- 同一 key 的新任务不得被较旧任务覆盖；用 sourceRevision/fingerprint 和 catalog 进行 CAS。不同 key 的一次全量刷新最好合成一个 batch，共用一个 catalog generation。
- 一个 batch 中任意必需项失败，不切换 catalog；已存在且仍匹配当前 schema 的条目可继续有效，过期条目在映射层 fail closed。
- `addDictTask` 只按解析到的当前 key 加入协调队列；`deleteDictTask` 是从 catalog 移除该 key 的 retirement 操作，不再用请求中的 ID 直接拼路径删除，避免删到 ID 复用后的新字典。
- `dailyDictTask` 在 `dictFlushDailyEnable=false` 时必须立刻返回；`dictFlushEnable` 对单次和批量入口使用一致语义。
- 文件查询/下载接口从当前 catalog 条目取 `fileName`，不再用 `modelId + itemId` 拼路径；否则 UI 读到的是未发布或上一代文件。

## 3. 实施阶段

阶段按依赖排序。0、1 可在完整版本化机制之前独立合入，先消除静默错误；2 完成后才能关闭旧加载路径。

### 阶段 0：正确性止血（不改身份格式）

**目标**：先让失败可见、空结果明确、生成无隐式副作用。

1. 把写入 API 改为可返回失败结果，空列表与失败分开；修正 `writeFile` 的吞异常和“空列表不覆盖”行为。先实现临时文件 + 重读校验 + 原子替换。
2. `fetchItemValue` 返回结构化结果并传播查询失败；任务状态以实际生成/写入/加载结果为准，不再无条件 `SUCCESS`。
3. 统一维度值查询到语义层，修复 bizName 当物理列的问题；过滤值正确处理引号和空值；返回列严格验证。
4. 停止生成任务回写 `dimValueMaps`。若“导入维度值及别名”仍是产品需求，另建显式导入 API/任务，与字典生成彻底分离。
5. 清理静态残留：一次 reload 前重建而非追加 `dimValueAliasMap`；清空/替换 `NATURE_TO_VALUES`；修复 `SearchService` 等处的遗留状态。
6. 引入 v2 文本编码和生成行校验；排序、去重、处理频率范围；修复白名单、空值和 `#` 编码冲突。加载解析失败必须整体失败。
7. 修复 `dailyDictTask` 开关逻辑；增加唯一配置约束和重复数据迁移方案。

**完成判据**：模拟查询超时、手工写入失败、零值维度三种情况时，任务/API 结果分别为失败、失败、成功空快照；旧版本字符（包括带 `#` 的旧值）不会因新编码或旧别名继续匹配。

### 阶段 1：版本模型、catalog 和产物存储

**目标**：先有可信的“这一代是什么”，暂时不切运行时。

1. 在公共 API 模块增加字典 key、manifest、catalog、编码版本等纯数据对象；新建规范化和 fingerprint 计算组件。
2. 实现 `DictionarySourceSnapshot` 构造、来源 revision 获取、提交前 CAS 复核。
3. 实现运行时存储接口及本地实现：staging、不可变 artifact、manifest、catalog 原子切换、校验和、隔离、GC。
4. 让现有任务代码调用新存储写入产物和 catalog，但仍由旧加载路径读；用契约测试验证发布/失败/空值。
5. 为配置补唯一约束、revision/updatedAt，为任务补充 generation、fingerprint、文件校验和等可审计字段；同步 H2/MySQL/PostgreSQL schema。

**完成判据**：同一 key 连续两次生成得到不同 generation 的不可变目录；中途任一阶段失败时 catalog 字节不变；sourceRevision 变化时旧任务无法提交；空结果生成 `valueCount=0` 的 READY manifest。

### 阶段 2：快照化运行时和 catalog-only 加载

**目标**：替换 `FileHelper` 与静态索引，加载器只接受 catalog。

1. 构造 `DictionaryRuntimeSnapshot`，把 HanLP 字典、切分器、前缀/后缀 trie、别名和维度值索引全部纳入 staging 构建，整体切换。
2. 旧 `FileHelper` 不再扫描/改写全局 `HanLP.Config.CustomDictionaryPath`；旧 `.bin` 缓存不再作为权威。生成文件通过显式清单加载。
3. 启动扫描目录逻辑只保留一个显式隔离动作：发现无 manifest 的 `dic_value_*` 文件移入 quarantine 并记录日志；不自动删除，不加载。手工静态词典必须另走显式配置。
4. 运行时文件访问使用 catalog 中的路径；`queryDictValue`、下载、`getDimensionValue` 都读本代快照；`KnowledgeBaseService` 的锁和静态 Map 清理重构到快照持有者。
5. 新契约：旧快照请求可在 reload 中继续完成，新请求只能看到完整旧代或完整新代。使用屏障/并发测试验证没有中间态。

**完成判据**：目录放入 `dic_value_2_DIMENSION_4.txt` 但不在 catalog，启动后不产生任何 `_2_4` VALUE；post-reload 同一维度不再存在旧值索引、旧小写别名或旧 `NATURE_TO_VALUES` 结果。

### 阶段 3：映射入口归属硬校验

**目标**：即使加载或触发短暂滞后，也不让旧 generation 参与 VALUE 过滤。

1. 在语义 schema 组装时注入每个 VALUE 维度的 `DictionaryExpectation`（key、schema/config fingerprint）。
2. `ChatQueryContext` 绑定启动时的字典快照；所有 HanLP 取词、prefix/suffix、别名解析都从该快照读。
3. `KeywordMapper` 在 `addToSchemaMap` 前执行 membership + expectation 双校验；人工 schema 别名和 generated 值分开判定。丢弃时记录 reason，建议增加计数指标。
4. 新 schema 找不到匹配快照时，禁止该维度的 generated VALUE，仅保留人工配置值；不能回退为全目录旧字典。`ValueBindingResolver` 继续作为第二层，不删除、不替代入口硬校验。

**完成判据**：复现“页面 `_2_4` 含 john、用户名匹配 john”场景时，旧页面匹配在进入 `SchemaMapInfo` 前就被丢弃；当页面字典仅有唯一旧值、不存在冲突维度时同样丢弃；人工为页面配置的别名仍能匹配。

### 阶段 4：协调器、批量刷新和触发时机

**目标**：让上述机制自动对齐，而不是依赖运维手工改文件。

1. 实现 `DictionaryReconciler` 及单飞/批次锁：计算 expected set、读 catalog、分类 valid/missing/stale/orphan、生成 dirty、一次 catalog 切换、一次 runtime reload。
2. 接入启动对齐、模型/维度/数据集/字典配置变更后的显式 dirty 标记、周期对账、每日刷新、手动重建/刷新 API。触发只负责 mark/sweep，真正构建统一走协调器。
3. 每日和手动全量改为一个 batch；同一内容复用已有 generation，无变更不 reload。`reloadKnowledge` 改成 reconcile + reload，不再仅比较 schema 词列表。
4. 完成失败重试、启动恢复、任务状态与生成状态映射。任务在 catalog 切换前不能显示最终成功；运行时加载失败则重试并显示 `LOAD_PENDING/FAILED`，不能把已发布误报成未生成。
5. 增加 observability：catalog generation、expected/ready/stale/quarantined/error 数量、一次 batch 的 reload 次数和耗时、mapper drop reason。日志禁止打印整份值域。

**完成判据**：一次全量刷新 N 个维度只构建一个 batch、只做一次运行时切换；维度表达式或配置改动后自动失效并重建；重启后无需人工任务即可恢复正确快照。

### 阶段 5：资源迁移和受控上线

**目标**：不留旧文件和旧构建路径，把当前实例恢复到正确状态。

1. 生成目录改为独立可配的持久化运行目录，确认开发、测试、生产启动配置；禁止从 classpath/JAR 内路径写字典。
2. 在一次受控停机或兼容窗口中把旧 `data/dictionary/custom` 整体移到 quarantine；不要只删除或手工编辑单个 `dic_value_2_DIMENSION_4.txt`。核查其中是否存在手工词典，若有先转入静态词典配置。
3. 从 `launchers/standalone/src/main/resources` 移除受 Git 跟踪的生成 `dic_value_*` 文件，使 clean build 不再携带。先用 Git 历史/备份保留回滚材料，清理提交与代码上线分开。
4. 核对当前 `model=2 / dimension=4 / 页面` 确有 ONLINE 字典配置；若没有，由管理员确认后创建/启用配置，再触发该稳定 key 的重建。不要硬编码 ID，也不要用旧配置绕过生命周期。
5. 验证新 artifact：key 指向当前 `s2_pv_uv_statis/page`，`valueCount=5`，值为 `p1`～`p5`，fingerprint 匹配，状态 READY，catalog 指向它；重启一次后再验证。
6. 检查旧值不再出现在匹配结果、字典数据接口和维度值接口。观察至少一个日刷新周期，再按保留策略清理 quarantine 原件。

**完成判据**：clean build 的产物目录不含任何旧 `dic_value_*`；冷启动不加载旧文件；当前页面字典在无手工改文件的情况下可重复生成并为 `p1`～`p5`。

## 4. 预计改动位置

以下是实现落点，类名可以按现有包规范调整，但职责不要合并回单个 service：

| 位置 | 改动 |
|---|---|
| `headless/api/.../pojo/dictionary/` | 新增 key、manifest、catalog、expectation、generation result 等无 Spring 依赖的数据对象 |
| [DictUtils.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/utils/DictUtils.java) | 生成来源快照、语义层查询、结果验证、规范化值生成；移除原始 bizName 拼 SQL 和隐式别名回写 |
| [DictTaskServiceImpl.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DictTaskServiceImpl.java) | 退化为任务编排，调用协调器；修正成功状态、删除、批量和开关语义 |
| [DictConfServiceImpl.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DictConfServiceImpl.java)、[DictRepositoryImpl.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/persistence/repository/impl/DictRepositoryImpl.java) | 唯一配置、revision、确定性选择、配置变更触发 |
| [DictionaryReloadTask.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/task/DictionaryReloadTask.java)、[DictWordService.java](../../headless/server/src/main/java/com/tencent/supersonic/headless/server/service/impl/DictWordService.java) | 启动/周期对账，batch reload，删除旧 `preDictWords` 判定作为唯一触发依据 |
| 模型、维度、数据集、字典配置服务 | 提交后 dirty 标记；维度所有影响取值的字段变更均触发，不只名称变化 |
| `headless/chat/.../knowledge/dictionary/` | 新增 catalog reader/store、v2 codec、immutable runtime snapshot、loader、membership |
| [FileHelper.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/helper/FileHelper.java) | 停止扫描 `.txt`、停止写全局 HanLP 路径；保留必要的迁移隔离辅助 |
| [HanlpHelper.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/helper/HanlpHelper.java)、[MultiCustomDictionary.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/MultiCustomDictionary.java)、[SearchService.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/SearchService.java)、[KnowledgeBaseService.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/knowledge/KnowledgeBaseService.java) | 显式字典对象、快照构建/切换；删除全局累积 Map；编码 hook；失败传播；不再共享主文件 `.bin` |
| [KeywordMapper.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/mapper/KeywordMapper.java)、[BaseMapper.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/mapper/BaseMapper.java)、[ChatQueryContext.java](../../headless/chat/src/main/java/com/tencent/supersonic/headless/chat/ChatQueryContext.java) | 固定快照、DROP reason、硬归属校验；`ValueBindingResolver` 保留为第二层 |
| `DataSetSchemaBuilder` / `SemanticSchema` 组装路径 | 为当前 VALUE 维度注入 key 和期望 fingerprint |
| `launchers/standalone/src/main/resources/db/schema-*.sql` 与 dataobject | 配置唯一约束、更新时间/revision、任务 generation 等审计字段；先清理重复配置再建约束 |
| `launchers/standalone/src/main/resources/data/dictionary/custom/` | 上线后移除生成文件和 classpath 打包路径 |

新增服务建议分开命名并控制边界：`DictionarySourceSnapshotFactory`、`DictionaryFingerprintService`、`DictionaryArtifactStore`、`DictionaryReconciler`、`DictionaryRuntimeSnapshotLoader`、`DictionaryRuntimeHolder`。任务 service 不应直接写文件、清缓存或改静态 HanLP 配置。

## 5. 测试与验收矩阵

### 5.1 单元测试

- **fingerprint**：仅 SQL 空格变化不改变 fingerprint；表达式、类型、时间格式、指标、limit、黑白名单、日期策略、生成器/编码版本变化必须改变相应 fingerprint；值和日期不改变 schema fingerprint。
- **规范化和编码**：空格、`#`、Tab、换行、`%`、中英文、emoji、大小写英文、重复值、空字符串、超 int 频率；v2 写入/读取 round-trip，非法字符明确失败。
- **结果语义**：真正零值产出 READY 空快照；查询抛错、列缺失、类型不符、单行解析失败不能产出 READY；白名单重复和空项有确定输出。
- **产物存储**：空列表写入；IO 失败不改变 catalog；写后 hash 校验失败；catalog 原子替换；旧代保留；中断在 staging、写 manifest、切 catalog 各个窗口的恢复。
- **版本并发**：来源 A→B→A 能通过 revision 识别；旧任务提交被 CAS 拒绝；两次同内容生成复用 generation；配置变化使旧 manifest 失效。
- **加载**：无 manifest、key 不匹配、fingerprint 不匹配、文件缺失、hash 不匹配、manifest 与 catalog 不一致、无 catalog 的杂散 `.txt` 均不加载；孤儿条目隔离并保留手工静态词典的独立通路。
- **快照一致性**：切换期间读查询只看到完整旧代或新代；旧 `dimValueAliasMap`、`NATURE_TO_VALUES`、trie、HanLP 对象不会残留；连续 reload 后无累积。
- **映射**：只有旧页面命中、没有其它维度冲突时仍丢弃；人工别名仍可用；schema expectation 对不上快照时 fail closed；`ValueBindingResolver` 原测试继续通过。
- **生命周期**：各模型/维度/数据集/配置变更触发；`dictFlushDailyEnable=false` 不运行；N 项刷新一次 batch；handler 失败不显示成功。

### 5.2 集成场景

1. **ID 复用回归**：构造历史 `dic_value_2_DIMENSION_4.txt`（值为 `tom/alice/lucy/john/jack`）和当前 `model=2,id=4,page` schema；启动对齐后旧文件在 quarantine，catalog 无对应旧条目，映射无 `页面=john`。
2. **当前页面恢复**：页面配置 ONLINE 后手动重建，生成 `p1`～`p5`，fingerprint 与当前 schema 匹配，仅一次 reload；重启后仍正确。
3. **空与失败**：页面所有值被过滤掉，发布 `valueCount=0`，旧 `p1` 不再匹配；注入数据库/写入故障，旧 catalog 和旧快照保持，任务 FAILED。
4. **并发刷新**：一边流式查询，一边发布一批新字典；查询快照固定，不出现旧/新交叉；同时发起两次任务只有一个能提交旧 revision。
5. **文件接口**：旧 ID 路径不再被读；`dict/data`、`dict/file`、维度值接口只返回当前 catalog 的当前代。

### 5.3 执行验证命令（实施阶段使用）

```bash
mvn -pl headless/chat,headless/server -am -Dspotless.skip=true test
mvn -pl launchers/standalone -am -Dspotless.skip=true test
mvn -pl headless/chat,headless/server,launchers/standalone -Dspotless.skip=true test
git diff --check
```

测试必须覆盖 H2 schema 下的完整流程，并在 MySQL/PostgreSQL schema 变更至少执行语法/启动验证。Windows 环境的原子替换语义需单独测试：找不到可用的原子 rename 时不能假装成功，需在实现中选定并验证替代顺序。

## 6. 上线、回滚与运维

### 6.1 上线顺序

1. 合入阶段 0 的结果语义、查询、编码和回写副作用修复，先以小范围开关启用。
2. 部署阶段 1～4，启用独立运行目录、catalog 加载和协调器；旧目录不再作为生成来源。旧生成文件先保留原位，但新加载器不扫描它们。
3. 将旧目录整体移到 quarantine，确认静态词典已单独登记。检查启动日志和 catalog：expected set、missing、stale、quarantined 数量。
4. 为当前 `page` 维度确认配置、重建并验收，再进行一天以上观察。
5. 观察期通过后，清理源码资源中的生成字典并提交独立清理变更，确保 clean build 不携带任何旧产物；最后按保留策略清理 quarantine。

### 6.2 回滚

- schema/任务字段只做向后兼容的新增；代码回滚不应删除新目录或 quarantine。
- 保留上线前整个运行时目录的压缩备份与构建物。回滚旧版本时不能让它重新扫描 quarantine 中的旧值；如必须回滚旧加载逻辑，仅恢复已知正确的一代文件并接受旧机制的已知风险，或直接保持新版本只关闭 reconciler 自动触发。
- catalog 或 snapshot 切换失败不自动回滚活动文件；保留上一代、记录 generation/task，修复后幂等重试。禁止通过“清空目录后重启”作为常规回滚手段。

### 6.3 需要在上线前确认的决策

- 页面当前是否已有 ONLINE 字典配置；没有时由谁创建并确认配置内容。
- 运行目录的持久化挂载与备份保留周期。
- “自动导入维度值及其别名”是否仍是产品功能；若是，新的显式导入入口由谁消费。
- 是否存在手工维护的 HanLP 自定义词典混在旧生成目录中。
- 是否有多实例或 HDFS 部署；有则需先实现对应的共享 catalog/CAS 和存储适配器，不能沿用单 JVM 假设。

## 7. 完成定义

只有以下条件全部满足，才认为本计划完成：

- [ ] 生成任务不再直接操作运行时目录、`.bin` 和 HanLP 静态配置；失败/空值/写入/reload 语义有测试证明。
- [ ] 所有活动 VALUE 字典均有稳定 key 的 manifest，fingerprint 和 revision 在提交时通过 CAS 校验。
- [ ] 加载器不扫描生成目录，只加载 catalog 中有效条目；旧文件被隔离且无法进入匹配。
- [ ] HanLP、trie、别名和维度值索引都由同一个不可变快照提供，连续刷新无内存残留。
- [ ] `KeywordMapper` 在进入映射前完成 expectation + membership 校验；不再需要靠 `ValueBindingResolver` 消除旧字典影响。
- [ ] 启动、schema/config 变更、数据集发布、每日刷新和手动重建统一进入协调器，支持一次 batch 发布/一次 reload。
- [ ] 当前 `page` 实例已在不手工修改字典文本的前提下恢复为 `p1`～`p5`，重启后仍正确，旧 `john` 不再属于页面。
- [ ] 源码和构建产物不再包含生成字典，清理、上线及回滚步骤已演练。
