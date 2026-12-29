# apps/console — AI 代理工程规则

本文件只写机器护栏覆盖不到的内容（计划 §6.6）。护栏本身见 `eslint.config.js`、`.stylelintrc.json`、`tsconfig.app.json`。

## 目录约定（计划 §3.1）

- `src/app/` — providers、router、auth、theme、route manifest。由平台任务流维护，业务 PR 不改这里。
- `src/pages/<domain>/` — 页面组合层，只做组合，不含业务逻辑。
- `src/features/<domain>/` — 业务域：API hooks、表单模型、组件。自包含，**禁止跨域深引**。
- `src/shared/ui/` — 通用 UI，**不出现业务名词**；只有两个以上真实调用方才允许放进来。
- `src/shared/api/` — 单一 HTTP client、错误模型、生成的契约类型（P1 接入 springdoc 后，类型只来自 `packages/contracts`，不从旧 service 复制）。
- `src/styles/` — 设计 token、全局重置。`tokens.css` 是唯一直接写十六进制颜色的文件。

## 常用命令

> **重要**：所有 pnpm 命令都必须添加 `--config.verify-deps-before-run=false` 参数，否则会触发 workspace 的依赖验证检查，导致每次运行都重新链接 `node_modules`，非常慢。

```bash
# 在 webapp/apps/console 目录下执行
pnpm --config.verify-deps-before-run=false run dev        # 本地开发（vite，port 8794；dev 下 base=/，访问 http://localhost:8794/model）
pnpm --config.verify-deps-before-run=false run build      # tsc -b + vite build（base=/webapp-next/）+ 生成 route-manifest
pnpm --config.verify-deps-before-run=false run lint       # eslint + stylelint
pnpm --config.verify-deps-before-run=false run typecheck  # tsc --noEmit
pnpm --config.verify-deps-before-run=false run test       # vitest run
pnpm --config.verify-deps-before-run=false run manifest   # 重新生成 route-manifest.json
```

## 切片流程

1. 开工前核对切片任务包（`docs/plans/slices/<slice>.md`）：功能对照表行、能力矩阵行、Mockup 锚点（含演示行为标注）、契约 + MSW fixture、状态清单与验收用例。缺一项不开工（计划 §6.2）。
2. 新增已迁移顶级路由：`src/app/migrated-routes.ts` 登记 → `pnpm run manifest` 重新生成。P7 起 Spring 已单入口化（`/webapp/**` 一律 forward 新控制台），清单消费方收敛为 router 自检与 CI 漂移检查。
3. 完成后更新任务包为最终状态。

## 禁止事项（评审专项检查）

- **不得实现 Mockup 演示行为**：任意账号登录、前端全量拉取后过滤、假成功提示、即时生效开关未确认落库、评测对比（D4）。清单见 `docs/plans/webapp-refactor/capability-matrix.md` §6。
- **不得伪造成功**：没有接口的能力显示为不可用并说明原因。
- 旧工程（`packages/supersonic-fe`、`packages/chat-sdk`）已于 P7（2026-12-28）删除，不得复活；需要复用的纯逻辑先抽独立模块并补测试。
- 不得新增依赖：新直接依赖须 ADR 登记用途与替代方案（计划 §6.3）。
- 不得修改受保护路径（验收用例、e2e、MSW fixture、视觉基线）；确需改动走 QA 单独批准。
- 不得把服务端数据复制进全局 store；状态归属见计划 §3.3（URL 状态进 router，服务端状态进 TanStack Query，表单草稿是客户端状态）。
- 密钥类字段不回显、不进日志、不进测试 fixture。

## 构建 target 说明

- token 键名按构建目标区分：`VITE_APP_TARGET=inner` 构建 → `TME_TOKEN`，否则 → `SUPERSONIC_TOKEN`（沿袭原 legacy 工程约定）。inner/外部两种构建都必须能在 CI 构建（计划 §3.3）。
- vite 构建产物 `base: '/webapp-next/'`；router basename：生产 `/webapp`、dev `/`（dev 没有 Spring，见 vite.config.ts 注释）。不要改这些值，Spring 单入口 forward 与资源挂载依赖它们。
