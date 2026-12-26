# ADR-0001：新控制台技术栈与初始依赖

- 状态：已接受（P0 spike 并入脚手架，见 webapp/apps/console）
- 日期：2026-12-26
- 关联：webapp-refactor-plan.md §3.2、§6.3

## 决策

`webapp/apps/console` 初始依赖（计划 §3.2 选型表落地）：

| 依赖 | 版本 | 用途 | 备选与理由 |
|---|---|---|---|
| react / react-dom | ^19.1 | UI 基础 | React 19 为计划既定 |
| antd | ^6.0 | 组件库 | 计划首选 AntD 6；spike 证实可安装可构建；未用 Pro Components（空壳不需要，后续按需评估） |
| react-router | ^7.6 | data router，basename /webapp | 唯一候选（计划指定） |
| @tanstack/react-query | **5.108.9（精确钉版）** | 服务端状态 | 计划指定；5.108.10 触发本机供应链策略 minimumReleaseAge（发布 <12h），钉到 5.108.9（2026-12-18 发布） |
| dayjs | ^1.11 | 时间 | 计划指定（删 moment） |

开发链：Vite ^6.3、TypeScript ~5.9.3（与旧工程一致）、ESLint ^9 + typescript-eslint ^8 + react-hooks、Stylelint ^16 + config-standard、Vitest ^3 + jsdom + Testing Library。

## 供应链钉版记录

本机 pnpm 启用 `minimumReleaseAge`（拒绝发布不足 ~12h 的版本）。2026-12-26 安装时被拦截的版本与处置（钉到策略截止前的版本）：

- `@tanstack/react-query` 5.108.10 → 5.108.9（console/package.json 精确钉）
- `minimatch` 11.0.27（2026-12-26T01:35 发布）→ 11.0.23（pnpm-workspace.yaml overrides，范围限定 `>=11.0.24`）
- `@isaacs/nonrecursive-glob-match` 1.1.13 → 1.1.11（同上）

后续升级若再次触发策略，按同规则处理，不放宽策略本身。

## 其他决定

- `publicHoistPattern: ['*vitest*']`（pnpm-workspace.yaml）：@testing-library/jest-dom 的 vitest 入口需解析 vitest（可选 peer）；旧工程不用 vitest，无影响。
- Playwright / axe / MSW / size-limit：P1 引入（计划 §7.2 CI 门禁全集的一部分），不随空壳引入。
- G6 4.8 封装 spike 与编辑器选型（CodeMirror 6 vs Ace）：P0 剩余项，后续会话完成并出 ADR-0002/0003。
- 正式 ADR 目录：docs/plans/webapp-refactor/adr/。
