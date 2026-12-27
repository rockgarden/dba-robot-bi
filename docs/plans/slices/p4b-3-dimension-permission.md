# 任务包：P4b-3 维度页签+维度编辑台+维度值设置+模型权限页签+快照回填

- 状态：**已完工**（2026-12-27 六签字点经用户确认；六门禁+真机只读验收过，见 §9）
- 前序：P4b-1 模型目录（画布只读+模型页签）、P4b-2 指标页签+编辑整页（先例范式全复用）
- 本刀=P4b 收官刀：维度页签转正+维度编辑整页+维度值设置+模型权限页签+P4a-2 顺延的快照 stale 回填数据集编辑台
- 真源：`legacy SemanticModel/components/ClassDimensionTable.tsx`(513)、`DimensionInfoForm.tsx`(428)、`Dimension/Detail.tsx`(101)、`DimensionValueSettingModal.tsx`(427)+`Entity/`(373)、`Permission/`(795)、`View/components/datasetDescriptionSync.ts`(199)+`DatasetCreateForm.tsx` 消费段

## 1. 范围（四件）

| # | 件 | console 落点 | 形态 |
|---|---|---|---|
| 1 | 维度页签 | `features/dimension/dimension-list-tab.tsx`（新） | 模型详情页第三页签转正（现 soon-dimension 占位）；服务端分页+key/敏感度筛选+批量条（启停/删除/敏感度）+行操作（编辑深链/维度值设置/启停/删除两步） |
| 2 | 维度编辑整页 | `features/dimension/dimension-editor-page.tsx`（新） | 深链 `/model/dimension/:domainId/:modelId/:dimensionId`（router children 第五条）；**纯编辑模式无 create**（见签字点 2）；单卡两节（基本信息+表达式）同 metric-editor 先例 |
| 3 | 维度值设置模态 | `features/dimension/dimension-value-modal.tsx`（新） | 列表行按钮弹模态：值列表（服务端分页+keyValue 搜索）+行内别名编辑+黑/白名单批量+导入开关（范围见签字点 1） |
| 4 | 模型权限页签 | `features/model/permission-tab.tsx`（新） | 模型详情页权限页签转正：邀请成员卡（显式保存修正）+资源授权表+授权编辑模态（列权限双清单+行权限表达式） |
| 5 | 快照 stale 回填 | `features/domain/dataset-snapshot-logic.ts`（新）+`dataset-editor-page.tsx` 改 | P4a-2 顺延：descModelSnapshots 四纯函数等价移植+描述节 stale 提醒条+AI 重新生成后 acknowledge |

## 2. 接口契约表（legacy 证据）

### 维度
| 端点 | 方法 | 体/参 | legacy 证据 |
|---|---|---|---|
| `/api/semantic/dimension/queryDimension` | POST | `{current,pageSize,key?,sensitiveLevel?,modelId,modelIds:[modelId]}` | ClassDimensionTable:62+service:40-51（modelId+modelIds 双键） |
| `/api/semantic/dimension/batchUpdateStatus` | POST | `{ids,status}`（1|2|3 同 StatusEnum） | service:146-152 |
| `/api/semantic/dimension/deleteDimension/{id}` | DELETE | — | service:218-222 |
| `/api/semantic/dimension/batchUpdateSensitiveLevel` | POST | `{ids,sensitiveLevel}` | service:831+BatchSensitiveLevelModal:34-36 |
| `/api/semantic/dimension/updateDimension` | POST | 整 form fieldsValue spread+dimValueMaps+alias 逗号 join+type normalize+modelId | DimensionInfoForm:67-103 |
| `/api/semantic/dimension/createDimension` | POST | 同上（无 id） | 本刀不做（无创建入口），api 层不建 |
| `/api/semantic/dimension/mockDimensionAlias` / `mockDimensionDescription` | POST | 基线+草稿合并（alias join；desc 加 ext 合并+type normalize+dimValueMaps） | DimensionInfoForm:155-202；AI 锁键 `ext.manualAlias`/`ext.manualDescription` 同 metric MANUAL_CORRECTION_KEYS |

