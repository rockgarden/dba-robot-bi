# 控制台发布与遥测运维手册（P7 已单入口化；重构计划 §5.1 + telemetry-plan.md 的运维面）

- 状态：P7 单入口化改版（2026-12-28）；P1-6 原版灰度内容已随旧版下线退役
- 适用：发布与验证、交付现场应急、遥测日志巡检与周报

## 1. 分流开关（P7 已全部退役）

旧版共存期的四个开关——`s2.webapp.console` 总开关、`rollout-percent` 灰度比例、
`s2_console` 个人强制 cookie、`s2_console_bucket` 分桶 cookie——随
ConsoleRouteFilter/Service/Properties 删除而**全部失效**：单入口下
`/webapp/**` 导航一律 forward 新控制台，cookie 不再被消费（B.2 断言 4 实证）。

唯一回退手段：**回滚部署包**（见 §2）。

## 2. 回退手册

- **交付现场 / 自有环境**：回滚到上一版部署包（保留旧包即可，无需其他操作）。
  新控制台静态资源带内容 hash，回滚包自带配套 bundle，无缓存联动问题
  （index.html no-cache + assets immutable 策略不变，见 §4）。
- 极端情况需要摘除某条路由：从 `migrated-routes.ts` 清单移除（仅影响 router
  自检与清单漂移检查，不再影响服务端转发——P7 起 Spring 不按清单分流）。

## 3. 遥测通道（telemetry-plan.md P1 已实现）

- **端点**：`POST /api/telemetry/events`，匿名可写（清单在 `s2-config.yaml` 的 `s2.authentication.exclude.path`——注意该文件经 `spring.config.import` 引入，优先级高于 `application.yaml`，调整匿名路径只改这里）；请求体 ≤128KB（`TelemetryPayloadLimitFilter` 直回 HTTP 413，先于 Jackson 反序列化）；响应为 ResultData 信封，`data` = 接受条数。
- **日志**：`logs/telemetry.jsonl`，一事件一行；SizeAndTimeBased 滚动 `telemetry.YYYY-MM-DD.%i.jsonl.gz`（单文件 100MB、总量 `totalSizeCap=2GB`、保留 30 天，backend-fix-plan B2-5）。客户端事件（error/vitals/action）同文件；服务端 routing 打点已随分流器物在 P7 退役。
- **信封**：`{"serverTs":…,"ipHash":"8位hex","event":{…客户端原始事件…}}`；ipHash 为 IP 的 SHA-256 截断哈希（盐 `|telemetry`），不存原始 IP。
- **防御参数**（backend-fix-plan B2 加固，TelemetryController 内置，改代码生效）：批量 ≤20 条/请求、单条 ≤4096 字符（超限丢并记 `dropped:oversize`）、type 白名单 `{error,vitals,action}`（白名单外**占配额**但不入库不计数，按请求聚合记 `dropped:type`）、每 IP 每分钟 120 条**按事件原子收取**（批内配额不足只收剩余量并返回实际 accepted；超限记 `dropped:rate-limit`）。XFF 默认不信任（`s2.telemetry.trust-xff:false`，伪造 X-Forwarded-For 不换桶；接入可信反向代理后才置 true 取首跳）；限流表满（1 万 IP）仅清扫过期窗口条目、不清空存活配额，清后仍满则拒绝新 IP 计数。
- **脱敏边界**：客户端黑名单（token/password/secret/Bearer/prompt）命中即整条丢弃，只留 `[telemetry:redacted]` 计数；服务端不做内容解释。**运维侧不得把 telemetry.jsonl 转发到引入第三方系统时改变该边界。**

### 周报示例（jq）

```bash
# 各类事件计数
jq -r '.event.type' logs/telemetry.jsonl | sort | uniq -c

# 错误 Top5（5 分钟去重后）
jq -r 'select(.event.type=="error") | .event.message' logs/telemetry.jsonl | sort | uniq -c | sort -rn | head -5

# vitals p75（示例：LCP）
jq -r 'select(.event.type=="vitals" and .event.metric=="lcp") | .event.value' logs/telemetry.jsonl | sort -n | awk '{a[NR]=$1} END {print a[int(NR*0.75)]}'
```

（P1-6 版本中的 routing 决策分布、legacy 回退次数两条 jq 示例已随分流打点退役。）

## 4. 发布顺序（本次实测发现的陷阱，必须遵守）

1. **先部署新 dist，再打包**：`webapp/apps/console` 构建产物必须先复制到 `launchers/standalone/target/classes/webapp-next/`，然后 `mvn -pl launchers/standalone package`——assembly 会把 `target/classes` 现状打进 jar，残留旧 webapp-next 会随 jar 发布（2026-12-26 实测：jar 供旧 bundle 且不易察觉）。
2. **index.html 缓存策略（✅ 已落地，P2-1，2026-12-27；P7 语义不变）**：`WebConfig`（launchers/common）对 `/webapp-next/assets/**` 下发 `Cache-Control: max-age=31536000, public, immutable`，对 `/webapp-next/**`（含 index.html）下发 `Cache-Control: no-cache`。发布后浏览器总拿最新 index.html，hash 资源长缓存；不再需要 query 强刷。此前陷阱（静态资源无 Cache-Control → 启发式缓存 → 旧 index.html 引用已删 hash 404 白屏）由该策略根除。验收:`curl -sI http://<host>/webapp-next/index.html | grep -i cache-control` 应为 no-cache,assets 下任一 js 应为 immutable。
3. 验证：发布后 `curl -s http://<host>/webapp/任意路径 | grep -o 'index-[A-Za-z0-9_-]*\.js'` 比对 dist/index.html 的 hash 一致（P7 起任意导航兜底同一 index）。

## 5. 交付加固可选项

- 关闭契约输出（交付版若不对外提供 API 文档）：`springdoc.api-docs.enabled=false`（同时隐藏 swagger-ui）；自有环境保持开启以维持契约管线（P1-2）。
- 遥测若需整体静默：移除 s2-config.yaml exclude 中的 `/api/telemetry` 即拒绝匿名上报（客户端 fetch 静默失败，不影响业务），或日志侧直接不给 telemetryAppender 输出路径写权限。
- 日志盘容量：telemetry.jsonl 量级 = 页面错误 + 每次加载 1 条 vitals×N，自有环境每日 MB 级；SizeAndTimeBased 滚动（单文件 100MB / 总量 2GB / 保留 30 天，B2-5）已兜底极端洪水场景，无需额外归档。
