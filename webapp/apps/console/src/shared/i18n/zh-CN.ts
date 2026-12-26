// 文案 key 化（计划 §3.2 i18n 行）：新壳从第一天用 key 化文案，默认只交付 zh-CN（§11 D3 默认假设）。
// P1 的 i18n ADR 若引入 react-i18next，本文件的 key 结构保持不变。
export const zhCN = {
  'console.title': 'SuperSonic 控制台',
  'home.heading': '新控制台（空壳）',
  'home.description': '本页用于验证 Spring 分流、双主题与工程护栏，不承载业务功能。',
  'home.theme.light': '浅色',
  'home.theme.dark': '深色',
  'home.theme.label': '主题',
  'home.token.present': '已检测到登录令牌',
  'home.token.absent': '未检测到登录令牌（访问受保护接口时会跳转旧登录页）',
  'home.manifest.label': '已迁移路由清单',
  'home.legacy.link': '返回旧版界面',
  'common.loading': '加载中…',
  'app.errorFallback.title': '页面出错了，请刷新重试',
  'app.errorFallback.retry': '刷新重试',
  'graph-spike.heading': 'G6 4.8 封装 spike（只读概览画布）',
  'graph-spike.description':
    '验证 G6 4.8 在新栈（Vite 6 / React 19 / 严格 TS）下可封装、可懒加载为独立 chunk；自定义节点与 dagre 布局可用。结论见 ADR-0002。',
  'graph-spike.hint': '只读概览：支持画布拖拽与缩放；关系与字段编辑走表单抽屉（计划 §4.2）。',
  'editor-spike.heading': '编辑器选型 spike（已定：CodeMirror 6）',
  'editor-spike.description':
    'P0 对比 CodeMirror 6 与 Ace（react-ace 15 + ace-builds 1.45）：gzip 142.4 KB vs 149.8 KB，且 CM6 无第三方 React 包装器、可随 extension 裁剪。结论见 ADR-0003。',
  'editor-spike.cm6.label': 'CodeMirror 6（codemirror + @codemirror/lang-sql，懒加载独立 chunk）',
} as const;

export type MessageKey = keyof typeof zhCN;
