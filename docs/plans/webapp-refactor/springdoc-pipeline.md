# springdoc 契约管线（P1 §7.1「接口契约」行）

- 日期：2026-12-26
- 状态：已签字（2026-12-26，Wang Kan 确认；端到端已验证）
- 关联：webapp-refactor-plan.md §7.1 接口契约行、§10 P1 交付物「springdoc + 类型生成管线」

## 1. 现状修正（相对计划 §1.3）

计划写「后端无 springdoc/OpenAPI」——准确说法是**无管线**：`launchers/standalone` 直依
`knife4j-openapi3-jakarta-spring-boot-starter` 4.5.0，已传递引入 springdoc 2.3.0；
`application.yaml` 的 springdoc 节、`ResponseAdvice` 的 `/v3/api-docs` 直通早已就位，
但从未产出过文档，前端契约仍是 `any`。本次不引入新版本，只补齐缺口。

## 2. 本次改动

| 项 | 内容 |
|---|---|
| `launchers/common/pom.xml` | 显式声明 `springdoc-openapi-starter-webmvc-ui` **2.3.0**（与 knife4j 传递版本对齐，避免双版本 mediation 歧义） |
| `launchers/common/.../advice/OpenApiEnvelopeCustomizer.java` | 把 2xx 响应 schema 包一层 `ResultData` 信封（code/msg/data/timestamp/traceId），否则生成类型与真实线上格式不符 |
| `launchers/standalone/.../application.yaml` | springdoc `paths-to-match` 收敛为 `/api/**`（原 `/api/chat/**,/api/semantic/**` 漏掉 `/api/auth` 登录）；删除与根配置冲突的 `group-configs`；`/openapi/**`（对外接口镜像）不入契约 |

## 3. 管线（复现步骤）

```bash
# 1) 启动 standalone（H2 profile，classpath 直启）
java -cp "conf;../common/target/classes;../standalone/target/classes;lib/*" \
  com.tencent.supersonic.StandaloneLauncher
# 2) 抓取并入库（/v3/api-docs 匿名可达：鉴权 includePath 默认仅 /api）
curl -s http://127.0.0.1:9080/v3/api-docs -o webapp/apps/console/openapi/openapi.json
# 3) 剥离 servers 字段（本机地址会污染 CI 漂移比对）
node -e "const fs=require('fs');const p='webapp/apps/console/openapi/openapi.json';const d=JSON.parse(fs.readFileSync(p));delete d.servers;fs.writeFileSync(p,JSON.stringify(d,null,2)+'\n')"
# 4) 生成 TS 类型（在 webapp/ 下；注意 verify-deps 规避）
pnpm --dir apps/console --config.verify-deps-before-run=false run gen:api
# 5) typecheck 确认生成物可用
pnpm --dir apps/console --config.verify-deps-before-run=false run typecheck
```

后端接口变更 → 重跑 1–4 → 两份产物随接口 PR 一起提交；**禁止手改** `openapi.d.ts`。

## 4. 产物与覆盖（2026-12-26 实测）

| 产物 | 说明 |
|---|---|
| `webapp/apps/console/openapi/openapi.json` | OpenAPI 3.0.1，**222 路径**（auth 20 / chat 57 / semantic 145），信封已包装，`servers` 已剥离 |
| `webapp/apps/console/src/api/schema/openapi.d.ts` | openapi-typescript 7.4.4 生成，paths + operations 类型；console `typecheck` 通过 |

抽查：`/api/chat/agent/getAgentList` 200 schema = `ResultData` 信封；`/api/auth/user/login` 在契约内。
P2 所需接口（登录/助理 CRUD/数源/数据集）全部就绪。

## 5. 隐私与安全核查

- openapi.json 只含**字段名与类型**（无任何值）；`password`、`appSecret` 均为 DTO 字段定义；
- `/v3/api-docs` 匿名可达是既有行为（鉴权 includePath 默认 `/api`），暴露面 = jar 内类结构，
  如需收紧可在交付配置加 `springdoc.api-docs.enabled=false`（运维文档待办）；
- DTO 脱敏整改（令牌/密码回显）是能力矩阵已登记的后端项，契约如实反映现状，不在此处修饰。

## 6. 已知局限与后续

1. 未加任何 `@Tag`/`@Operation` 注解：operationId 全部来自方法名（存在 `save_1` 类后缀）；
   按计划 §7.1「未接入 springdoc 的旧接口，先补 DTO 注解再生成」——**注解随各迁移切片补**，不在 P1 一次性补齐；
2. CI 漂移门禁（重新生成 + `git diff --exit-code`）随 P1-4 CI 门禁一起加，需要 CI 内起 standalone（mvn package 已在 ubuntu-ci 运行，追加 boot+fetch 步骤）；
3. `ResultData<String>` 边界：`ResponseAdvice` 对 String 返回先序列化再包装，schema 里 data 类型可能偏宽，遇到具体切片时修正。
