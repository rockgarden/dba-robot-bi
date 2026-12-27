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
          if (/node_modules\/(.pnpm\/)?(antd|@rc-component|@ant-design|dayjs|@emotion|stylis|clsx|is-mobile)@/.test(id)) {
            return 'vendor-antd';
          }
          // CodeMirror 归命名懒加载 chunk:被 SQL 抽屉与 spike 两个懒 chunk 共享,
          // 若跟随导入方会被 Rollup 提升为 index-*.js 共享块,污染首屏 size glob。
          // scoped 包在 pnpm 下的形态是 .pnpm/@codemirror+state@x/...node_modules/@codemirror/state/,
          // 必须按嵌套 node_modules/<pkg>/ 前缀匹配,包名@ 写法对 scoped 包失配
          if (/node_modules\/(@codemirror|@lezer|codemirror|crelt)(\/|\+|@)/.test(id)) {
            return 'codemirror-sql-editor';
          }
          // G6 归命名懒加载 chunk(p4b-1):语义画布接入后 G6 被 spike 页与模型页签两个
          // 懒 chunk 共享,不归组会被 Rollup 提升进 index-*.js 首屏块击穿 270KB 门禁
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
  },
}));
