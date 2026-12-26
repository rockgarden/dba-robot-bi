import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 计划 §5.1：构建产物挂在 /webapp-next/，生产环境路由 basename 为 /webapp
//（由 Spring ConsoleRouteFilter 把 /webapp/<已迁移路径> forward 到 /webapp-next/index.html）。
// dev 模式没有 Spring 分流，base 用 / 配合 router basename /，直接访问 http://localhost:8794/<路由>。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/webapp-next/' : '/',
  plugins: [react()],
  build: {
    sourcemap: true,
  },
  server: {
    port: 8794,
  },
}));
