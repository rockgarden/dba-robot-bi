# 遥测方案（P0 §10 交付物；实现在 P1）

- 日期：2026-12-26
- 状态：已签字（2026-12-26，Wang Kan 同意方案；P1 按本文实现）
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
| 分流打点 | path、decision(new\|legacy\|cookie-override\|bucket)、rolloutPercent、ts | **服务端直采**：ConsoleRouteService/Filter 打点进日志，与前端版本无关，P1 与分流单测同批加；`s2_console=legacy` 命中即「legacy 回退次数」 |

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
