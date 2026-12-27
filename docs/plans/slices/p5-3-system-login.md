# 任务包：P5-3 系统设置 + 登录切换（功能对照表 #17 本体 / #14 / 根切换点）

- 日期：2026-12-28
- 前置：P5-2 壳+账户模态组已完工（f3c498f00）；本刀为 P5 计划最后一刀
- 签字模式：用户预签（「结果文件，我都签字同意，不要再向我确认了」延续），签字点 AI 自主裁量并在此留痕

## 1. 范围

| 项 | 内容 | legacy 真源 |
|---|---|---|
| `/system` 页面本体 | 系统设置：GET/POST `/api/semantic/parameter`，admins 管理员 + parameters 按 module 分组渲染 + 依赖引擎 + 整包保存 | `pages/System/index.tsx`（285 行）+ `SemanticModel/utils.tsx:138 genneratorFormItemList` + `SystemConfigController.java` |
| `/login` 登录页 | name+password → POST `/api/auth/user/login`（data=token）→ localStorage → 跳转 | `pages/Login/index.tsx`（145 行）+ `Login/services.ts` |
| auth.ts 改向 | `redirectToLegacyLogin` → `redirectToLogin`（同 URL `/webapp/login`，落地换新控制台）+ 登录页自环守卫 | `app/auth.ts` |
| 根路径接管 | route-manifest 增 `'/'`、`'/system'`、`'/login'`（9→12 条）；`/webapp/` 根进入新控制台 | `ConsoleRouteService.java` |
| 壳导航放开 | `shell.nav.system` enabled:true（超管可见可点，非超管隐藏=legacy access 菜单过滤语义） | `shell-logic.ts` + Umi access |
| 权限门控 | `/system` loader 校验 superAdmin，非超管抛 401 Response → 壳 errorElement 401 分流（P5-2 产物复用） | routes.ts:211 `access=SYSTEM_ADMIN` |

## 2. 摸底摘要

**System 页（legacy `pages/System/index.tsx`）**
- GET `/api/semantic/parameter` → `SystemConfig{ id, admin, admins: string[], parameters: ConfigParametersItem[] }`；按 `item.module` groupBy 分组渲染卡片 + 右侧 sticky Anchor 锚点导航
- admins 字段 = `SelectTMEPerson`，实质= antd Select multiple，数据源 `getUserList`（`SelectTMEPerson/service.ts:17`），showSearch allowClear——手写多选组件等价迁移
- **依赖引擎**：`dependencies[]`（name/show.includesValue/setDefaultValue）。`excuteDepConfig`：可见性=所有依赖项 `show.includesValue` 含当前值（全true才显示）；级联默认值=取**最后一个**带 setDefaultValue 的依赖项，`targetValue=setDefaultValue[当前值]`，**仅用户变更时写入**（isInit 不写）
- 保存 = `form.validateFields()`（required 红字拦截）→ POST 整包 `{...configSource, admins: submitData.admins, parameters: configSource.parameters.map(item => submitData[name]!==undefined ? {...item, value: submitData[name]} : item)}`
- 字段类型（`genneratorFormItemList`，label=comment、tooltip=description、required 红字）：
  - `string` → Input（name==='password' 时密码框）；`password` → Password（visibilityToggle 除 name==='apiKey'）；`longText` → TextArea height 100
  - `number` → DisabledWheelNumberInput（滚轮失焦）；特例 `s2.parser.self-consistency.number` 值>1 时黄条提示（链 /agent 与 /llm，文案含 Token 消耗 N 倍）
  - `slider` → Slider min=start.value max=end.value step=unit marks=精确/随机（sliderConfig.text）
  - `bool` → Switch，wire 值恒字符串 `'true'/'false'`（getValueFromEvent/getValueProps 映射）；两个历史兼容名（s2.mapper.agent.top1-fallback.enable、s2.parser.rule.corrector.enable）label 带「历史兼容 · 不推荐」tag
  - `list` → Select，options=candidateValues（字符串或 {label,value}）；default → Input
- `System/constants.ts` 空文件（P0 已签删除清单漏网，本刀不补）；`System/UserManagement/` 已随 P5-2 迁毕（账户模态）
- 权限：路由 `access=SYSTEM_ADMIN`（getAuthCodes：superAdmin→授权码）；后端 Controller 无鉴权注解，门控纯前端

