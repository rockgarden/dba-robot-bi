# 切片任务包:P2-2 数源编辑台(`/database` 新建/编辑 + 连接测试 + SQL 抽屉)

- 状态:**AI 初稿,待签字**(2026-12-27 Wang Kan「确认」起草;本包状态清单与用例为 AI 草稿,签字即锁定)
- 日期:2026-12-27 | 计划归属:P2 连接配置试点(第二刀) | 模板:`docs/plans/templates/slice.md`(首刀 P2-1 已定稿) | 参考:计划 §5.2、§6.2、§7.1

## 0. 六项输入齐备度(§6.2 缺一不开工)

| 输入 | 状态 |
|---|---|
| 1. 功能对照表行 | ✅ #15 `/database` 已签「保留(P2 试点)」——本切片为同路由的第二步,不新增路由 |
| 2. 能力矩阵行 | ✅ 接口×交互表见 §2;password 现状泄露已记矩阵 §8 后端整改(本切片前端红线见 §2 注记) |
| 3. Mockup 锚点 | ✅ §2.8 ⓻⓼(右侧编辑台联动,P2-1 已注记留待本切片);§2.10 SQL 编辑抽屉 |
| 4. 契约 | ✅ 5 个接口全在 openapi.d.ts(fixture 扩展 `src/mocks/`,见 §4) |
| 5. 状态清单与验收用例 | ✅ §5、§6(AI 草稿,签字即锁定) |
| 6. 模板引用 | ✅ `templates/slice.md` |

## 1. 范围

**做**:
- 行点击 → 右侧编辑台加载详情并回填(P2-1 遗留联动;权限门控:无 `hasEditPermission` 行不可进编辑态)
- 页头「新建连接」入口(P2-1 按「不做」未渲染,本切片渲染)
- 动态表单:`GET getDatabaseParameters` 返回按类型分组的参数清单(`DatabaseParameter[]`:name/comment/placeholder/value/dataType/require/candidateValues),按 require/dataType 渲染校验
- 连接测试按钮:`POST testConnect` → `data:boolean`,成功/失败 message + 遥测
- 保存:`POST createOrUpdateDatabase`(新建与编辑同端点)
- **密码不回显红线**(见 §2 安全注记,替代旧版 `decryptPassword` 回显行为)
- SQL 编辑抽屉(Mockup §2.10 免建表数据源):CodeMirror 6 转正(ADR-0003 已定 CM6;`@codemirror/*` 已在依赖),`POST executeSql`(SqlExecuteReq `{id, sql}` required)+ 结果表格 + 错误态 + 遥测
- 编辑台/抽屉懒加载独立 chunk + size 预算项(首屏 270KB 不动)

**不做**:元数据浏览(`getDbNames/getTables/getCatalogs/getColumnsByName` 属数据建模域,后续切片);数据库删除(P2-1 已做);权限配置(admins/viewers 字段透传原值,不渲染编辑器——旧版也无此编辑器);Mockup 演示行为(装饰动画)不实现。

## 2. 接口 × 交互(以契约为准)

| 交互 | 接口 | 契约证据 |
|---|---|---|
| 详情回填 | `GET /api/semantic/database/{id}` | data: DatabaseResp |
| 动态表单参数 | `GET /api/semantic/database/getDatabaseParameters` | data: `Record<type, DatabaseParameter[]>`(旧版实现按 key 遍历) |
| 连接测试 | `POST /api/semantic/database/testConnect` | body: DatabaseReq → data: boolean |
| 保存 | `POST /api/semantic/database/createOrUpdateDatabase` | body: DatabaseReq |
| SQL 执行 | `POST /api/semantic/database/executeSql` | body: SqlExecuteReq `{id, sql}` required(sqlVariables/limit 可选) |

**安全注记(红线,签字确认)**:DatabaseResp.password 回传为 **AES 密文**。① 编辑台**不回显密码**(占位符「留空保持原密码」)——旧版 `DatabaseCreateForm.tsx:60` 的 `decryptPassword` 回显行为**不迁移**;② 提交时仅当用户输入了新密码才 `encryptPassword` 后随表单上送,未输入则**不带 password 字段**(后端语义待 P2-2 开工首日验证:空串 vs 缺字段,以实测为准并注记);③ console 不打印 password;④ 前端不实现任何解密路径。后端脱敏整改(列表不回传 password)仍在矩阵 §8 清单,不阻塞本切片。

