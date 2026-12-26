import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 计划 §5.1：新控制台构建到 /webapp-next/，路由 basename 仍为 /webapp。
export default defineConfig({
  base: '/webapp-next/',
  plugins: [react()],
  build: {
    sourcemap: true,
  },
  server: {
    port: 8794,
  },
});
