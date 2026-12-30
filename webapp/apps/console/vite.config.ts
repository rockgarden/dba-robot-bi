import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 遥测事件带 release 字段（telemetry-plan.md §2），取 package.json 版本
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string;
};

// 计划 §5.1：构建产物挂在 /webapp-next/，生产环境路由 basename 为 /webapp
//（由 Spring ConsoleRouteFilter 把 /webapp/<已迁移路径> forward 到 /webapp-next/index.html）。
// dev 模式没有 Spring 分流，base 用 / 配合 router basename /，直接访问 http://localhost:8794/<路由>。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/webapp-next/' : '/',
  plugins: [react()],
  define: {
    __APP_RELEASE__: JSON.stringify(pkg.version),
  },
  build: {
    sourcemap: true,
    // 分层拆包（P1-3，基线报告 §2）：framework 层与业务层分离，
    // 业务迭代只失效 entry 小块；首屏 JS 合计量不变（均为静态 import）
    rollupOptions: {
      output: {
        manualChunks(id) {
          // chat-ui workspace 包源码路径不含 node_modules 字样,必须放在下方守卫之前,
          // 否则规则是死代码(P6-1 勘误:守卫在前时 chat-ui 源码落进按公共祖先目录自动
          // 命名的 src-*.js 懒 chunk,size-limit 的 chat-ui 条目只剩 axios,契约失真)。
          // chat-ui 包源码+axios 归命名懒加载 chunk(P6-1):chat-page 与 agent 对话测试模态
          // 两个懒入口共享,不归组会被 Rollup 提升进 index-*.js 首屏块击穿 270KB 门禁
          // (codemirror/graph-canvas 同款先例)。
          // P6-2 勘误:echarts 不归 graph-canvas——该块现值 444.6/460KB 放不下(+50KB 必爆),
          // 改与 react-markdown 各自成独立懒块,先于 chat-ui 通配命中:
          //   chat-echarts=msg-charts-bundle(唯一 import echarts/zrender 处,生态包自然跟随该动态 chunk);
          //   chat-markdown=msg-markdown(react-markdown 生态同上)。
          // dayjs 随包:业务唯一引用方是 chat-ui(时间格式化);不显式归组会被 Rollup
          // 提升进 vendor-antd 首屏(+3.2KB gzip,P6-1 实测),归 chat-ui 后零首屏增量。
          if (id.includes('packages/chat-ui/src/components/msg-charts-bundle')) {
            return 'chat-echarts';
          }
          if (/node_modules\/(.pnpm\/)?(echarts|zrender)@/.test(id)) {
            return 'chat-echarts';
          }
          if (id.includes('packages/chat-ui/src/components/msg-markdown')) {
            return 'chat-markdown';
          }
          // P6-3:调试面板独立懒块(chat-item React.lazy 动态引)——debug-panel 及其专属的
          // trace-node-meta(EXACT_NODE_META 大表)、debug-artifact-view、chat-app-pipeline
          // 一并归入 chat-debug，释放 chat-ui 主懒块 ~5KB gzip 余量。
          if (
            id.includes('packages/chat-ui/src/components/debug-panel')
            || id.includes('packages/chat-ui/src/components/debug-artifact-view')
            || id.includes('packages/chat-ui/src/utils/trace-node-meta')
            || id.includes('packages/chat-ui/src/utils/chat-app-pipeline')
          ) {
            return 'chat-debug';
          }
          // P6-4:Copilot 悬浮球壳独立懒块(AppShell 动态 import exports 子路径
          // "@supersonic/chat-ui/copilot")——壳代码不挤 chat-ui 主懒块;其内部静态引
          // Chat 共享 chat-ui chunk。
          if (id.includes('packages/chat-ui/src/copilot')) {
            return 'chat-copilot';
          }
          if (
            id.includes('packages/chat-ui/src')
            || /node_modules\/(.pnpm\/)?(axios|dayjs)@/.test(id)
          ) {
            return 'chat-ui';
          }
          if (!id.includes('node_modules')) {
            return undefined;
          }
          if (/node_modules\/(.pnpm\/)?(react|react-dom|scheduler)@/.test(id)) {
            return 'vendor-react';
          }
          if (/node_modules\/(.pnpm\/)?react-router@/.test(id)) {
            return 'vendor-router';
          }
          if (/node_modules\/(.pnpm\/)?@tanstack/.test(id)) {
            return 'vendor-query';
          }
          // CodeMirror 归命名懒加载 chunk:被 SQL 抽屉与 JSON 模态等懒 chunk 共享,
          // 若跟随导入方会被 Rollup 提升为 index-*.js 共享块,污染首屏 size glob。
          // scoped 包在 pnpm 下的形态是 .pnpm/@codemirror+state@x/...node_modules/@codemirror/state/,
          // 必须按嵌套 node_modules/<pkg>/ 前缀匹配,包名@ 写法对 scoped 包失配
          if (/node_modules\/(@codemirror|@lezer|codemirror|crelt)(\/|\+|@)/.test(id)) {
            return 'codemirror-sql-editor';
          }
          // G6 归命名懒加载 chunk(p4b-1):模型页签只读画布与关系抽屉使用,
          // 不归组会被 Rollup 提升进 index-*.js 首屏块击穿 270KB 门禁
          // (codemirror 同款先例;canvas 2d 依赖的 @antv 子包一并归组)
          if (/node_modules\/(@antv)(\/|\+|@)/.test(id)) {
            return 'graph-canvas';
          }
          // 其余懒加载依赖跟随导入方所在 chunk，不合并
          return undefined;
        },
      },
    },
  },
  server: {
    port: 8794,
    proxy: {
      '/api': {
        target: 'http://localhost:9080',
        changeOrigin: true,
      },
    },
  },
}));
