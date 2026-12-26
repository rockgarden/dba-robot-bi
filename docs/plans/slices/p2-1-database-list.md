# 切片任务包:P2-1 数源连接列表(`/database` 列表 + 删除)

- 状态:**完工,待验收提交**(2026-12-27 Wang Kan「同意执行」开工;§3 搜索/类型本地过滤按默认纳入)
- 日期:2026-12-26 | 计划归属:P2 连接配置试点(第一刀) | 参考:计划 §5.2、§6.2、§7.1

## 0. 六项输入齐备度(§6.2 缺一不开工)

| 输入 | 状态 |
|---|---|
| 1. 功能对照表行 | ✅ #15 `/database` 已签「保留(P2 试点)」 |
| 2. 能力矩阵行 | ✅ 见 §2 接口×交互表(矩阵未单列连接管理行,本表为准并回补矩阵) |
| 3. Mockup 锚点 | ✅ §2.8 数源配置视图(callout ⓻⓼);演示行为排除见 §3 |
| 4. 契约 | ✅ `/api/semantic/database/*` 10 路径已入 openapi.d.ts;fixture 见 §4 |
| 5. 状态清单与验收用例 | ✅ §5、§6(AI 草稿,签字即锁定) |
| 6. 模板引用 | 本切片为**首刀**,产出 `templates/slice` 初稿供 P2-2/P2-3 引用 |

## 1. 范围

**做**:列表展示(见 §2 列)、行内删除(Popconfirm)、编辑权限门控、四态(加载/空/错误/正常)、遥测埋点、深链分流、Playwright e2e 基建 + 本切片关键路径、`templates/slice` 初稿、**前置:静态资源缓存策略**(发版白屏隐患,ops-runbook §4.2)。

**不做**(随 P2-2):创建/编辑弹窗、连接测试(旧实现在编辑弹窗内)、SQL 编辑抽屉(Mockup §2.10 免建表数据源)。**不做**:右侧编辑台联动(见 §3)。

## 2. 接口 × 交互(以契约为准)

| 交互 | 接口 | 契约证据 |
|---|---|---|
| 列表 | `GET /api/semantic/database/getDatabaseList` | data: DatabaseResp[] |
| 删除 | `DELETE /api/semantic/database/{id}` | 路径参数 id |

DatabaseResp 表格用字段:`id` `name` `type` `createdBy` `description` `updatedAt`(dayjs 格式化)+ `hasEditPermission`(操作列门控)。

**安全注记**:DatabaseResp 含 `password` 字段(能力矩阵 §8 已记后端整改项)。本切片:列表不渲染该字段、console 不打印该字段;P2-2 编辑台不回显,等后端脱敏整改落地。

## 3. Mockup 锚点与排除(docs/ui/supersonic_redesign_mockup.html §2.8)

- ⓻ 页头:标题 + 「共 N 个连接」徽标 + 搜索框 + 类型筛选 + SQL 编辑入口 + 新建连接。**SQL 编辑/新建按钮 P2-1 渲染为占位禁用态?否——按「不做」直接不渲染**,页头保留标题+计数徽标;搜索/类型筛选为 Mockup 带入、旧版没有,契约无服务端筛选参数(全量小表),**本地过滤是否纳入 P2-1 待签字确认**(默认:纳入,前端本地过滤)。
- ⓼ 表格列:ID/连接名称/类型/描述/创建人/更新时间/操作——与旧实现一致,按此实现。
- **演示行为排除**:「选中行加载到右侧编辑台(440px 右栏)」是编辑台联动,P2-2 实现,P2-1 行点击无操作。

## 4. 契约 fixture(MSW,脱敏)

新建 `src/mocks/` MSW 基建(计划 §6.2 输入 4):`getDatabaseList` 返回 3 条脱敏样例(不含真实 host/用户名,password 置空串),覆盖 `hasEditPermission` true/false 各一条;`DELETE {id}` 成功与失败两档。单测与 Playwright 本地模式共用。

## 5. 状态清单(§4.1 逐项)

| 状态 | 表现 |
|---|---|
| 加载中 | 表格骨架(antd Skeleton/spin) |
| 空 | Empty 组件 + 引导文案(无「新建」按钮,P2-2 前不留死链) |
| 加载失败 | 错误态 + 重试按钮 + `action('database.load','fail')` |
| 正常 | 表格;页头计数徽标 = data.length |
| 删除确认中 | Popconfirm 二次确认(ok=是/cancel=否,与旧版一致) |
| 删除中 | 行级 loading,防重复提交 |
| 删除失败 | `message.error(msg)` + 列表不变 + `action('database.delete','fail')` |
| 删除成功 | 列表刷新 + `action('database.delete','success')` |
| 无编辑权限 | 该行操作列渲染空(与旧版 `hasEditPermission` 门控一致) |

