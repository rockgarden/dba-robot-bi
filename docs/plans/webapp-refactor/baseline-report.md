# 基线报告（P0 §10「记录包体/性能数据」）

- 日期：2026-12-26
- 签字：已签字（2026-12-26，Wang Kan 同意结论；P1 行动项随之生效）
- 环境：Windows 11 / Node v20.20.2 / pnpm 10.34.10 / OpenJDK 21.0.13
- 口径：旧版 = `supersonic-fe`（umi max build，REACT_APP_ENV=prod APP_TARGET=opensource）；新版 = `apps/console`（vite build）。生产构建均为本机实测；Web Vitals 为**本机 localhost 暖缓存实验室值（最好情况）**，真实部署只会更差，用作相对基线而非 SLA。

## 1. 构建时间

| 工程 | 命令 | 耗时 |
|---|---|---|
| 旧版 supersonic-fe | `max build`（16 个入口 HTML） | **109 s** |
| 新版 apps/console | `tsc -b && vite build`（含 route-manifest 生成） | **22–25 s** |

## 2. 包体（gzip）

| 项 | 旧版 | 新版（P0 空壳 + spike） |
|---|---|---|
| 首屏 JS | **1,717.8 KB**（umi.\*.js 单包 1,714.7 + loading/preload 助手 3.1） | **261.2 KB**（≈ 旧版 **1/6.6**；基线空壳 257.7，spike 懒加载基建 +3.4） |
| 首屏 CSS | 20.2 KB | ~0.9 KB |
| 懒加载路由 chunk 总量 | 190.4 KB（最大：DomainManager 32.9 KB） | 画布 446.6 + 编辑器 142.4（独立按需） |
| dist 总大小 | ~16,000 KB（16 入口 + 全量静态资源） | ~3,100 KB |

**警示**：旧版把全应用打进一个首屏包；新版空壳已比计划初始目标「壳 JS ≤ 200 KB gzip」超出 61 KB——**P1 实测后需拆包**（antd 图标/组件按需、route-level code split），编辑器/G6 已验证可独立出包。

### 2.1 P1 拆包实测（2026-12-26，vite manualChunks 分层）

| 首屏 chunk | gzip | 内容 |
|---|---|---|
| `index`（业务壳） | 3.50 | AppShell/providers/i18n/路由表（业务迭代只失效此块） |
| `vendor-react` | 69.63 | react 19 / react-dom / scheduler |
| `vendor-antd` | 147.64 | antd 6 + @rc-component/* + @ant-design/*（含 App 组件设计性引入的 Modal/message/notification→Form 全链） |
| `vendor-router` | 31.26 | react-router 7（单构建包，无 dev/prod 导出条件可裁） |
| `vendor-query` | 8.88 | @tanstack/react-query |
| **首屏合计** | **260.91 KB** | 与拆包前 261.21 持平——分层改变缓存粒度而非传输量 |

懒加载（不进首屏）：画布 446.74（G6）、编辑器 142.36（CM6），各自独立 chunk。

**组成结论**：首屏地板 = antd 147 + react 70 + router 31 + query 9 + 业务 3.5。antd 占 57%，是 AntD 6 技术栈（ADR-0001）的固有成本；把 antd 移出关键渲染路径是跌破 200 KB 的唯一途径，与 ADR-0001 冲突。`<AntdApp>` 设计上即拉 Modal/message/notification→Form 链，P2 切片（toast/确认弹窗）必然使用，不值得拆除后重加。

## 3. Web Vitals（实验室值：localhost + 暖缓存 + Chrome/IAB）

| 页面 | LCP | CLS | LCP 元素 | 备注 |
|---|---|---|---|---|
| 旧版 /webapp/login | **1,884 ms** | 0 | DIV | 未登录首访 |
| 旧版 /webapp/agent（助理管理） | **1,468 ms** | 0.010 | TD | 表格渲染为最大元素 |
| 旧版 /webapp/model/domain/1/overview | **1,420 ms** | 0.022 | TD | 语义建模概览 |
| 旧版 登录表单键入（INP 近似） | 最大事件时延 **392 ms**（2 次交互） | — | — | event-timing 近似，非 field INP |

局限：LCP 经 SPA 内路由不重置，内页数值均为硬导航独立测得；INP 取交互事件最大时延近似；未测 p75 分布（自有环境量级上，真实用户大概率差于上表）。

## 4. 工程化基线

| 项 | 状态 |
|---|---|
| Node/pnpm 统一 | 旧工程 packageManager 钉 pnpm@9.12.3、engines node>=20；新工程 engines node>=20；本机实际 pnpm 10.34.10——**P1 需统一 workspace 顶层 packageManager 声明**（corepack 口径） |
| CI 测试 | console job 已有 lint/typecheck/test/build/manifest 漂移（.github/workflows/ubuntu-ci.yml）；Playwright/axe/size-limit/audit 门禁 P1 引入（计划 §7.2） |
| 依赖审计 | 见 security-audit.md：prod 87 项（2 critical/41 high），新工程 0 命中 |
| 遥测 | 见 telemetry-plan.md（P0 方案定稿，P1 实现） |

## 5. 结论与 P1 行动

1. 拆包已完成（§2.1）：业务/antd/react/router/query 五块分层，首屏合计 260.91 KB gzip，业务迭代失效面从 261 KB 降到 3.5 KB。**预算建议：首屏 JS 合计 ≤ 270 KB gzip（当前 260.9，余量 9）；200 KB 初始目标在 antd-in-shell 前提下不可达，按本节组成结论锁定 270**（已签字：2026-12-26，Wang Kan 确认）；size-limit 门禁按分块预算在 P1-4 落地。
2. 旧版 INP/输入延迟（~400 ms 事件时延）与 1.7 MB 首屏包印证迁移价值；基线随每次发版不再重测（旧版冻结），新版预算以 P1 实测为准。
3. Web Vitals 生产采集按 telemetry-plan.md P1 落地后，与本文实验室值对照。
