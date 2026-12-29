# 切片任务包：VA-B05 重抓 OpenAPI 契约并同步前端生成类型

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 1 — 后端改造与契约同步（第 5 刀 · Phase 1 收官）
- **前置依赖**：`va-b01`、`va-b02`、`va-b03`、`va-b04` 全部已完成
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §3 Task `B05`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度

| 输入项 | 状态与说明 |
| --- | --- |
| 1. 契约真源原则 | `AGENTS.md` 规定前端契约类型只能由 springdoc `/v3/api-docs` → `openapi.json` → `pnpm run gen:api` 生成到 `src/api/schema/openapi.d.ts`，严禁手改 `openapi.d.ts` |
| 2. 需确认入契约的新增项 | ① `DomainReq.icon`、`DomainResp.icon/datasetCount/modelCount/metricCount/dimensionCount/termCount`；② `/api/chat/memory/statusCounts` 与 `/api/chat/memory/batchUpdateStatus`（`ChatMemoryBatchStatusReq`、`MemoryStatusCountResp`） |
| 3. CI 门禁对齐 | 必须通过 `scripts/check-contract-drift.mjs`（键排序零漂移）与 `scripts/check-live-smoke.mjs`（真机 H2 鉴权冒烟探针） |
| 4. 进程清理红线 | 抓取与探针执行完毕后，**必须关闭临时启动的 `StandaloneLauncher` Java 进程**，不得遗留后台僵尸端口占用 `9080` |

---

## 1. 范围与严格文件白名单

### 做
1. 打包 `launchers/standalone`，在本地 H2 模式临时启动服务，拉取最新 `/v3/api-docs` 并使用规范化 JSON 排序写入 `webapp/apps/console/openapi/openapi.json`。
2. 在服务在线期间运行 `check-contract-drift.mjs` 与 `check-live-smoke.mjs` 验证零漂移、真机冒烟全绿，然后停止临时服务。
3. 运行 `gen:api` 重新生成 `webapp/apps/console/src/api/schema/openapi.d.ts`，并跑通前端 `typecheck` 与 `test`。

### 不做
- 不手写修改 `openapi.d.ts`。
- 不修改任何业务组件代码。

### 文件白名单
- `webapp/apps/console/openapi/openapi.json`
- `webapp/apps/console/src/api/schema/openapi.d.ts`

---

## 2. 具体操作步骤（参照 `.gitlab-ci.yml` `contract-drift` 作业）

1. 先查看 `webapp/apps/console/scripts/check-contract-drift.mjs` 确认其对 `openapi.json` 的键排序与格式化算法（必须用完全相同的排序序列化函数写盘，否则 `check-contract-drift.mjs` 会报字节差异！）。
2. 编译打包后端：
   ```bash
   mvn -B -pl launchers/standalone -am package -DskipTests
   ```
3. 使用临时端口（如 `19080`，避免与本地其他进程冲突）和临时随机 `SUPERSONIC_JWT_SECRET` 在 H2 模式后台启动 `StandaloneLauncher`（参考 `.gitlab-ci.yml` 中 `contract-drift` job 的 `java -cp ...` 启动参数，含 `hanlp-patch-classes` 与 `--server.port=19080`），轮询 `http://127.0.0.1:19080/v3/api-docs` 直至返回 HTTP 200（完毕后务必 `kill` 该 PID）。
4. 用与 `check-contract-drift.mjs` 同款的稳定排序逻辑更新 `webapp/apps/console/openapi/openapi.json`，接着在同一在线实例上执行：
   ```bash
   node webapp/apps/console/scripts/check-contract-drift.mjs http://127.0.0.1:19080/v3/api-docs webapp/apps/console/openapi/openapi.json && \
   node webapp/apps/console/scripts/check-live-smoke.mjs http://127.0.0.1:19080
   ```
5. 停止临时 Java 进程，然后生成 TypeScript 类型定义：
   ```bash
   cd webapp/apps/console && pnpm --config.verify-deps-before-run=false run gen:api
   ```
6. 用 `grep` 检查 `src/api/schema/openapi.d.ts` 中已包含 `datasetCount`、`batchUpdateStatus`、`statusCounts`。

---

## 3. 门禁命令与提交规范

```bash
mvn -B -pl launchers/standalone test -Dtest=OpenApiAuthConfigTest && \
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test
```

- **建议 Commit Message**：
  `chore(console): sync OpenAPI schema and generated TypeScript types for mockup alignment`

---

## 4. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 `chore(console): sync OpenAPI schema and generated TypeScript types for mockup alignment`
- 门禁执行摘要：
  - `standalone+H2` 真机拉取 `/v3/api-docs` → `check-contract-drift.mjs` 键排序归一化零漂移 + `check-live-smoke.mjs` 探针全过
  - `mvn -B -pl launchers/standalone test -Dtest=OpenApiAuthConfigTest` → **5/5 PASS**
  - `pnpm run gen:api` + `typecheck` + `lint` + `test`（Node `v22.19.0`）→ **39/39 文件、451/451 用例全绿**