## 3. Mockup 锚点与排除(docs/ui/supersonic_redesign_mockup.html §2.8/§2.10)

- ⓻ 页头:本切片补「新建连接」按钮(P2-1 起即预留样式位);搜索/类型筛选已上线。
- ⓼ 表格行点击:加载详情到右侧编辑台(Mockup 440px 右栏);小屏(<960px)降级为全屏抽屉——Mockup 无此交互,为响应式补充,随实施注记。
- §2.10 SQL 编辑抽屉:编辑台内「SQL 查询」入口打开;结果以表格呈现(行数上限走 `limit` 字段,默认 100);**演示行为排除**:Mockup 中的自动补全浮层/多标签页不实现(单标签)。

## 4. 契约 fixture(MSW,脱敏)

扩展现有 `src/mocks/`(P2-1 基建复用):`GET {id}` 返回脱敏详情(password='' 密文占位);`getDatabaseParameters` 返回 2 组类型样例;`testConnect` 成功 true / 失败 code 500 两档;`createOrUpdateDatabase` 成功刷新列表(有状态副本,P2-1 教训);`executeSql` 返回小结果集 + 失败分支。单测(msw/node)与 e2e(page.route)共用。

## 5. 状态清单(计划 §4.1 逐项)

| 状态 | 表现 |
|---|---|
| 编辑台空闲 | 未选中行:右侧渲染引导文案(「选中连接或新建」),无表单 |
| 详情加载中 | 骨架 |
| 表单-新建 | 空表单 + 类型选择驱动参数区 |
| 表单-编辑 | 回填(密码除外) |
| 测试中 | 按钮级 loading,防重复 |
| 测试成功/失败 | message + `action('database.test','success'/'fail')` |
| 保存中 | 按钮级 loading,防重复 |
| 保存成功/失败 | message + 列表刷新(P2-1 同款)+ `action('database.save','success'/'fail')` |
| SQL 抽屉-执行中 | 按钮 loading |
| SQL 抽屉-结果/错误 | 结果表格 / 错误态 + `action('database.sql','success'/'fail')` |
| 无编辑权限 | 行点击仅可查看?**否——保持 P2-1 口径:无权限行点击不进编辑台**(无「查看态」需求,旧版一致) |

## 6. 验收用例(Given/When/Then,QA 锁定前 AI 草稿)

1. Given 已加载列表,When 点击可编辑行,Then 编辑台回填除密码外全部字段。
2. Given 编辑态,Then 密码输入框为空且占位「留空保持原密码」;DOM 不含密码密文(脱敏红线断言)。
3. Given 编辑态未输入密码,When 保存,Then 请求体不含 password 字段(② 语义验证后修正此断言)。
4. Given 新建态,When 填表→连接测试,Then POST testConnect 且按 data:true/false 提示。
5. Given 必填参数缺失,When 连接测试/保存,Then 表单校验拦截不发请求。
6. Given 保存成功,Then 列表刷新(新建出现新行/编辑行更新)+ 遥测 save success;失败则列表不变。
7. Given SQL 抽屉,When 输入 SQL 执行,Then POST executeSql `{id, sql}` 且结果表格渲染;空 SQL 禁止执行。
8. Given 无编辑权限行,When 点击,Then 不进编辑台(P2-1 口径)。
9. Playwright 关键路径:用例 2(密码红线)+ 用例 4(测试)进 CI;深链不变仍为 `/database`。

## 7. 交付物与 DoD(计划 §7.1)

- 代码:`features/database/`(editor 组件 + SQL drawer);CodeMirror 6 转正为正式依赖用法(spike 页保留对照);不新增顶级路由,清单仍 4 条。
- 预算:编辑台懒加载 chunk 独立预算项;CM6 共享模块随 Rollup 自动拆分,预算按实测落;首屏 270KB 不动。
- 测试:单测(表单状态机 + MSW 集成)+ Playwright 用例 2/4;六门禁全绿。
- 遥测:§5 埋点齐;telemetry.jsonl 可验。
- 回退:同 P2-1(清单驱动,本切片不触清单,组件级回退=行点击暂不进编辑台,一行开关)。

## 8. 后续

- P2-3 `/llm` 任务包(端点 `/api/chat/model/*`,JSON blob 编辑 UX 需产品决策)在本切片完工后起草。
- 后端整改项(P2 收尾前):DatabaseResp 列表不回传 password(矩阵 §8)——P2-2 前端红线先行为兜底。
