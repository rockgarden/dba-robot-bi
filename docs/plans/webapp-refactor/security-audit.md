# 前端依赖安全审计分级（P0 §10「审计分级并指定 owner」）

- 日期：2026-12-26
- 方法：`pnpm audit --registry=https://registry.npmjs.org/`（npmmirror 无 audit 端点，单次绕回；仓库根 `webapp/`，lockfile 口径）
- 状态：已签字（2026-12-26，Wang Kan 同意分级与处置计划；§4 处置清单随即执行）
- 范围说明：本文只覆盖 npm 依赖；Java 侧依赖审计（OWASP dependency-check）未跑，转后端整改清单提示，owner 后端

## 1. 总量

| 口径 | 数量 | critical | high | moderate | low |
|---|---|---|---|---|---|
| 生产依赖（--prod） | 87 | 2 | 41 | 38 | 6 |
| 全量（含 dev/构建链） | 388 | 20 | 167 | 163 | 38 |

**新控制台 `apps/console` 无任何命中**（全部路径都在 `packages/supersonic-fe` 与 `packages/chat-sdk`）——新栈依赖面干净，存量问题随旧版冻结、P7 删除。

## 2. 分级原则

1. **运行时可触达**（页面加载即引入的库）> **构建/开发链**（eslint/webpack/rollup）；
2. critical/high 必须处置（补丁级升级或书面豁免），moderate 记录待随切片处理；
3. 旧版已冻结（D1）：只接受**无 API 变化**的补丁级 overrides，每项升级后必须过旧工程 `tsc --noEmit` + 冒烟；整体消除靠 P7 删除，不做大版本迁移。

## 3. critical/high 聚类与处置

| 聚类 | 路径 | 影响 | 分级 | 处置与 owner |
|---|---|---|---|---|
| axios（约 30 条 advisory 汇聚） | `chat-sdk` 直接依赖（0.x） | 运行时 HTTP 库，影响面最大 | high | **owner：前端（默认 Wang Kan，待签字）**。chat-sdk 仅内部两个调用方（D5 已决），P6 chat-ui 收口时统一升 axios 1.x；P0/P1 不动旧链（升级是破坏性变更，违背冻结原则） |
| cross-spawn（命令注入，Windows） | `supersonic-fe>cross-env` | 构建链，本机 Windows 可触达 | **critical** | **owner：前端**。P0 即钉 `cross-spawn` overrides（纯补丁，无 API 变化）；2026-12-26 新 advisory 后钉 7.1.1（§4-4） |
| maplibre-gl（XSS） | `supersonic-fe>insights-flow>@ant-design/charts>@antv/l7` | 运行时，但仅地图组件渲染时触达；SuperSonic 未用地图页面 | **critical** | **owner：前端**。豁免升级（补丁需升 l7/maps 整链，破坏冻结）；书面豁免理由：无地图使用面；P7 随 charts 链删除 |
| minimatch / brace-expansion / js-yaml / flatted | `supersonic-fe>eslint-config-*` | 开发链 | high | **owner：前端**。随下一次 workspace 依赖维护升 eslint 链时一并消除；不单独动 |
| rollup / serialize-javascript / compression-webpack-plugin / terser / webpack | umi 构建链 | 构建期 | high/moderate | **owner：前端**。umi 4 由框架锁定，不可单独升；豁免（构建期、输入可信），随 umi 升级路线走 |
| lodash / lodash-es / immutable / js-cookie / d3-color / node-fetch / fast-loops | x6 / ahooks / react-split 等传递依赖 | 运行时，需特定 API 触发 | high | **owner：前端**。P0 钉无 API 变化补丁：lodash `>=4.18.0`、lodash-es、js-cookie `>=3.0.7`、d3-color `>=3.1.0`、node-fetch `>=2.6.7`（均 patch/minor 位）；immutable/x6 链豁免（x6 仅死代码引用，P7 删） |
| path-to-regexp（回溯拒绝服务） | `supersonic-fe` 直接/传递 | umi 路由匹配，运行时 | high | **owner：前端**。钉 `path-to-regexp@3.3.0`（同 major 补丁位）；升级后旧工程 tsc + 登录/路由冒烟 |

## 4. P0 处置清单（已执行 2026-12-26）

