# ADR-0003：SQL/提示词编辑器选型——CodeMirror 6

- 状态：已接受并签字（2026-12-26，Wang Kan 同意对比结论；同栈实测两候选见下）
- 日期：2026-12-26
- 关联：webapp-refactor-plan.md §4.2 SQL/提示词编辑行、§10 第 4 条

## 决策

新工程编辑器统一用 **CodeMirror 6**：

| 依赖 | 版本 | 说明 |
|---|---|---|
| codemirror | ^6.0.2 | 元包（basicSetup） |
| @codemirror/lang-sql | ^6.8.0 | SQL 语法/补全；提示词编辑复用同底座（换 language extension 即可） |
| @codemirror/state、@codemirror/view | ^6.5 / ^6.34 | **直接依赖**（pnpm 严格隔离不允许引传递依赖，CM6 官方亦如此推荐） |

封装：`src/features/code-editor/codemirror-sql-editor.tsx`——`ref + useEffect` 建 `EditorView`，`basicSetup + sql()` + updateListener 回传 onChange；懒加载独立 chunk。

## 对比数据（2026-12-26，同一 Vite 6 构建，均为懒加载独立 chunk）

| 候选 | chunk | gzip |
|---|---|---|
| CodeMirror 6（basicSetup + lang-sql + state/view） | 433.62 kB | **142.35 kB** |
| Ace（react-ace 15.0.0 + ace-builds 1.45.2，mode-sql + theme-monokai） | 533.26 kB | **149.84 kB** |

## 决定性因素

1. **包体**：CM6 更小，且 basicSetup 是全家桶——正式切片换 `minimalSetup` 或按需挑 extension 还能再降；Ace 底座压缩空间小。
2. **无第三方 React 包装器**：CM6 直接用原生 DOM API；react-ace 即使 15.0.0 已官方支持 React 19，仍多一层 class 包装与 prop-types/diff-match-patch 传递链，React 大版本升级时是长期耦合点。
3. **工程质量**：CM6 原生 ESM + TS、extension 组合模型与计划 §3.2「单一 typed client / 显式依赖」取向一致，维护活跃。
4. **旧工程 Ace（react-ace 10 + ace-builds 1.4，React 19 无官方支持）不作为候选基线**；对比采用现代版 react-ace 15，结论对 Ace 更有利仍然胜出。

## spike 证据（2026-12-26，standalone 生产环境浏览器实测）

- `/webapp/console-spike/editor`：`.cm-editor` 唯一、SQL 高亮渲染正常（DOM 断言）；
- 键入 ` -- cm6-ok` 落入文档末行（输入与 onChange 链路通）；
- 深链经 Spring 前缀分流 200 进新版；lint/tsc/vitest/build 门禁全绿。

## 代价与注意

- ace-builds 的语法检查 worker 在 Vite 下需额外配置；spike 页 `useWorker: false`，正式切片如需 lint 级检查再配 worker 插件，否则保持关闭（高亮不受影响）。
- CM6 的非受控初值 + onChange 是 spike 范围；受控 value 同步（外部改值回填）在 P2 切片按需补。
- react-ace / ace-builds **未入库**；对比数据以本 ADR 为证。旧工程的 Ace 在 P7 旧版删除时一并下线。
