# P7 执行清单（收尾与旧版下线）

- 日期：2026-12-28
- 状态：**三批全部完工（2026-12-28）**。批次一（A1 旧前端链）、批次二（A2 Spring 单入口 + spike 清理 + 部署真机验收）、批次三（A3 文档复盘）均全绿收官；实测数据已回填各节。原稿=草案待确认（删除动作属计划 §6.1「旧代码删除：人工执行」）。**用户已确认**：①§5.1 口径=实质满足即刻执行；②spike 清理纳入批次二；③axios 1.21.1+poll 加固按授权续行（待追认，见计划 §12.3）。**追加：生产发布链实测完成+三脚本修复（见 B.4）**
- 依据：`docs/plans/webapp-refactor-plan.md` §5.1（部署形态与删除条件）、§5.2 P7 行（W16–20）、§4.2 注记（@antv/xflow 锁文件残留随 P7 消除）、§11 D5（旧 chat-sdk 同旧应用一并 P7 删除）、功能对照表（2026-12-26 签字 + 各切片完工注记）、security-audit.md §5 豁免登记（maplibre-gl 等「P7 随删除生效即消失」）

## 0. §5.1 删除条件核对与口径注记

计划原文（§5.1 发布与回退表）：自有环境删除条件=「100% 满 1 个发布周期，且无回退、无阻断缺陷」；交付版本=「版本 N 发布后再经 1 个发布周期（版本 N+1）无回退、无阻断缺陷」。

**现状核对（实质满足，日历窗口径差异需用户确认）：**

| 条件 | 现状 |
|---|---|
| 全量进入清单 | ✅ route-manifest 13 条（/console-spike×3 占位 + /database /llm /agent /plugin /model /metric /system /login /chat /）覆盖全部 21 行功能对照的已迁移路由（/chat 前缀一条覆盖桌面/mobile/external 三入口；/tag 已签下线不进） |
| 无回退 | ✅ 自 2026-12-26 起新版作为主入口开发验收，legacy 回退仅在双窗镜像对比与 cookie 回退实验中演练过，无真实回退事件 |
| 无阻断缺陷 | ✅ P0–P6 六阶段全部完工；全模块真机集成 25/25（it-real.mjs）、新旧同旅程对比 10/10、交互级对比 26/26 双绿（compare.mjs/compare2.mjs，零产品缺陷）；六门禁常态全绿（P6-4 收官：vitest 434 / e2e 149） |
| 观察窗 | ⚠️ 计划按 1–2 周发版节奏设了 1–2 个发布周期的日历观察窗；本仓库实际开发节奏为单自有环境（本机 standalone 9080 + GitLab CI），P0–P6 于 2026-12-26–28 集中完工，不存在版本 N/N+1 两个交付版本 |

**口径注记**：日历观察窗是 D2「1–2 周发版节奏」的派生物；本项目实际未走该发版节奏，全量真机验收与新旧对比测试（26/26 交互级双绿）实质覆盖了观察窗要兜的「无回退、无阻断缺陷」。按计划 §6.1，旧代码删除由人工签字执行——**本清单经用户确认即视为对删除条件的实质满足签字**。若用户认为需保留观察窗，P7 应改为「仅做 A3 文档批 + 冻结等窗」，A1/A2 两批顺延。
**确认记录（2026-12-28）**：用户选择「实质满足，即刻执行」+「spike 清理纳入批次二」，A1/A2/A3 三批按序执行完毕。

## A. 删除对象逐项清单

### A1 批次一：旧前端工程与构建链（源码 + 脚本 + CI + 依赖）——✅ 完工（audit 94→4 条、high+critical 47→0、豁免 12→0；lockfile -31118/+4652 行 frozen 幂等过；chat-ui axios 1.7.9→1.21.1 附带完成，见 B.1）

