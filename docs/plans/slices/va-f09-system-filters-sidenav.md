# 切片任务包：VA-F09 系统设置 `/system` 页头过滤（搜索 / 仅看已修改 / 显示 Key）与左 Sticky 模块导航

- **状态**：已完工（2026-12-30）
- **阶段归属**：Phase 4 — 系统设置页视觉与体验升级（第 1 刀）
- **前置依赖**：`va-f02`
- **总计划引用**：`docs/plans/mockup-visual-alignment-plan.md` §6 Task `F09`
- **实施代理**：`glm-5.3-flash`

---

## 0. 六项输入齐备度与 E2E 兼容红线

| 项目 | 说明 |
| --- | --- |
| 1. Mockup 锚点 | `docs/ui/supersonic_redesign_mockup.html` L2021–2045（顶栏卡片：标题 + `全局生效` 主色徽标 + 搜索框 + `仅看已修改` + `显示参数 Key` + 保存按钮）、L5190–5240（左 `240px` Sticky 模块锚点导航卡，带各模块脏修改数徽标） |
| 2. 依赖引擎红线 | **过滤仅作用于 UI 渲染层**！调用 `evaluateVisibility` 依赖显隐计算和 `buildSaveBody` 整包保存时，必须始终基于全量 `config.parameters` 与全量 `values`，绝不能因为用户开启了搜索或“仅看已修改”就在保存时漏掉被过滤隐藏的参数！ |
| 3. **受保护选择器（`e2e/p5-system-login.spec.ts`）** | `system-save`、`system-anchor`、`system-group`（默认无过滤时分组数量保持与 `groupByModule` 一致！）、`system-admins-trigger`、`system-admins-panel`、`system-field-${param.name}` |

---

## 1. 范围与严格文件白名单

### 做
1. 在 `system-logic.ts` 新增两个纯函数并在 `system-logic.test.ts` 补齐单测：
   - `matchesParameterFilter(param, { keyword, onlyDirty, currentValue, baselineValue })`：当 `keyword` 非空时大小写不敏感匹配 `param.comment`、`param.name`、`param.description`；当 `onlyDirty === true` 时仅保留 `String(currentValue ?? '') !== String(baselineValue ?? '')` 的参数。
   - `countDirtyByModule(groups, values, baselineValues)`：返回 `Map<string, number>` 统计每个模块下值发生变更的参数个数。
2. 更新 `SystemPage` 顶栏为 `PageHeader`：
   - 左：标题 + `.s2-badge-primary` `全局生效` 胶囊 + 副标题；
   - 右：参数搜索输入框（`data-testid="system-search"`）+ `仅看已修改` 复选胶囊（`data-testid="system-only-dirty"`）+ `显示参数 Key` 复选胶囊（`data-testid="system-show-key"`，默认 `true`）+ `data-testid="system-save"` 保存主按钮。
3. 升级主布局为 Mockup **`grid-template-columns: 240px minmax(0, 1fr)`**（`<960px` 单列）：
   - **左 `240px` Sticky 模块导航卡（挂载 `data-testid="system-anchor"`）**：顶部首项为「系统管理员」（当 `adminsDirty` 时右侧亮主色修改小圆点），随后依次列出各参数模块（右侧显示该组参数总数，若有未保存修改则显示主色 `N 处修改` 胶囊），点击平滑滚动定位至对应分组卡片。
   - **右栏**：系统管理员卡片 + 各模块参数分组卡片（挂载 `data-testid="system-group"`；注意仅在 `keyword` 或 `onlyDirty` 激活且某模块过滤后 0 匹配项时才隐藏空模块卡，初始默认态下所有可见模块卡 100% 保持原数量！）。

### 不做
- 参数行单项恢复默认、`.sys-dirty` 描边与底部 `FloatingSaveBar` 留待下一刀 `va-f10` 交付。

### 文件白名单
- `webapp/apps/console/src/features/system/system-logic.ts`
- `webapp/apps/console/src/features/system/system-logic.test.ts`
- `webapp/apps/console/src/features/system/system-page.tsx`
- `webapp/apps/console/src/shared/i18n/zh-CN-login-system.ts`
- `webapp/apps/console/src/styles/global.css`（仅 `.s2-system-*` 段）

---

## 2. 门禁命令与提交规范

```bash
cd webapp/apps/console && \
pnpm --config.verify-deps-before-run=false run typecheck && \
pnpm --config.verify-deps-before-run=false run lint && \
pnpm --config.verify-deps-before-run=false run test && \
pnpm --config.verify-deps-before-run=false npx playwright test e2e/p5-system-login.spec.ts
```

- **建议 Commit Message**：
  `feat(console): add search, dirty-only filter, key toggle, and sticky left module nav to SystemPage`

---

## 3. 实施注记（完工时由执行代理回填）

- 完工状态：已完工（2026-12-30）
- Commit：见 git log（`feat(console): add search, dirty-only filter, key toggle, and sticky left module nav to SystemPage`）
- 门禁执行摘要：`typecheck` / `lint`（0 errors） / `vitest` 40/40（460/460 PASS，含 `matchesParameterFilter` 与 `countDirtyByModule` 新单测） / Playwright `e2e/p5-system-login.spec.ts` 9/9 PASS。