### 维度值设置
| 端点 | 方法 | 体/参 | legacy 证据 |
|---|---|---|---|
| `/api/semantic/knowledge/dict/data` | POST | `{modelId,itemId,keyValue?,current,pageSize}`→`{list:[{value,bizName,alias?}],total}` | DimensionValueSettingModal:113-137 |
| `/api/semantic/dimension/updateDimension/alias/value` | POST | `{id,dimValueMaps:[{value,bizName,alias}]}`（逐行） | 同:290-292+333-342 |
| `/api/semantic/knowledge/conf/query` | POST | `{type:'DIMENSION',itemId}`→`[{status,config:{blackList,whiteList,ruleList}}]` | service:552-557 |
| `/api/semantic/knowledge/conf` | PUT | `{...基线,config:{...},status}`（黑白名单批量/开关） | service:531-536 |

### 模型权限（AUTH_API_BASE_URL=`/api/auth/`，legacy config.ts:22）
| 端点 | 方法 | 体/参 | legacy 证据 |
|---|---|---|---|
| `/api/auth/queryGroup` | GET | `?modelId=` | service:236-242（console openapi.d.ts:3081 有 schema） |
| `/api/auth/createGroup` / `updateGroup` | POST | `{modelId,name,authorizedUsers,authorizedDepartmentIds?,dimensionFilters:[expr],dimensionFilterDescription,authRules:[{dimensions:[bizName],metrics:[bizName]}],groupId?}` | PermissionCreateDrawer:41-78 |
| `/api/auth/removeGroup` | POST | `{modelId,groupId}` | PermissionTable:207-211 |
| 邀请成员卡 | — | 回填 getModel 顶层 admins/adminOrgs/viewers/viewOrgs/isOpen；保存 updateModel **整对象 spread+权限五字段**（显式保存修正——签字点 3） | PermissionAdminForm:27-71（onValuesChange 即改即存缺陷） |

### 快照回填（无新端点；复用 getAllModelByDomainId+PUT/POST dataSet）
- 快照存 `dataSetDetail.ext.descModelSnapshots`（`Record<modelId,string>`，DatasetCreateForm:87、201）
- `detectStaleModelDescriptions`：活动关联模型（includesAll 或 dims/metrics 非空）→快照 diff（snapshot_diff）；无快照→`模型 updatedAt>数据集 updatedAt 且描述非空`（timestamp_fallback）
- `resolveSnapshotsForSave`：新建/描述变更/非 stale→写最新快照；stale 且未碰描述→保留未确认差异
- 提醒 UI：warning 条「关联模型（X、Y）的描述已更新…」+未锁时「立即重新生成」+「忽略提醒/已知晓」（DatasetCreateForm:327-362）；AI 生成成功后 acknowledge（:157-159）

## 3. mockup 锚点与排除

| mockup 锚点 | 处置 |
|---|---|
| 维度页签表格（mmdPanelDimension：搜索+表格 ID/名称/类型/是否发布/状态/描述/操作） | 视觉对齐；列集以 legacy 契约为准（ID/维度/敏感度/状态/描述/创建信息/操作），mockup「类型」「是否发布」列无 legacy 列载体 → 排除 |
| 维度页签「类型筛选」select（时间/分类/主键/外键） | **排除**：queryDimension 无 type 筛参，legacy 亦无此筛选 |
| 权限页签左卡「资源授权（现状）」（admins chips+输入授权） | 形态并入邀请成员卡（legacy AdminForm 同域）；「输入用户名授权管理」自由文本输入 → 按 legacy SelectTMEPerson 语义改为人员多选（getUserList 数据源），不自由输文本 |
| 权限页签右卡「行级权限（部门过滤）」（toggle+过滤维度+规则 textarea，callout 自证「规划中·需后端支持」） | **排除**（mockup 演示行为硬红线）；行权限真实载体=授权模态 dimensionFilters 表达式（legacy 有），保留在授权模态 |
| 维度页签无创建按钮 | 与 legacy 一致（按钮注释死代码 438-448+DimensionInfoModal 挂载死代码 createModalVisible 恒 false）；新画布只读（P4b-1 定调）→ console 无创建入口 |