| # | 对象 | 规模 | 谁还引用它（证据） | 门禁影响预估 |
|---|---|---|---|---|
| 1 | `webapp/packages/supersonic-fe/` | 335 个 git 跟踪文件（src 391 个 ts/tsx/less/js） | 引用者仅剩：①`webapp/package.json` overrides+start-fe 脚本；②`assembly/bin/supersonic-build.sh/.bat` buildWebapp；③`.github/workflows/ubuntu-ci.yml` frontend job（GitHub Actions 格式，GitLab CE 不执行）；④`CLAUDE.md`/`README_DEV.md`/docs 历史文档（文字引用）。console/chat-ui 源码零 import（ESLint no-restricted-imports 强制，src 内仅注释性「证据出处」提及，注释保留不改语义） | 六门禁（console+chat-ui 域）**数量零变化**：typecheck 三个 tsconfig、lint 参数仅 `.`+`../../packages/chat-ui/src`、vitest/e2e 全部在 console/chat-ui。风险=lockfile 大瘦身引发 install 布局变化（用 --frozen-lockfile 复核） |
| 2 | `webapp/packages/chat-sdk/` | 145 个文件 | ①supersonic-fe（`config/config.ts:167` alias 指向 src、`package.json` workspace 依赖、`src/app.tsx:12` Copilot import）——随 #1 消失；②`webapp/package.json` 根依赖+overrides；③start-fe 系列脚本。D5 已决无外部使用方 | 同上，零变化 |
| 3 | `webapp/start-fe-prod.sh/.bat`、`start-fe-dev.sh/.bat`、`start-fe-pnpm-workspace-dev.sh/.bat` | 6 个脚本 | 内容即 legacy 构建链（chat-sdk build→pnpm link→supersonic-fe build→tar）；`assembly/bin/supersonic-build.sh:31` 调 start-fe-prod.sh | 无 |
| 4 | `assembly/bin/supersonic-build.sh` + `.bat`：buildWebapp 函数、packageRelease 的 webapp 打包段（tar 解包/mv webapp/`supersonic.config.json` 写入）、`service=webapp` 分支 | ~40 行/份 | `supersonic.config.json` 全仓无 Java/TS 读取者（grep 证实，仅 assembly 写入）；`service=webapp` 分支专供旧前端进 target/classes | 无（本批不动 Java） |
| 5 | `.github/workflows/ubuntu-ci.yml` frontend job（L40–77） | 1 个 job | GitLab CE 不执行 .github（.gitlab-ci.yml 注释证实），但文件在仓库内属「流水线引用」 | 无 |
| 6 | `webapp/package.json`：删 `dependencies.supersonic-chat-sdk` 与 `overrides['supersonic-chat-sdk']` | 2 处 | 依赖与 override 仅为 legacy link 流程服务 | install 后 lockfile 变化 |
| 7 | `webapp/pnpm-workspace.yaml`：删 `overrides['supersonic-chat-sdk']`；`allowBuilds.puppeteer-core` 条目（legacy CRA 测试链）可删 | 2 处 | override 显式指向 packages/chat-sdk；puppeteer-core 仅 supersonic-fe 依赖 | 无 |
| 8 | `pnpm-lock.yaml` 重生 | 大瘦身（legacy 树占大头） | — | install 后必须 `pnpm install --frozen-lockfile` 复核过（CI console-gates 用 frozen） |
| 9 | `webapp/scripts/audit-exemptions.json` 豁免清理 | 按重审结果 | security-audit.md §5 登记的到期条件：`maplibre-gl`（「P7 随 @antv/charts 链删除」）、`immutable`（x6 链）、`webpack`/`serialize-javascript`/`rollup`/`terser`/`compression-webpack-plugin`（umi 构建链）、`axios`（chat-sdk 0.x——P6 chat-ui 已用 axios 1.7.9，该豁免应已失效）预期随删除消失；eslint 链四项（brace-expansion/minimatch/js-yaml/flatted）与 `node-fetch`/`qs`/`decode-uri-component` 等以重跑 `node scripts/audit-gate.mjs`（回源 npmjs 一次）实测为准，豁免只删不增 | audit-gate 属 webapp/scripts，非六门禁；若剩余树出现新 high/critical 再按 security-audit §5 流程登记 |
| 10 | `webapp/.gitignore`：`supersonic-webapp.tar.gz` 两条目清理；`:16 /webapp` 条目核上下文（若为 legacy 产物目录） | 2–3 行 | legacy tar 产物 | 无 |

安全钉版 overrides（cross-spawn/path-to-regexp/lodash/js-cookie/d3-color/fast-loops/browserslist/minimatch 等）**本批全保留**：多数仍作用于 console 依赖树（lodash/qs/browserslist 等），删包后由 audit 重跑结果决定是否顺带清理，不做预判。

### A2 批次二：Spring 分流简化为单入口——✅ 完工（三主类+三测试类+legacy fixture 删除；WebConfig/ErrorPageConfig 单入口重写，launchers/common 测试 33→6；spike 清理随 #6 执行，manifest 13→10 条，vitest 434→433；真机验收 B.2 十项全过）

