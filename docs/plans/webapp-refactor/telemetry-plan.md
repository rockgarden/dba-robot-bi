# 遥测方案（P0 §10 交付物；实现在 P1）

- 日期：2026-12-26
- 状态：已签字（2026-12-26，Wang Kan 同意方案；P1 按本文实现）。**P7 注记（2026-12-28）**：§2 「分流打点」事件随 ConsoleRouteService/Filter 删除而退役（error/vitals/action 三类客户端事件照常有效）；ops-runbook.md 对应 jq 示例同步移除。
- 关联：webapp-refactor-plan.md §7.2 可观测性行、§7.1 DoD「错误上报检查」、能力矩阵 §5 可观测性缺口
- 约束：客户自部署（D2）——不依赖外部 SaaS，上报走产品自身后端

## 1. 数据通道

新控制台 → Spring Boot 上报端点（P1 在 launchers/common 新增，路径 `/api/telemetry/**`，
匿名可写、限流），后端原样落日志文件（JSON 行），日志由现有运维采集；P1 不建库不做看板，
先用 grep/jq 出周报。旧版应用不回溯埋点（冻结），基线数据手工测录。

## 2. 事件契约（P1 实现时按此表，字段全部必填）

| 事件 | 字段 | 触发 |
|---|---|---|
| `error` | message(≤200)、stack(≤1000，仅 warn 级)、route、release、ua、ts | window.onerror / unhandledrejection / ErrorBoundary；按 message 哈希 5 分钟去重 |
| `vitals` | metric(lcp\|inp\|cls\|fcp\|ttfb)、value、route、release、ua、ts | web-vitals 库（独立懒加载 chunk，不进首屏） |
| `action` | name、status(success\|fail\|cancel)、durationMs、ts | 切片内 `telemetry.action()` 显式埋点；关键操作清单写在各切片任务包（如：保存助理、发布版本、执行 SQL、保存数据源） |
| 分流打点 | path、decision(new\|legacy\|cookie-override\|bucket)、rolloutPercent、ts | **服务端直采**：ConsoleRouteService/Filter 打点进日志，与前端版本无关，P1 与分流单测同批加；`s2_console=legacy` 命中即「legacy 回退次数」。**〔P7 退役〕** 打点器物已随分流删除，本行仅存档 |

## 3. 脱敏红线（硬性，对齐计划 §0 与能力矩阵安全整改项）

- 错误采集**不**上报：prompt 内容、密钥/token 值、URL query 中的凭证、用户个人信息；
- message/stack 先过黑名单正则（`token`、`password`、`secret`、`Bearer`、prompt 字段名）命中即整条丢弃并计 `error.redacted`；
- 不做全量 DOM/行为录制；采样：错误 100% + 去重，vitals/action 100%（自有环境量小）+ 服务端限流防风暴。

## 4. CI/验收接入

- 切片 DoD（§7.1）已含「错误上报检查」：新切片的加载/失败路径必须有 `action` 埋点，PR 模板勾选；
- P1 验收：standalone 启动后 e2e 触发一次可验证的上报（错误 + vitals + 一个 action），日志出现三条记录即通过。

## 5. 交付节奏

| 阶段 | 内容 |
|---|---|
| P0（本文档） | 事件契约、脱敏红线、通道决策 |
| P1 | 上报端点 + `features/telemetry`（web-vitals 懒加载）+ 分流服务端打点 + e2e 验证 |
| P2+ | 各切片按任务包埋 `action`；周报脚本（jq 汇总 p75/成功率/回退次数） |

## 6. P1 实施记录（2026-12-26）

按本方案实现并验收通过；验收标准见 §4，e2e 实测 logs/telemetry.jsonl 出现 routing + vitals(ttfb) + error + action 共 4 类记录（另有 1 条 curl 端点探针）。

**后端**：`TelemetryController`（launchers/common，通道不做解释：envelope `{serverTs, ipHash, event}`，批量 ≤20 条/请求，单条 ≤4096 字符，每 IP 每分钟 120 条固定窗口限流，ipHash=SHA-256 截断 4 字节）；`ConsoleRouteService` 重构出 `Decision` record 并在每次决策后打点；logback `telemetryAppender` 直写 `logs/telemetry.jsonl`（日滚 .jsonl.gz，保留 30 天）；分流打点单测 6 个（ListAppender），launchers/common 共 33 测全绿。

**前端**：`features/telemetry/`（redact.ts 黑名单整条丢弃 + telemetry.ts 去重 5 分钟/keepalive 上报/`window.__telemetry` e2e 钩子 + vitals.ts dynamic import——web-vitals 6.2.3 独立 chunk 3.63KB gzip 不进首屏）；`AppErrorBoundary` 兜底渲染错误（纯 HTML fallback，不依赖可能正是崩溃源的 antd，实测该选择把 vendor-antd 从 159.2KB 拉回 147.5KB）；size 门禁全绿（首屏合计 261.67/270KB）。

**实施中发现的两个环境陷阱（运维与发布必读）**：
1. **匿名清单的真实生效点在 `s2-config.yaml`**：该文件经 `spring.config.import` 引入，优先级高于 `application.yaml`，同名 `s2.authentication.exclude.path` 会整体覆盖后者；`/api/telemetry` 已加入其 exclude 列表，application.yaml 中的同键配置已删除避免双源。以后调整匿名路径清单只改 s2-config.yaml。
2. **assembly 会把 `target/classes/webapp-next` 的历史残留打进 jar**：本次验证时 jar 内是上一轮的旧 bundle（浏览器又因 Spring 静态资源无 Cache-Control 而启发式缓存了旧 index.html，双重叠加）。发布顺序必须是「先部署新 dist 到 `launchers/standalone/target/classes/webapp-next/`，再 `mvn package`」；index.html 的缓存策略问题记入 P1-6 运维文档。
