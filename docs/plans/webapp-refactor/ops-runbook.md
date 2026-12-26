# 控制台灰度与遥测运维手册（P1-6；重构计划 §5.1 + telemetry-plan.md 的运维面）

- 状态：P1-6 交付（2026-12-26）
- 适用：自有环境灰度/回退、交付现场应急、遥测日志巡检与周报

## 1. 分流开关

| 开关 | 配置/操作 | 生效范围 | 说明 |
|---|---|---|---|
| 总开关 | `s2.webapp.console=legacy` | 整个服务，重启生效 | **一键回退**：全部导航回旧控制台，无需重新部署、无需清 cookie |
| 灰度比例 | `s2.webapp.console.rollout-percent`（0–100） | 整个服务，重启生效 | 仅 `auto` 模式；<100 时按 sticky 分桶 |
| 个人强制 | cookie `s2_console=next` / `=legacy` | 单浏览器 | 应急试用/个人回退，优先级高于比例 |
| 分桶 cookie | `s2_console_bucket`（0–99，服务端下发，365 天） | 单浏览器 | 同一浏览器始终落在同一桶；删除该 cookie 会重新分桶 |

优先级：`s2_console` cookie > rollout-percent（含分桶）> 清单匹配。`legacy` 总开关直接短路一切。

## 2. 回退手册

- **交付现场**：配置 `s2.webapp.console=legacy` 后重启。缺陷按补丁版本修复，下一版本再放开。
- **自有环境**（计划 §5.1 档位）：降低 `rollout-percent` 或设 0；单人用 cookie `legacy`；极端情况从 `migrated-routes.ts` 清单移除路由（需随构建生效，最后手段）。
- **判定回退效果**：见 §3 周报的 `decision=cookie-override` 行数——`s2_console=legacy` 的命中即「legacy 回退次数」。

## 3. 遥测通道（telemetry-plan.md P1 已实现）

- **端点**：`POST /api/telemetry/events`，匿名可写（清单在 `s2-config.yaml` 的 `s2.authentication.exclude.path`——注意该文件经 `spring.config.import` 引入，优先级高于 `application.yaml`，调整匿名路径只改这里）；响应为 ResultData 信封，`data` = 接受条数。
- **日志**：`logs/telemetry.jsonl`，一事件一行；日滚 `telemetry.YYYY-MM-DD.jsonl.gz`，保留 30 天。服务端打点（routing）与客户端事件（error/vitals/action）同文件。
- **信封**：`{"serverTs":…,"ipHash":"8位hex","event":{…客户端原始事件…}}`；ipHash 为 IP 的 SHA-256 截断哈希（盐 `|telemetry`），不存原始 IP。
- **防御参数**（TelemetryController 内置，改代码生效）：批量 ≤20 条/请求、单条 ≤4096 字符（超限丢并记 `dropped:oversize`）、每 IP 每分钟 120 条（超限记 `dropped:rate-limit`）。
- **脱敏边界**：客户端黑名单（token/password/secret/Bearer/prompt）命中即整条丢弃，只留 `[telemetry:redacted]` 计数；服务端不做内容解释。**运维侧不得把 telemetry.jsonl 转发到引入第三方系统时改变该边界。**

### 周报示例（jq）

```bash
# 各类事件计数
jq -r '.event.type' logs/telemetry.jsonl | sort | uniq -c

# 分流决策分布（灰度观察）
jq -r 'select(.event.type=="routing") | "\(.event.decision) \(.event.path)"' logs/telemetry.jsonl | sort | uniq -c

# legacy 回退次数
jq '[.event | select(.type=="routing" and .decision=="cookie-override")]' logs/telemetry.jsonl | length

# 错误 Top5（5 分钟去重后）
jq -r 'select(.event.type=="error") | .event.message' logs/telemetry.jsonl | sort | uniq -c | sort -rn | head -5

# vitals p75（示例：LCP）
jq -r 'select(.event.type=="vitals" and .event.metric=="lcp") | .event.value' logs/telemetry.jsonl | sort -n | awk '{a[NR]=$1} END {print a[int(NR*0.75)]}'
```

## 4. 发布顺序（本次实测发现的陷阱，必须遵守）

1. **先部署新 dist，再打包**：`webapp/apps/console` 构建产物必须先复制到 `launchers/standalone/target/classes/webapp-next/`，然后 `mvn -pl launchers/standalone package`——assembly 会把 `target/classes` 现状打进 jar，残留旧 webapp-next 会随 jar 发布（2026-12-26 实测：jar 供旧 bundle 且不易察觉）。
2. **index.html 缓存策略（✅ 已落地，P2-1，2026-12-27）**：`WebConfig`（launchers/common）对 `/webapp-next/assets/**` 下发 `Cache-Control: max-age=31536000, public, immutable`，对 `/webapp-next/**`（含 index.html）下发 `Cache-Control: no-cache`。发布后浏览器总拿最新 index.html，hash 资源长缓存；不再需要 query 强刷。此前陷阱（静态资源无 Cache-Control → 启发式缓存 → 旧 index.html 引用已删 hash 404 白屏）由该策略根除。验收:`curl -sI http://<host>/webapp-next/index.html | grep -i cache-control` 应为 no-cache,assets 下任一 js 应为 immutable。
3. 验证：发布后 `curl -s http://<host>/webapp/console-spike | grep -o 'index-[A-Za-z0-9]*\.js'` 比对 dist/index.html 的 hash 一致。

## 5. 交付加固可选项

- 关闭契约输出（交付版若不对外提供 API 文档）：`springdoc.api-docs.enabled=false`（同时隐藏 swagger-ui）；自有环境保持开启以维持契约管线（P1-2）。
- 遥测若需整体静默：移除 s2-config.yaml exclude 中的 `/api/telemetry` 即拒绝匿名上报（客户端 fetch 静默失败，不影响业务），或日志侧直接不给 telemetryAppender 输出路径写权限。
- 日志盘容量：telemetry.jsonl 量级 = 页面错误 + 每次加载 1 条 vitals×N + 分流决策，自有环境每日 MB 级；30 天滚动 + gz 已足够，无需额外归档。