现状：`launchers/common` 的 `ConsoleRouteFilter`(68 行) + `ConsoleRouteService`(266) + `ConsoleRouteProperties`(30) + `WebConfig`(38) + `ErrorPageConfig`(85)，测试 `ConsoleRouteFilterTest`(115)/`ConsoleRouteServiceTest`(179)/`ErrorPageConfigTest`(104)/`RoutingTelemetryTest`(125)。

方案（真单入口，删除分流器物而非保留空壳）：

| # | 动作 | 细节 | 门禁影响预估 |
|---|---|---|---|
| 1 | 删 `ConsoleRouteFilter`、`ConsoleRouteService`、`ConsoleRouteProperties` 三个主类 | 单入口后无清单匹配/cookie/灰度分桶/分流打点；`s2.webapp.console` 配置键随之消失（grep s2-config.yaml/application.yaml 证实无显式配置，@Value 默认值内聚于 Properties 类） | launchers/common 主类 -364 行 |
| 2 | 删 `ConsoleRouteFilterTest`、`ConsoleRouteServiceTest`；`RoutingTelemetryTest` 按 routing 事件退役整删或改写（执行时按其内容定） | 其测试对象即被删类 | launchers/common 测试基线 33 例将减少（具体数以 mvn test 实测回填报告） |
| 3 | `WebConfig` 重写：删 `/webapp/**` → `classpath:/webapp/` 资源映射；`/webapp-next/assets/**`（immutable）与 `/webapp-next/**`（no-cache）保留；`favicon.ico` 位置改 `classpath:/webapp-next/`；view controllers：`/` redirect `/webapp/` 保留、`/webapp/` 与 `/webapp/**/{path:[^\.]*}` forward 目标改 `/webapp-next/index.html` | Vite `base: /webapp-next/` 不动（改 base 牵动构建/部署/e2e/文档，收益零——单入口指导航入口单指 new index） | Java 单测需绿 |
| 4 | `ErrorPageConfig` 重写：`SPA_INDEX_HTML` 改 `webapp-next/index.html`（保留存在性守卫防 Circular view path）；404/NoResourceFoundException 兜底一律新入口；`/webapp-next/**` 自身资源 404 保持 404 的分支保留 | 清单分支（isManifestRoute）随 Service 删除 | `ErrorPageConfigTest` 改写 3–4 例 |
| 5 | 分流打点退役：telemetry-plan.md §2「分流打点」行注记退役；`TelemetryController` 通道本体（error/vitals/action）**不动** | decision 字段失去 new/legacy/cookie-override/bucket 取值基础 | B2（遥测加固，backend-fix-plan §B2）范围=通道加固与统一信封，不依赖 routing 事件，不受阻 |
| 6 | （可选，随本批）删 console `/console-spike`×3 占位路由 + `pages/home`（若确认仅挂 spike）+ `pages/graph-spike` + `pages/editor-spike` + router 引用，`pnpm run manifest` 重生 | P0/P1 内部脚手架，旧应用无此路由；migrated-routes.ts 头注同步改写 | ⚠️ vitest 数量会减（home.test.tsx 用例数执行时确认），报告中说明原因=e2e/vitest 基线内含 spike 自检用例，非业务用例 |
| 7 | 部署与真机验收（见 §B.2 验收单） | 部署顺序坑照 ops-runbook §5.1：先更新 conf/webapp-next 再打包；dist-run 运行目录直接更新 | — |

### A3 批次三：文档与复盘——✅ 完工（CLAUDE.md/AGENTS.md/ops-runbook/telemetry/spring-spike/计划状态行+P7 行+§12 复盘/README_DEV.md 全部回填；历史文档按 #8 口径未回改）