## 4. fixture 与红线

- e2e fixture 全占位串：维度行 `占位维度A/B/…`、bizName `dim_placeholder_*`、值列表 `v_placeholder_*`、授权组 `组占位*`、用户 `user_a/b`；零真实业务名进断言/遥测
- 真机验收：非 GET 写端点 0（只读验收=页签渲染+列表回填+编辑台回填+值列表打开+授权表渲染+AI 按钮在场不点）；H2 种子零变更
- 遥测：`reportAction('dimension.xxx')`/`('permission.xxx')` 占位 action 名
- fixture 不入库沿用 metric spec 内联范式（envelope+行工厂函数）

## 5. 状态与交互清单

**维度页签**（P4b-2 metric-list-tab 同构）：queryKey `['dimension','page',modelId,page,pageSize,key,sensitiveLevel]`；PAGE_SIZE=20（legacy pageSize 20 起）；勾选批量条（启用/停用/删除→batchUpdateStatus DELETED/敏感度弹层）；行编辑→navigate 深链；值设置→模态；删除两步模态（同 metric）；editable 门控=域行 hasEditPermission（P4b-2 勘误同源）。

**维度编辑台**（metric-editor 同构）：edit 模式 queryKey `['dimension','detail',dimensionId]`=queryDimension POST {ids:[id]} 取 list[0]；hydrate 等单查询 settle（metric 双查询教训：无下钻接口，单查询 isSuccess||isError）；草稿 name/bizName(disabled 展示)/aliasText/sensitiveLevel/type/timeFormat/description/expr——**基线 spread**：保存体=GET 行全量 spread+alias join+type normalize+modelId 用基线 modelId；dirty 门禁+dirtySnapshot 整快照对比+离开守卫（domain.leave.* 键）；保存成功跳回 `/model/model/{domainId}/{modelId}?tab=dimension`；AI alias（仅编辑态+锁 ext.manualAlias）AI desc（锁 ext.manualDescription）按钮同 metric；DIM_OPTIONS/type 枚举=time/partition_time/category 等从 legacy Datasource/constants 搬最小集；type∈{time,partition_time} 时 timeFormat 必填（DATE_FORMATTER/PARTITION_TIME_FORMATTER 最小集）。

**维度值设置模态**：值列表 queryKey `['dimension','dict',dimensionId,page,keyValue]`+行内别名编辑（updateDimensionAliasValue 后 invalidate 值列表）+选中批量加入/移除黑白名单（editDictConfig PUT conf）+导入开关（editDictConfig status ONLINE/OFFLINE——开关关时隐藏编辑区，legacy 同）。

**模型权限页签**：邀请成员卡（admins/adminOrgs/isOpen+isOpen=false 时 viewers/viewOrgs；显式保存按钮+dirty 门禁——非即改即存；保存体=getModel 整行 spread+权限五字段 isOpen 归一 0|1）+资源授权表（queryGroup 列表；列=ID/名称/授权个人/列权限；**授权组织列不迁**（legacy APP_TARGET=inner 才显示））+授权模态（基本信息 name+authorizedUsers 人员多选；列权限=双清单勾选仅 sensitiveLevel=2 的维度+指标（queryDimensionList+queryMetricList 全量已有 domain/api）bizName 数组；行权限=表达式 textarea+描述；create|update 按 groupId）；删除 removeGroupAuth 两步。

**快照回填**：dataset-editor 挂 `dataset-snapshot-logic.ts` 纯函数四件套（getActiveAssociatedModelIds/buildModelDescriptionSnapshots/detectStaleModelDescriptions/resolveSnapshotsForSave——含 timestamp_fallback 与保留未确认差异语义）+useMemo stale 检测（draft.configs 活动 ids+modelList=getAllModelByDomainId 已有查询）+描述节条件提醒条+「立即重新生成」（复用现有 AI desc 流程+成功后 acknowledge）+「忽略提醒」（state 覆盖 syncedSnapshots）+保存时 resolveSnapshotsForSave 写 ext.descModelSnapshots。

## 6. e2e 用例规划（新增 spec `dimension-permission.spec.ts`，对齐 metric-editor 范式）

