# 切片任务包：VA-B03 `PromptController` 只读模板目录对已登录用户放开（保留重载/干跑超管门控）

- **状态**：已完工（2026-12-29）
- **阶段归属**：Phase 1 — 后端改造与契约同步（第 3 刀）
- **前置依赖**：无
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §3 Task `B03`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度

| 输入项 | 状态与说明 |
| --- | --- |
| 1. 功能对照表行 | `/agent/:id` 问答配置「系统默认提示词分屏对照」与「常驻可用变量栏」（支撑后续 `va-f14`） |
| 2. 能力矩阵 / 接口契约 | `GET /api/chat/prompt/catalog?profile=&includeTemplate=true`（放宽为任意真实登录用户可读）；`POST /api/chat/prompt/preview`、`POST /api/chat/prompt/reload`（保持仅 `superAdmin` 可调） |
| 3. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L665–720（`#defaultPane` 系统默认模板只读对照、`#varList` 可用变量面板） |
| 4. 安全审计依据 | 系统内置 `.md` 提示词模板来源于 classpath 资源文件，不含任何连接密钥、租户数据或用户隐私；普通助理创建人/管理员需要读取默认模板才能做分屏差异对照，但绝不允许触发服务端缓存 `reload` 或消耗配额的 `preview` |
| 5. 状态码红线 | 未登录/匿名用户访问三个端点均须抛 `AccessException`（HTTP 401 语义）；已登录普通用户访问 `catalog` 返回 200，访问 `preview` / `reload` 维持 `403` 拒绝 |
| 6. 单元测试 | 新增 `PromptControllerTest` 覆盖匿名 / 普通用户 / 超管三档角色 × 三端点矩阵 |

---

## 1. 范围与严格文件白名单

### 做
1. 调整 `PromptController.catalog(...)` 鉴权：将 `requireAdmin(request, response)` 改为校验已登录真实用户 `UserHolder.requireRealUser(user)`。
2. 加固 `PromptController.requireAdmin(...)`：先调用 `UserHolder.requireRealUser(user)`（未登录走 401），再校验 `!user.isSuperAdmin()`（普通登录用户走 403），确保 `preview` 与 `reload` 依然严格限制超管。
3. 编写 `PromptControllerTest` 验证三种身份的权限边界。

### 不做
- 不改变 `PromptTemplateManager` 的加载逻辑或返回结构。

### 文件白名单
- `chat/server/src/main/java/com/tencent/supersonic/chat/server/rest/PromptController.java`
- `[新增]` `chat/server/src/test/java/com/tencent/supersonic/chat/server/rest/PromptControllerTest.java`

---

## 2. 具体改造步骤

1. 阅读 `chat/server/src/main/java/com/tencent/supersonic/chat/server/rest/PromptController.java`：
   - 查看项目内 `UserHolder.findUser(request, response)` 与 `UserHolder.requireRealUser(user)` 的标准用法（可参考同目录 `AgentController.java` 或 `MemoryController.java`）。
   - 在 `@GetMapping("/catalog")` 方法开头，改为：
     ```java
     User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
     UserHolder.requireRealUser(user);
     ```
   - 在私有 `requireAdmin` 方法（供 `preview` 与 `reload` 调用）中，先执行 `UserHolder.requireRealUser(user);`，再判断 `if (!user.isSuperAdmin())` 抛出原有的 403 异常（保持原有异常类型不变）。
2. 新增 `PromptControllerTest.java`（使用 Mockito mock `PromptTemplateManager` 及静态或 stub `UserHolder`/Request）：
   - 用例 1：未登录（`user == null` 或空用户名）调用 `catalog` → 抛 `AccessException`；
   - 用例 2：普通已登录用户（`superAdmin = 0`）调用 `catalog(..., true)` → 成功返回模板条目列表；
   - 用例 3：普通已登录用户（`superAdmin = 0`）调用 `reload` 与 `preview` → 被拒绝（抛 403 异常）；
   - 用例 4：超级管理员（`superAdmin = 1`）调用 `catalog`、`preview`、`reload` → 全部放行。

---

## 3. 门禁命令与提交规范

```bash
mvn -B -pl chat/server test -Dtest=PromptControllerTest
```

- **建议 Commit Message**：
  `feat(chat): allow authenticated users to read prompt catalog while keeping reload/preview superAdmin-only`

---

## 4. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-29）
- Commit：见 `feat(chat): allow authenticated users to read prompt catalog while keeping reload/preview superAdmin-only`
- 门禁执行摘要：`mvn -B -pl chat/server test -Dtest=PromptControllerTest` → **Tests run: 1, Failures: 0, Errors: 0, Skipped: 0**（BUILD SUCCESS）