| # | 对象 | 动作 |
|---|---|---|
| 1 | 根 `CLAUDE.md` | 前端段落重写：新工程 `webapp/apps/console`（Vite + React 19 + AntD 6 + TanStack Query + React Router 7；chat-ui 内部包），Node 22 LTS / pnpm 10+，六门禁命令（`pnpm --config.verify-deps-before-run=false run …`），架构树 `webapp/` 行改为 apps/console + packages/{chat-ui}；删除 UmiJS/pnpm dev 旧描述与 Node ≥16 残留（计划 §1.4 点名的过时项） |
| 2 | `webapp/apps/console/AGENTS.md` | 「不得 import 旧工程」条目改为旧工程已删除（P7）+ 保留历史缘由；legacy 字样逐条核对 |
| 3 | `docs/plans/webapp-refactor/ops-runbook.md` | §1 开关表删总开关/cookie/分桶三行（单入口后仅剩「回滚部署包」一种回退）；§2 回退手册改写为版本回滚；§3 周报删 `decision=cookie-override` legacy 回退次数行；保留缓存策略与部署顺序章节 |
| 4 | `docs/plans/webapp-refactor/telemetry-plan.md` | §2 分流打点行加退役注记（P7 单入口），§6 实施记录不回改 |
| 5 | `docs/plans/webapp-refactor/spring-routing-spike.md` | 文末加 P7 关闭注记（spike 器物随单入口移除，历史结论留档） |
| 6 | `docs/plans/webapp-refactor-plan.md` | 状态行与 P7 行回填完工注记（指向本清单）；附 P7 复盘小节 |
| 7 | `README_DEV.md`、`webapp/README_CN.md` | 核对其中 legacy 前端构建描述，改指新工程或加注记 |
| 8 | 历史文档**不回改**（口径）：`docs/user-management-design.md`、`docs/semantic-smart-description.md`、`docs/agent-q&a-pipeline.md`、`docs/todo.md`、`docs/plans/*` 其他历史计划、`.github/skills/*/SKILL.md`、console/chat-ui 源码内「legacy 证据」注释 | 均为历史记录/证据出处，保留原文；CLAUDE.md 更新后其引用不再指旧路径即可 |
| 9 | 复盘（计划 P7 行「文档和复盘」） | 写入 webapp-refactor-plan.md：①实际节奏 vs 计划排期（P0–P6 三天完工 vs W1–16——AI 编码+单评审人带宽下瓶颈全在验收与真机对比）；②机器护栏有效性（六门禁/ESLint 边界/audit 门禁拦下的实际问题）；③过程八坑沉淀（已入运维记忆与 AGENTS.md）；④遗留挂账：mockup 视觉全量对齐=P7 后新专项（计划非目标明文排除）、backend-fix-plan B2–B5、chat 会话 IDOR §8 挂账、深链前缀翻倍一次性未复现观察项 |

## B. 批次执行与验收

### B.1 批次一（A1）验收单——✅ 实测：install frozen 幂等过；audit-gate 重跑 4 条全部 moderate（advisory 94→4）；六门禁全绿（vitest 434 / e2e 150——e2e 基线较 P6-4 注记 +1 来自 B1-2 fa333ad74 追加 1 例，非本批增减）；真机冒烟零 pageerror

1. 删除后 `pnpm install --no-frozen-lockfile`（webapp/ 下，注意八坑：CI=true/EPERM/管道吞码）→ `pnpm install --frozen-lockfile` 复核幂等
2. `node scripts/audit-gate.mjs`（回源 npmjs）→ 按 §5 流程同步 audit-exemptions.json
3. 六门禁全量：`cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run typecheck && lint && test && build && size && e2e`（e2e 会清空 test-results，预期基线 149 不变——legacy 从未进 e2e）
4. 真机冒烟（9080 运行实例未动，属回归确认）：登录 → 语义建模/助理/指标/系统四页导航 + 一次 Chat 问答（headless Playwright 断言或 headed 手工路径）
5. 全绿后汇报，进批次二

### B.2 批次二（A2）验收单（真机，127.0.0.1:9080）——✅ 实测（2026-12-28 重部署后）：十项断言全过（root 302→/webapp/、七深链 200 同一 index hash `index-tgzbnE0-.js`、s2_console=legacy+bucket 双 cookie 仍进新控制台、assets immutable、no-such.js 404 保持、未知导航与带扩展名旧静态资源 404 兜底 index 200、favicon 200、api 面 200）；Playwright 登录+五页冒烟零 pageerror，/console-spike 落 404 呈现页