| # | 用例 | 关键断言 |
|---|---|---|
| 1 | 维度页签渲染+筛选 | tab-dimension 转正（soon-dimension 消失）；key 搜索+敏感度筛选服务端分发 |
| 2 | 行操作：启停+删除两步 | batchUpdateStatus bodies+删除两步 modal+deleteDimension |
| 3 | 批量组 | 启停/删除/敏感度 bodies 恰 {ids,…} |
| 4 | 编辑台回填+基线 spread | GET ids 回填→改 alias/type→update 体=基线键保留+alias join+type 原值 |
| 5 | AI 锁+校验 | ext.manualDescription 锁 desc 按钮 disabled；空 name 保存 0 请求+dirty 离开守卫 |
| 6 | 维度值设置：列表+别名 | dict/data 分页+keyValue；行内保存 alias/value body 恰键 |
| 7 | 维度值设置：黑白名单+开关 | 选中→conf PUT blackList 并集/移除；开关切换 status |
| 8 | 权限页签：邀请成员显式保存 | 改 admins→0 请求；点保存→updateModel spread 体含权限五字段 |
| 9 | 权限授权模态：列权限恰键 | 双清单仅 sensitiveLevel=2 入列；create|update 按 groupId；authRules bizName 数组+dimensionFilters 数组包裹 |
| 10 | 授权删除+快照回填（数据集编辑台） | removeGroup body；stale 提醒条显隐（快照 diff/timestamp 兜底）+忽略提醒+保存体 ext.descModelSnapshots 保留差异 |

## 7. DoD

- vitest 新增 dimension-logic（筛选/保存体恰键/normalize/快照四函数）≥14 用例；e2e 10 用例全绿
- size-limit 新 lazy chunk（dimension-list-tab/dimension-editor-page/dimension-value-modal/model-permission-tab）各 ≤20KB 条目
- tsc+eslint+stylelint（var(--s2-*)+媒体范围记法+no-duplicate）+build route-manifest 8 条不变
- i18n 第七刀 `zh-CN-dimension.ts` 懒注册零首屏增量（模型权限键并入 zh-CN-model.ts）
- 真机只读验收：四页签/编辑台回填/值列表/授权表+快照提醒条件渲染；写端点 0
- §9 实施注记回填+parity #6/#7/#10 完工标注+feat/docs 两笔提交命令（路径 B）

## 8. 六签字点

