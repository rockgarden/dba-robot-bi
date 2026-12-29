# SuperSonic R 配色方案提案

基于现有 `--s2-*` token 体系（只换变量值，组件 CSS 不用动）。四套方案都同时提供 Light / Dark，所有关键文字对比度都已用脚本校验过（WCAG AA ≥ 4.5:1）。

- 可交互预览：[palette_preview.html](file:///Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/palette_preview.html)：底部居中的「配色」条可以切换方案和明暗
- 可直接替换的 token：[palette_tokens.css](file:///Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/palette_tokens.css)

## 一、现状诊断（换不换配色都建议先修）

| # | 问题 | 位置 | 影响 |
|---|---|---|---|
| 1 | **Dark 主按钮白字配亮青底**，对比度只有 1.9:1 | `.theme-dark --s2-primary-fg:#fff` + `--s2-primary:#2dd4bf` | 「保存草稿 / 保存并生效」等关键按钮几乎看不清 |
| 2 | Error 文字放在 error-soft 底上只有 3.4:1 | `--s2-error:#e5484d` | 「删除」、校验错误这类 12–13px 小字不达标 |
| 3 | Accent 在 accent-soft 底上 4.3:1 | `--s2-accent:#c026d3` | 「自定义 / 覆盖」badge 略低于 AA |
| 4 | 有颜色写死，不跟随主题 | Copilot FAB 渐变（L137、L2877）、hover 紫色投影 `rgba(109,74,255)`、`.s2-primary-btn` 投影 `rgba(15,118,110)`、`DBG_PHASE_COLORS` | 换主色后这些地方还会残留青色或紫色 |
| 5 | Primary（青）和 Success（橄榄绿）同属绿色系 | 「v1 生效中」与选中态 | 并排时语义区分偏弱（A 方案保留，B/C 方案已解决） |

> [!TIP]
> 预览文件里新增了 `--s2-fab-grad`、`--s2-primary-shadow` 两个 token，用来接管上面第 4 条写死的颜色，落地时建议一起加上。

## 二、四套方案

| 方案 | 主色 Light / Dark | 中性色基调 | 气质 | 适合 |
|---|---|---|---|---|
| **A 青碧·精修** | `#0f766e` / `#2dd4bf` | 暖石灰 | 保留现有识别度，只修问题 | 不想改视觉、只要合规 |
| **B 钴蓝 Cobalt** | `#2557d6` / `#6e9bff` | 冷灰蓝 slate | 稳重、可信、B 端通用 | 企业客户、与 Ant Design 生态并存 |
| **C 靛紫 Iris** | `#5b4bdb` / `#9d8cff` | 微紫冷灰 | 智能、现代，突出「AI 助理」 | 以 Agent / Copilot 为卖点 |
| **D 赭橙 Ember** | `#c2410c` / `#fb8a4c` | 暖砂 | 有温度、辨识度强，呼应 Logo 红 R | 想做差异化品牌 |

### 语义色分配（关键：保证 primary / success / accent 三者色相拉开）

| Token | A 青碧 | B 钴蓝 | C 靛紫 | D 赭橙 |
|---|---|---|---|---|
| primary | 青 `#0f766e` | 蓝 `#2557d6` | 靛紫 `#5b4bdb` | 赭橙 `#c2410c` |
| success | 橄榄绿 `#4d7c0f` | 翠绿 `#16794a` | 翠绿 `#16794a` | 苔绿 `#3f7d20` |
| warning | 琥珀 `#b45309` | 琥珀 `#b45309` | 琥珀 `#b45309` | **暗金** `#8a5a00`（避开橙主色） |
| error | `#c42b31` | `#c4262e` | 玫红 `#c22a45` | 绯红 `#be123c` |
| accent（自定义/覆盖） | 品红 `#a21caf` | 紫 `#7c3aed` | **青** `#0b7782`（和紫主色互补） | 紫 `#6d28d9` |
| Copilot FAB | 青 → 玫红 | 深蓝 → 青 | 靛 → 紫 → 粉 | 赭 → 橙 → 金 |

### 浅色效果

````carousel
![A 青碧·精修](/Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/shots/shot_teal.png)
<!-- slide -->
![B 钴蓝 Cobalt](/Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/shots/shot_cobalt.png)
<!-- slide -->
![C 靛紫 Iris](/Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/shots/shot_iris.png)
<!-- slide -->
![D 赭橙 Ember](/Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/shots/shot_ember.png)
````

### 深色效果

````carousel
![A 青碧·精修 Dark](/Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/shots/shotd_teal.png)
<!-- slide -->
![B 钴蓝 Dark](/Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/shots/shotd_cobalt.png)
<!-- slide -->
![C 靛紫 Dark](/Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/shots/shotd_iris.png)
<!-- slide -->
![D 赭橙 Dark](/Users/wangkan/.gemini/antigravity/brain/f67d1efa-2a0b-4162-bdbb-b9f1d2f6e630/shots/shotd_ember.png)
````

## 三、对比度校验（WCAG，✗ 表示低于 4.5）

| 方案 | 模式 | 正文/底 | 次要文字/底 | 主色/卡片 | 主色/soft | 按钮文字/主色 | success | error | warning | accent |
|---|---|---|---|---|---|---|---|---|---|---|
| 原始 | Light | 13.9 | 5.2 | 5.5 | 5.2 | 5.5 | 4.8 | **3.4 ✗** | 4.8 | **4.3 ✗** |
| 原始 | Dark | 14.8 | 5.7 | 9.1 | 6.9 | **1.9 ✗** | 8.1 | 4.6 | 7.5 | 5.5 |
| A | Light / Dark | 13.9 / 14.8 | 5.5 / 6.2 | 5.5 / 9.1 | 5.2 / 6.9 | 5.5 / 7.8 | 4.8 / 8.1 | 4.9 / 4.6 | 4.8 / 7.5 | 5.7 / 5.5 |
| B | Light / Dark | 14.9 / 15.7 | 5.5 / 6.2 | 6.2 / 6.4 | 5.5 / 5.1 | 6.2 / 6.7 | 5.1 / 7.4 | 5.1 / 5.1 | 4.8 / 7.7 | 5.1 / 5.6 |
| C | Light / Dark | 15.3 / 15.3 | 5.9 / 6.2 | 6.0 / 6.3 | 5.4 / 5.1 | 6.0 / 6.7 | 5.1 / 7.4 | 5.0 / 5.2 | 4.8 / 7.7 | 4.9 / 7.1 |
| D | Light / Dark | 14.1 / 15.2 | 5.5 / 6.0 | 5.2 / 7.3 | 4.8 / 5.7 | 5.2 / 7.4 | 4.8 / 7.1 | 5.6 / 5.2 | 5.7 / 8.1 | 6.3 / 5.6 |

> [!NOTE]
> 深色模式下所有方案的 `--s2-primary-fg` 都改成了深色（例如 `#0a1530`），亮色主按钮配深色字，这是第 1 条问题的根本修法。

## 四、建议

1. **首推 B 钴蓝**：蓝色是数据 / BI 产品最稳妥的主色，和成功绿、警告橙、错误红的语义天然分得开，跟 SuperSonic 原有的 Ant Design 生态也最协调。
2. **想突出 AI 调性就选 C 靛紫**：原版 Copilot 的 hover 投影本来就是紫色 `rgba(109,74,255)`，品牌上能接得上。accent 改成青色和主色形成互补。
3. **短期不想动视觉就选 A**：只改 4 个值（dark `primary-fg`、error、accent、muted 微调），零风险。
4. **D 赭橙有个性，但要注意**：「设置（橙）/ 删除（绯红）」并排时色相比较近，建议删除这类危险操作额外加图标或二次确认。

> [!WARNING]
> 不管选哪套，Logo 的红色 R 角标（`#ff4d4f → #cf1322`）都和 error 红同色相。B、C 两套里问题不大；D 和 A 建议把角标改成跟随 `--s2-accent` 或保持品牌红但不出现在错误提示附近。
