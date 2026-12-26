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
          // 其余包（G6、CodeMirror 等懒加载依赖）跟随导入方所在 chunk，不合并
          return undefined;
        },
      },
    },
  },
  server: {
    port: 8794,
  },
}));