1. **维度值设置范围**：推荐 **A 最小可用**=值列表（分页+搜索）+行内别名编辑+黑白名单批量+导入开关（4 端点）；裁掉导入任务管理组（createDictTask/editDictTask/deleteDictTask/searchDictLatestTaskList POST knowledge/task/*）与维度值过滤规则模态（ruleList）——后端定时任务调度 UI 价值低且 mockup 无锚点；B=全量；C=纯只读（值列表+搜索，别名/名单/开关不做）
2. **创建维度入口=无**：编辑台纯 edit 模式（router 仅 `:dimensionId` 数字段，不做 `'new'`）；legacy 按钮死代码+画布只读+mockup 无创建锚点三重印证；后续若需创建=画布交互另立项
3. **邀请成员显式保存修正**：legacy onValuesChange 即改即存（AdminForm:83）不迁，改显式保存按钮+dirty 门禁（P4a-1 域权限同款修正、P4b-2 已先例）；保存体=getModel 整行 spread+权限五字段（防整对象覆盖清空）
4. **授权组织维度**：授权组织列（departmentPermission/authorizedDepartmentIds）与 adminOrgs/viewOrgs 组织字段——**保留表单字段但数据源 getOrganizationTree（P3-3 契约已有）**；资源授权表「授权组织」列不迁（legacy 本环境隐藏）；若组织树接口在 standalone 环境为空/403，字段降级只读展示（真机验收确认）
5. **mockup 排除三项**：§3 表（类型筛选/行级演示卡/类型与发布列）
6. **快照回填等价移植**：四函数逻辑逐条等价（含 timestamp_fallback+保留未确认差异），不改语义不做增强；提醒条文案按 legacy 两态（锁定/未锁定）

## 9. 实施注记（完工回填 2026-12-27）

- **门禁总账**：vitest 302=272+30（dimension-logic 19+dataset-snapshot-logic 11）；e2e 80=70+10（新 spec `dimension-permission.spec.ts` 10 用例+model-directory 用例 9 随转正更新）；tsc/eslint/stylelint 零错零警；build route-manifest 8 条不变；size-limit 25→28 条（维度页签 3.89KB/维度编辑台 2.57KB/权限页签 4.72KB，各 ≤20KB）
- **单测两败修复**：①`draftFromRow` 用例期望值笔误——`primary_key` 经 normalize 回退 `categorical` 正是被测语义，改断言；②`parseTimestamp` 守卫写反（`typeof value === 'string'` 应为 `!==`——数字分支已提前 return，原写法把全部字符串时间戳打成 null，timestamp_fallback 分支永不命中），修后 30/30
- **e2e 三处修**：①model-directory 用例 9 `soon-dimension` 断言改真实 `dimension-tab`+行渲染，`installModelRoutes` 补 queryDimension mock（页签转正后真实挂载）；②值设置模态导入开关 checked 由 invalidate→refetch 异步回写，`check/uncheck` 的即时状态校验误报「did not change its state」——改 `click()`+`toBeChecked` 轮询；且保存收尾中开关短暂 disabled，交互前 `toBeEnabled()`；③**新建数据集保存体回归**（全量 e2e 抓到）：快照后处理把空 map `descModelSnapshots:{}` 落进新建体 ext，破坏 P4a-2 恰键契约——补守卫「无既有基线（syncedSnapshots undefined）且解析结果空 map 时不落 ext 键」
- **类型与 lint 四修**：`AuthGroupRow.authRules` 类型少数组括号（`{...} & Record<string,unknown>` 写成单对象，`& [...]` 优先级坑）；`noUncheckedIndexedAccess` 下 `preserved[key]` 需 `?? ''`；permission-tab 删未用 import 两个；`dimensionRows/metricRows` 包 useMemo 稳定引用（react-hooks/exhaustive-deps 警告，同时删 dataset-editor-page 两处失效 eslint-disable）
- **编辑台 dirty 徽标补 `dimension-editor-dirty` testid**（对齐 dse-dirty 先例，e2e 依赖）
- **size-limit 首屏 270→271KB**：i18n 第七刀零首屏增量属实（zh-CN-dimension.ts 懒注册），+33B 来自 router 第五条 lazy 路由对象——刀内必要增量，如实放宽
- **真机只读验收 25/25**（admin/123456，memory 配方）：深链分流 `/webapp/model?domainId=1&tab=modelManage`→新控制台 3 行模型；模型详情四页签入口+维度页签转正（dim 1/2 行渲染+soon 移除）；编辑台深链 `/webapp/model/dimension/1/1/1` 分流+回填+保存禁用+AI 两按钮在场不点；值设置模态打开（种子无字典配置走空态）；权限页签邀请卡+授权卡渲染+保存禁用（dirty 门禁）；指标页签；数据集编辑台 `/webapp/model/dataset/1/1`+快照提醒条件渲染（种子描述一致 visible=0）；**写端点 0**——非 GET 全量审计仅遥测+queryDimension/queryMetric/dict data/conf query 四条查询语义 POST，种子零变更
- **真机注记**：`/webapp/model` 不带 domainId 时归位 `tab=overview&domainId=1`（domain-tab 全渲染），modelManage 页签断言需带 domainId；登录后端真相（勘误 memory 旧述）：`DefaultUserAdaptor.getUserWithPassword` 把提交 password 原文过 `AESEncryptionUtil.encrypt(PBKDF2+AES-CBC)` 与存储列直等比对——「密码须密文」实为必须提交 demo 明文的前端 ECB 串（ECB 串本身是 PBE 口令材料）；存储列=base64(固定 IV 'supersonic@bicom'+密文)，故所有用户列同前缀
- **parity 完工标注**：#6 维度页签+值设置、#7 权限页签、#10 维度编辑台——详见 functional-parity-table.md 三行（同日标注）
