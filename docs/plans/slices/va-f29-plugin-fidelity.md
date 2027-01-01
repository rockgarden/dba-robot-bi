# VA-F29 /plugin 高精度对齐（推广第一页）

状态：实施中（2027-01-01）。样板 VA-F28 已确认，本页为推广第一页。
视觉真源：`docs/ui/supersonic_redesign_mockup.html` §2.6 viewPlugin。
精度标准：同 VA-F28 决策 1，关键几何误差 ≤2px，字号/行高/圆角/语义色精确。

## 已确认决策（2027-01-01 Ryan）

1. 保留数据集绑定语义，版式贴 mockup。表头/编辑台写「绑定数据集」，
   选择器保留按主题域分组的数据集 chips，「默认」= 全部数据集。
   不改后端 `dataSetList` 语义，不做存量迁移。
2. 保留真实字段，版式尽量贴 mockup。函数名称、示例问题、
   CUSTOM/SEMANTIC 参数、WEB_PAGE 调用地址与高度均保留；
   编辑台按 mockup 字段顺序与密度收敛，高度差为有意偏离。
3. 去掉页头数据集筛选，页头与 mockup 一致
   （搜索 / 类型 / 解析模式 / 视图切换 / 新建）。

## 范围

- `webapp/apps/console/src/features/plugin/*`
- `webapp/apps/console/src/shared/i18n/zh-CN-plugin.ts`
- `webapp/apps/console/src/styles/global.css`（仅 s2-plugin-* 段）
- 相关单测/e2e 同步已确认行为变化，不放宽契约断言。

## 验收

- 同条件截图/几何：1440×900 Light 表格/卡片、Dark 表格、390×844 表格。
- 前端门禁：typecheck、lint、plugin 单测、build、size、相关 e2e。
- 有意偏离在完成时补记本文件。

## 完成记录（2027-01-01）

- 页头卡与 mockup 同行排布：标题 x=45 y=94、编辑台 badge 997,194 与 mockup 精确一致；
  表格首行名称 y=239（mockup 241，行高 63 对齐），卡片 459×215（mockup 459×216，
  卡片 y 差 16 为 mockup callout space-y 伪影，不复刻）。
- badge 语义色修正：Web页面 warning、函数调用 success（圆角 6）、向量召回 muted。
- 有意偏离：绑定数据集（非主题域）、函数名称/示例问题/CUSTOM·SEMANTIC 参数/
  WEB_PAGE 调用地址与高度保留，编辑台高于 mockup（页面 scrollHeight 1286 vs 932）；
  数据集选择器按主题域分组（标签列 56px + chips）。
- 门禁：typecheck、lint（0 errors，8 既有 warnings）、plugin 单测 12、build、size、
  e2e/plugin.spec.ts 7 项全过。未 commit、未 push。
- 2027-01-01 Ryan 反馈绑定区排版：数据集选择器改为工具栏（默认 chip + 搜索 + 已选计数）
  + 限高滚动区（184px），主题域为整行分组标题（名称 + 个数/已选数），chips 全宽换行；
  数据集再多也不撑高编辑台，靠搜索定位。用 32 个数据集的采集图验证。