## 6. 验收用例(Given/When/Then,QA 锁定前 AI 草稿)

1. Given 存在 3 条连接,When 打开 `/database`,Then 渲染 3 行,列与格式化(更新时间 `YYYY-MM-DD HH:mm:ss`)正确,页头徽标「共 3 个连接」。
2. Given 列表为空,When 打开,Then 空态可见。
3. Given 接口 500,When 打开,Then 错误态 + 重试可用,telemetry 收到 `action database.load fail`。
4. Given 可编辑行,When 删除→确认,Then 发出 DELETE 且成功后列表刷新为 2 行;When 取消,Then 无网络请求。
5. Given 删除失败,Then message 错误提示、列表不变、`action database.delete fail`。
6. Given `hasEditPermission=false` 行,Then 操作列渲染空。
7. Given 渲染完成,Then DOM 不含 password 值(脱敏红线断言)。
8. Given 直接访问 `/webapp/database` 深链,Then Spring 分流进新壳(route-manifest 含 `/database`)。
9. Playwright 关键路径:用例 1+4 进 CI(P2 退出门槛「关键路径 e2e」)。

## 7. 交付物与 DoD(§7.1)

- 路由:`/database` 入 migrated-routes.ts(清单 3→4,route-manifest 同步,构建脚本断言过);页面懒加载独立 chunk,不进首屏预算(size-limit 新增 database chunk 预算项,首屏 270KB 不动)。
- 代码:`features/database/`(api + hooks + page)、MSW 基建、`templates/slice` 初稿(结构:范围/接口/状态/用例/DoD 逐项可复制)。
- 基建前置:**缓存策略落地**(index.html no-cache,assets immutable)——先于本切片可发布。
- 遥测:§5 埋点齐;错误路径可从 telemetry.jsonl 验证。
- 测试:组件单测(状态机)+ MSW 集成测 + Playwright 用例 1/4;lint/typecheck/test/build/size/audit 门禁全绿。
- 回退:分流清单驱动——出问题 `s2_console=legacy` 或清单移除 `/database`,零部署回退。

## 8. 后续

- P2-2 任务包(编辑台+连接测试+SQL 编辑)在本切片模板定稿后起草;P2-3 `/llm` 同。
- 矩阵回补:连接管理接口行补进 capability-matrix.md(随本切片 PR)。

## 9. 实施注记(2026-12-27 完工回填)

- **组件选型偏离**:签字写「Popconfirm 二次确认」,实施为**行内两步确认**(删除→确认/取消)。原因:manualChunks 把 antd 全量归入 vendor-antd 首屏包,懒加载页新增 Popconfirm 会顶爆 vendor-antd 155KB 预算(size 门禁实测拦截过同类 +3.96KB);GWT 用例 4 语义等价(取消无请求/确认发 DELETE)。页面零新增 antd 组件:表格/输入/筛选为原生元素 + token 样式,message 走已入包的 `App.useApp()`。
- **预算**:vendor-query 子项 10→12KB(列表页启用 refetchQueries 等 query client 路径,+1.63KB);首屏总账实测 **264.89KB / 270KB 签字预算**,总账不动,属子项内部调整。数源列表懒加载 chunk 2.01KB(预算 20KB)。
- **MSW 坑**:delete handler 必须有状态副本(rows.splice)——无状态 handler 下 refetch 重新渲染被删行(单测用例 4 曾因此失败);e2e 的 page.route 版同语义,注册顺序利用 LIFO(最精确的 getDatabaseList 模式最后注册);遥测 POST 需兜底 handler 消未匹配告警。
- **测试工程**:vitest 默认 glob 会把 `e2e/*.spec.ts` 当单测跑(exclude e2e/**);`tsconfig.e2e.json` 为独立非 composite 工程(挂 references 会 TS6307 传染整个 src 闭包),typecheck 脚本串联两工程。
- **安全红线落实**:列表不渲染 password 列;单测 fixture 自检(password='')+ 用例 1 断言 DOM 无 password 值。
- **e2e 基建**:`@playwright/test` ^1.66.1 + chromium(npmmirror binary 镜像);dev server 8794 + `reuseExistingServer`;用例 1/4 通过(浏览器真实渲染链路),用例 8(深链分流)留部署验收 curl/browser 验证。