1. ✅ `webapp/pnpm-workspace.yaml` overrides 追加（scoped 到受影响范围，实际钉版均已发布 >12h）：`cross-spawn@>=7.0.0 <7.1.0 → 7.1.0`、`path-to-regexp@>=2.0.0 <3.3.0 → 3.3.0`、`lodash|lodash-es@<=4.17.23 → 4.18.1`、`js-cookie@<=3.0.5 → 3.0.8`、`d3-color@>=1.0.2 <3.1.0 → 3.1.1`、`node-fetch@<2.6.7 → 2.6.13`；执行中追加复跑发现的同原则两项：`qs@<6.16.1 → 6.16.1`、`decode-uri-component@<=0.5.0 → 0.5.1`；
2. ✅ 重装 + 旧工程 `tsc --noEmit` = 0 错误 + 全量重建通过（见下复跑记录）；
3. ✅ `pnpm audit --prod` 复跑：**87 → 69 项（critical 2→1，high 41→33，moderate 38→31，low 6→5）**；critical 仅剩书面豁免的 maplibre-gl；high 剩余全部在已登记聚类（axios 24 → P6 升 1.x、eslint 链 brace-expansion/js-yaml/minimatch/flatted → 随依赖维护、umi 构建链 webpack/serialize-javascript/rollup → 豁免、immutable/x6 → P7 消失）；
4. ✅ CI 依赖审计门禁（计划 §7.2）：已落地 `webapp/scripts/audit-gate.mjs`（prod high/critical 非白名单即失败）+ 豁免白名单 `audit-exemptions.json`（与 §5 登记一致），接入 ubuntu-ci console job。**门禁首跑（2026-12-26）即捕获 P0 复测后新披露的 4 条 high**：cross-spawn 新 advisory（<7.1.1 命令注入）、browserslist ×2（<=4.28.6 内存增长/原型写入）、fast-loops（<1.1.4 原型污染）——按同原则补钉 `cross-spawn → 7.1.1`、`fast-loops@<1.1.4 → 1.1.4`、`browserslist@<=4.28.6 → 4.28.7`，audit 69 → **65 项**（high 33→29），旧工程 tsc 0 错误、console typecheck/build 通过（三枚均为构建链/死代码路径补丁，不触碰运行时 bundle）。

## 5. 豁免登记

| 项 | 理由 | 有效期 |
|---|---|---|
| maplibre-gl（critical） | 无地图使用面；升补丁需动 @antv/l7 整链 | 至 P7 charts 链删除 |
| umi/webpack/rollup 构建链 | 构建期输入可信；框架锁定版本 | 至 umi 升级 |
| x6→lodash-es | x6 仅死代码引用（已签字删除） | P7 生效即消失 |

## 6. 复测记录（2026-12-26，签字后处置执行）

| 步骤 | 结果 |
|---|---|
| 重装（overrides 生效） | ✅ 21–23 s，EXIT=0 |
| 旧工程 `tsc --noEmit` | ✅ 0 错误 |
| 旧工程全量重建 | ⚠️→✅ 钉版重装后 `pnpm run build` 失败：重装破坏了 `packages/@umijs/max/bin/max.js` 的 .bin shim（"Cannot find module ...max.js"，非钉版依赖问题）。改直调 `node node_modules/@umijs/max/bin/max.js build`（REACT_APP_ENV=prod APP_TARGET=opensource）→ 92 s EXIT=0；lodash 4.17→4.18、path-to-regexp 3.x 补丁、qs 6.16.1 等钉版不破坏构建 |
| 登录/列表页冒烟 | ✅ 通过（standalone classpath 直启 + 钉版重建的 dist 部署到 `launchers/standalone/target/classes/webapp/`）：/webapp/login 渲染、admin/123456 登录成功、认证后数据集管理列表页完整渲染（表格数据正常） |
| audit 复跑 | ✅ 87 → 69 项；critical 仅剩豁免项 maplibre-gl |
| audit 门禁首跑补钉（2026-12-26 晚） | ✅ 新披露 cross-spawn/browserslist×2/fast-loops 4 条 high 补钉后 69 → 65 项；旧工程 tsc 0 错误、console typecheck/build 通过 |

## 7. 复审节奏

月度升级 + 安全补丁（计划 §7.2 依赖行）：每月首周复跑 audit，新 critical/high 按本文分级原则处置并追加记录到 §3 表格。