**Login 页（legacy `pages/Login/index.tsx`）**
- 表单 name+password，`encryptPassword`=AES-ECB('supersonic@2024')+Pkcs7——与 P5-2 `shell/crypto.ts encryptLoginPassword` 同款，直接复用
- 成功链：`postUserLogin`（POST `/api/auth/user/login`，**data 即 token 字符串**）→ `localStorage[AUTH_TOKEN_KEY]` → `queryCurrentUser` 刷 initialState → `history.push('/')`
- 注册按钮已被注释（index.tsx:121-123）、ForgetPwdForm 注释——**死 UI 不迁**（签字点 1）；register 端点已在 P5-2 用户管理迁毕
- legacy app.tsx:51 登录路径不拉 getCurrentUser——新 /login 同构放壳外，无 getCurrentUser 挂载调用，401 改向不自环

**切换点（`ConsoleRouteService.java` 再核）**
- 清单匹配=equals(route) || startsWith(route+'/')。`'/'` 条目仅 `equals('/')` 命中 `/webapp` 根，`startsWith('//')` 恒假——**根接管不吞任何子路径**（修正 P5-2 §10 勘误表述：当时风险判断过宽，实际 '/' 前缀只作用根自身；维持不登记的真实原因=登录/系统设置未迁，根跳 /model 后非超管与未登录体验不完整）
- `/chat`（P6）、`/tag`（已签下线）不受影响仍走旧应用；`ErrorPageConfig` 404 兜底逻辑不变；应急回退=`s2_console=legacy` cookie 或 manifest 回退
- 灰度 bucket / rollout-percent 机制不触碰

## 3. 签字点（AI 自主裁量留痕）

1. **注册入口不迁**：legacy 注册按钮注释死代码；忘记密码同。
2. **admins 多选**：手写 s2 多选组件（搜索+复选+已选 chips），数据源 getUserList，语义对齐 SelectTMEPerson。
3. **依赖引擎全量迁移**：显隐 + setDefaultValue 级联 + self-consistency 黄条 + 「历史兼容·不推荐」tag。
4. **根切换=manifest 增 `'/'`**：`/webapp/` 根进新控制台（index Navigate→/model）；回退手段=cookie 或 manifest。
5. **/system 门控=loader 抛 401**：非 superAdmin 深链/导航均落壳 errorElement 401 分流；超管导航项对非超管隐藏（legacy 菜单过滤语义）。

## 4. 实施分解

- `features/system/`：`api.ts`（SystemConfig/ConfigParameter 类型+getSystemConfig/saveSystemConfig）、`system-logic.ts`（groupByModule 保序 / evaluateVisibility / buildSaveBody / initFormValues / cascadedDefault）、`system-page.tsx`（+admins 多选、字段渲染器、锚点栏）、CSS `s2-system-*`
- `features/login/`：`api.ts`（postUserLogin）、`login-logic.ts`（sanitizeRedirect/buildLoginBody）、`login-page.tsx`、CSS `s2-login-*`
- `app/auth.ts`：改向 + `pathname` 已在 `/login` 时跳过改向（防登录接口 401 自环）；`shared/api/client.ts`、`api/client.ts`、`app-shell.tsx` 引用同步
- `app/router.tsx`：`/login` 壳外顶层路由（errorElement 复用 NotFoundPage）；`/system` 壳 children + superAdmin loader；`shell-logic.ts` system enabled
- `app/migrated-routes.ts`：+`'/system'` `'/login'` `'/'`（注释不用 ASCII 单引号——生成器按引号提取）
- i18n：`zh-CN-login-system.ts` 懒注册 + `zh-CN.ts` MessageKey 类型合并（零首屏增量）
- e2e P5-2 用例调整：顶栏用例 system 项断言从禁用态改为超管可用态

## 5. 测试规划

- vitest：`system-logic.test.ts`（分组保序/显隐/级联取最后 setDefaultValue/保存体合并未动项/初值含 admins）、`login-logic.test.ts`（redirect 清洗拒绝外域与 //、登录体 password=ECB 密文非明文）
- e2e `p5-system-login.spec.ts`：登录成功链（token 写入+跳 redirect）/失败呈现/空值不发请求；system 分组渲染/依赖显隐/级联/保存体（未动参数原样带 value）/非超管 401；顶栏 system 项超管可用
- 真机（standalone H2）：登录 admin/123456（auth 端点非业务写）；`/system` 只开不提交（保存 0 点击，红线）；根 `/webapp/` 接管核验；`s2_console=legacy` 回退核验；/chat 仍旧应用核验

## 6. 门禁预算

vitest 355→约 370；e2e 103→约 113；size-limit +2 条目（system-page/login-page 懒 chunk）→34；manifest 9→12 条；首屏 271KB 红线不动（本刀全懒 chunk）。
