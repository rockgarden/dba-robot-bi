# 切片任务包：VA-F13 问答配置页签 I — 整包版本卡与横向 `01→04` 四阶段流水线 Stepper

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 5 — 助理管理与详情五页签视觉对齐（第 3 刀）
- **前置依赖**：`va-f02`、`va-f12`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §7 Task `F13`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L103–113（`.stage-card`、`.scene-chip`、`.branch-pill`）、L517–597（顶部整包版本卡 + 上方横向 `01→04` 四阶段流水线 Stepper + 可折叠分支旁路） |
| 2. **⚠️ 关键 E2E 红线 1（默认可见性）** | `e2e/agent.spec.ts` 直接定位 `agent-qa-scene-S2SQL_PARSER`、`agent-qa-scene-S2SQL_CORRECTOR`、`agent-qa-scene-DATA_INTERPRETER`！因此 **四阶段卡片内的标准场景默认必须全部直接渲染可见**（仅当单阶段场景数 `> 6` 时才折叠第 7 项以后；分支与旁路若包含内置场景，默认也保持展开或确保上述测试场景在主四阶段内直接可见，先读 `qa-pipeline.ts` 核实各 `appKey` 所属阶段！） |
| 3. **⚠️ 关键 E2E 红线 2（场景开关选择器）** | 保留每个场景芯片的 `data-testid="agent-qa-scene-${scene.appKey}"`、开关类名 `.s2-toggle` 及 `aria-label="${sceneTitle} 启用开关"`（`e2e/agent.spec.ts` 使用 `getByLabel('结果数据解读 启用开关')`）！ |
| 4. 受保护选择器清单 | `agent-qa-tab`、`agent-qa-versionbar`、`agent-qa-save-candidate`、`agent-qa-save-activate`、`agent-qa-version-manage`、`agent-activate-modal`、`agent-qa-conflict-modal`、`agent-qa-editor`；`getByLabel('搜索场景名称')`、`getByLabel('仅看已启用')`、`getByLabel('版本备注(可选,≤200 字)')`；按钮名：`应用到已启用场景`、`确认生效` |

---

## 1. 范围与严格文件白名单

### 做
1. **顶部整包版本卡（`data-testid="agent-qa-versionbar"`）整合对齐**：
   - 上栏：左展示 `问答配置版本` 标题 + `.s2-badge-success` 当前生效版本徽标（保留生效版本号文案格式！）+ 候选草稿/载入历史版本状态提示条；右展示版本备注输入框（`aria-label="版本备注(可选,≤200 字)"`）+ `存为候选版本`（`agent-qa-save-candidate`）+ `保存并生效`（`agent-qa-save-activate`）+ `版本管理`（`agent-qa-version-manage`）。
   - 下栏（细虚线分隔）：紧凑单行「批量设置模型」选择下拉 + `应用到已启用场景` / `应用到全部场景` 按钮。
2. **问答配置主结构由“左窄导航 + 右编辑区”改为 Mockup 上下结构**：
   - **上方：横向四阶段流水线 Stepper 卡**：
     - 头部栏：左标题“问答执行流水线（点击节点在下方编辑）”+ 右侧 `搜索场景名称` 输入框 + `仅看已启用` 复选框 + 三色图例（青绿圆点 `已启用`、灰点 `未启用`、紫色微标 `自定义提示词`）。
     - 横向 4 阶段并排网格（`≥1200px` 4 列等高并排带阶段间 `→` 连接箭头，`<1200px` 2 列，`<640px` 1 列）：每张 `.s2-qa-stage` 卡头部展示阶段编号方块 `01`..`04` + 阶段名 + `{enabled}/{total}` 计数；当当前正在编辑的场景属于该阶段时，阶段卡附加 `.s2-qa-stage-active` 主色左描边与光晕。
     - 阶段内场景芯片 `.s2-qa-scene-chip`（激活项套 `.s2-selected`）：左放未保存修改圆点 + 场景名 +（当自定义了 `prompt` 时）`.s2-badge-accent` `自定义` 微标 + 依赖缺失告警黄标；右放胶囊 `Switch`（带 `className="s2-toggle"` 与 `aria-label="${title} 启用开关"`）。
     - 四阶段下方渲染圆角虚线框「分支与旁路」横排胶囊区（若有归属旁路的场景）。
   - **下方：全宽编辑面板容器（`data-testid="agent-qa-editor"`）**（本刀保持现有编辑器功能跑通，分屏对照与常驻变量栏在下一刀 `va-f14` 升级）。

### 不做
- 系统默认提示词分屏对照与变量点击插入留待 `va-f14`。

### 文件白名单
- `webapp/apps/console/src/features/agent/agent-detail-page.tsx`（仅版本卡区域样式衔接）
- `webapp/apps/console/src/features/agent/agent-qa-tab.tsx`
- `webapp/apps/console/src/features/agent/agent-qa-tab.test.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-agent.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-qa-*` 流水线段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false run build && \
pnpm --config.verify-deps-before-run=false run size && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/agent.spec.ts
```

- **建议 Commit Message**：
  `feat(console): implement horizontal 4-stage QA pipeline stepper and unified version card`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 git log（`feat(console): implement horizontal 4-stage QA pipeline stepper and unified version card`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40（461/461 PASS） / `build` / `size`（助理详情 `22.39 kB / 30 kB`，首屏 `123.51 kB / 145 kB`） / Playwright `e2e/agent.spec.ts` 19/19 PASS。