| # | 断言 | 预期 |
|---|---|---|
| 1 | `GET /` | redirect /webapp/ → 新 console index |
| 2 | `GET /webapp/`、`/webapp/model`、`/webapp/model/未知子路径` | 一律 200 新 index（hash 特征核对）——含原「清单外路径留旧版」语义位 |
| 3 | `GET /webapp-next/assets/<hash>.js` | 200 + `Cache-Control: immutable` |
| 4 | `GET /webapp-next/index.html` | 200 + `Cache-Control: no-cache` |
| 5 | `GET /webapp-next/assets/no-such.js` | 404（不兜底成 index） |
| 6 | `GET /api/…` 任一（如 /api/auth/user/login 探针） | 不受影响 |
| 7 | cookie `s2_console=legacy` + `GET /webapp/model` | **不再有回退语义**，仍进新 console（旧开关彻底失效的实证） |
| 8 | headed/headless 登录 + 业务页冒烟（模型列表/指标/Chat 一问） | 正常渲染 |
| 9 | `mvn -pl launchers/common test` 与 `-pl launchers/standalone package` | 绿 |
| 10 | 六门禁复跑 | 与批次一基线一致（若做了 #A2-6 spike 清理，vitest 减少量=spike 用例数并在报告说明） |

### B.3 批次三（A3）验收单——✅ 实测：`pnpm run manifest` 重生 10 条无漂移；纯文档变更不触六门禁（批次二收官时六门禁已全绿：vitest 433 / e2e 150）

纯文档：MD 变更不触六门禁；核对 `route-manifest.json`、`openapi/openapi.json` 无漂移（`pnpm run manifest` + git diff）。

### B.4 生产发布链实测（追加，2026-12-28）——✅ 全链绿：build.sh 三段真跑（buildJavaService mvn 全量 BUILD SUCCESS / buildConsole / packageRelease）、发布包布局断言过（{bin,conf,lib}+webapp-next、无 webapp/、无 supersonic.config.json、launchers-common jar 无 ConsoleRoute 类）、daemon.bat start→九项探针（/ 302、深链同 index hash `index-tgzbnE0-.js`、assets immutable、no-such.js 保持 404、SPA 兜底、favicon、API 面）→Playwright 登录冒烟（8 项导航+主题域树，零 pageerror）→stop 退净（taskkill 后无 java 残留、9080 释放）

**实测发现并修复三个脚本缺陷**（改动在工作树待提交）：

1. `supersonic-build.sh` packageRelease：webapp-next 落位由 release 根改 **conf/webapp-next**——原布局下 `supersonic-daemon.sh`（Linux 交付现场）classpath 仅 conf+lib，起服后无法以 classpath:/webapp-next/ 供站（bat 侧因 releaseDir 在 classpath 首位而侥幸可用）；修复后 sh/bat 两侧 classpath 天然覆盖，且与 dist-run 部署约定同构。
2. `supersonic-build.sh` packageRelease：补 zip 退出码校验（`|| exit 1`）——原样 zip 失败仍 rm 中间物=静默丢产物（打包重放时 shim off-by-one 实测暴露）。
3. `supersonic-daemon.bat`：删 `webDir=%releaseDir%\webapp` 死引用（P7 已删 webapp/ 的残留，此前被 classpath 首位 releaseDir 掩盖）。

测试环境注记：Git Bash 无 zip，以 powershell Compress-Archive shim 代理（zip 内反斜杠分隔符为 shim 特性，Linux 真 zip 为 `/`）；`MSYS_NO_PATHCONV=1` 会连 `//c` 一并禁转换（cmd 进交互模式），robocopy 参数需单斜杠；daemon.bat stop=taskkill 所有 java 进程（单服务环境安全）；h2 实测经显式 profile 实参绕开 `supersonic-env.sh/.bat` 内生产 PG 凭据。**PG 凭据处置（2026-12-28 定案实施）**：两 env 脚本已模板化（不再入库任何真实凭据），部署侧经环境变量或同目录 git-ignored 的 `supersonic-env.local.*` 注入，`S2_DB_TYPE` 未注入时显式缺省 h2（防空串 profile 覆盖 application.yaml）；git 历史仍可见旧凭据，建议运维侧轮换密码兜底。

## C. 明确不做（P7 范围外）

- mockup 视觉全量对齐（计划非目标明文排除 + P7 无视觉阶段；已定 P7 后新专项）
- Vite base 从 /webapp-next/ 改为 /webapp/（无收益，牵动面大）
- backend-fix-plan B2–B5（独立批次，B2 遥测不受分流退役影响）
- `.github/workflows/ubuntu-ci.yml` 整体废弃决策（GitLab CE 不执行它；本批仅删其中 legacy frontend job）
- 历史文档回改（见 A3#8 口径）
