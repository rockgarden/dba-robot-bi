# 切片任务包：VA-B04 记忆管理状态分片统计与批量启停接口（含向量库同步与助理级鉴权）

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 1 — 后端改造与契约同步（第 4 刀）
- **前置依赖**：无
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §3 Task `B04`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度

| 输入项 | 状态与说明 |
| --- | --- |
| 1. 功能对照表行 | `/agent/:id` 记忆管理审核工作台（支撑后续 `va-f16`） |
| 2. 新增契约接口 | `GET /api/chat/memory/statusCounts?agentId={id}`、`POST /api/chat/memory/batchUpdateStatus` |
| 3. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L833–874（`#memStatusTabs` 全部/待定/已启用/已禁用四项实时计数徽标、`#memBatchBar` 批量启用/批量禁用按钮） |
| 4. 业务与安全红线 | ① **必须同步向量库（Exemplar Service）**：记忆切为 `ENABLED` 时须调 `enableMemory` 写入向量检索库，切为 `DISABLED`/`PENDING` 时须调 `disableMemory` 从向量库移除（直接复用 `memoryService.updateMemory` 单条语义，**严禁只改 DB status 字段跳过向量库副作用**！）；② **防跨助理越权（IDOR）**：逐条核对记录真实 `agentId` 并执行 `agentVersionPermissionService.requireAdmin(memory.getAgentId(), user)` |
| 5. 参数边界校验 | `ids` 为空或超过 100 条、`status == null` 时抛 `InvalidArgumentException` |
| 6. 单元测试 | 新增 `MemoryControllerTest` 覆盖统计、批量启用/禁用、越权 403、非法参数 400 |

---

## 1. 范围与严格文件白名单

### 做
1. 新增请求体 `ChatMemoryBatchStatusReq` 与响应体 `MemoryStatusCountResp`。
2. 在 `MemoryService` / `MemoryServiceImpl` 新增按 `agentId` 统计各状态数量与批量更新状态的方法。
3. 在 `MemoryController` 暴露 `GET /statusCounts` 与 `POST /batchUpdateStatus` 并补齐 `UserHolder.requireRealUser` 及 `agentVersionPermissionService.requireAdmin` 校验。
4. 编写 `MemoryControllerTest` 单测。

### 不做
- 不改动既有 `createMemory`、`updateMemory`、`batchDelete`、`pageMemories` 的签名与行为。

### 文件白名单
- `[新增]` `chat/api/src/main/java/com/tencent/supersonic/chat/api/pojo/request/ChatMemoryBatchStatusReq.java`
- `[新增]` `chat/api/src/main/java/com/tencent/supersonic/chat/api/pojo/response/MemoryStatusCountResp.java`
- `chat/server/src/main/java/com/tencent/supersonic/chat/server/service/MemoryService.java`
- `chat/server/src/main/java/com/tencent/supersonic/chat/server/service/impl/MemoryServiceImpl.java`
- `chat/server/src/main/java/com/tencent/supersonic/chat/server/rest/MemoryController.java`
- `[新增]` `chat/server/src/test/java/com/tencent/supersonic/chat/server/rest/MemoryControllerTest.java`

---

## 2. 具体改造步骤

1. **定义 DTO**：
   - `ChatMemoryBatchStatusReq.java`（`@Data`）：
     ```java
     private Integer agentId;
     private List<Long> ids;
     private MemoryStatus status;
     ```
   - `MemoryStatusCountResp.java`（`@Data @Builder @NoArgsConstructor @AllArgsConstructor`）：
     ```java
     private long total;
     private long pending;
     private long enabled;
     private long disabled;
     ```
     （注意核对 `MemoryStatus` 枚举包路径，与 `ChatMemoryUpdateReq` 中使用的枚举完全一致！）
2. **Service 层实现（`MemoryService` & `MemoryServiceImpl`）**：
   - `MemoryStatusCountResp getStatusCounts(Integer agentId)`：当 `agentId == null` 时抛 `InvalidArgumentException`；查询该 `agentId` 下所有记忆（或按 `status` 分组计数），统计 `PENDING`、`ENABLED`、`DISABLED` 数量及 `total` 返回。
   - `int batchUpdateStatus(ChatMemoryBatchStatusReq req, User user)`（或在 Controller 鉴权后调用）：对每条 `id` 查出 `ChatMemoryDO`（不存在则跳过或报错），构造只更新 `status` 的 `ChatMemoryUpdateReq(id, status)` 调用 `updateMemory(updateReq, user)`，从而 **100% 复用 `enableMemory` / `disableMemory` 向量库同步与 `updatedBy` 审计字段逻辑**，返回实际更新条数。
3. **Controller 层鉴权（`MemoryController`）**：
   - `@GetMapping("/statusCounts")`（`@RequestParam("agentId") Integer agentId`）：
     - `User user = UserHolder.findUser(request, response); UserHolder.requireRealUser(user);`
     - 调用并返回 `memoryService.getStatusCounts(agentId)`。
   - `@PostMapping("/batchUpdateStatus")`（`@RequestBody ChatMemoryBatchStatusReq req`）：
     - `User user = UserHolder.findUser(request, response); UserHolder.requireRealUser(user);`
     - 校验 `req != null && CollectionUtils.isNotEmpty(req.getIds()) && req.getIds().size() <= 100 && req.getStatus() != null`，否则抛 `InvalidArgumentException`；
     - 参照 `MemoryController.batchDelete` 的既有写法：按 `req.getIds()` 查出对应记忆记录，提取所有去重后的真实 `memory.getAgentId()`（若传了 `req.getAgentId()` 同时校验无跨 agent 混杂），对每个涉及的 `agentId` 调用 `agentVersionPermissionService.requireAdmin(aid, user)`；
     - 执行批量状态更新并返回成功更新条数 `Integer`。
4. **单元测试（`MemoryControllerTest`）**：
   - 验证 `statusCounts` 正确返回四项计数；
   - 验证管理员调用 `batchUpdateStatus` 切 `ENABLED` / `DISABLED` 成功并触发 `updateMemory`；
   - 验证非该助理管理员操作记录时被 `requireAdmin` 抛出权限异常（防越权）；
   - 验证空 `ids`、超 100 条 `ids`、`status == null` 抛出 `InvalidArgumentException`。

---

## 3. 门禁命令与提交规范

```bash
mvn -B -pl chat/api,chat/server test -Dtest=MemoryControllerTest
```

- **建议 Commit Message**：
  `feat(chat): add memory statusCounts and batchUpdateStatus endpoints with admin checks`

---

## 4. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 `feat(chat): add memory statusCounts and batchUpdateStatus endpoints with admin checks`
- 门禁执行摘要：`mvn -B -pl chat/api install -DskipTests && mvn -B -pl chat/server test -Dtest=MemoryControllerTest` → **Tests run: 3, Failures: 0, Errors: 0, Skipped: 0**（BUILD SUCCESS）
