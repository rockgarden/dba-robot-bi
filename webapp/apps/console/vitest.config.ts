import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    // P6-1 起 chat-ui 包（workspace 源码直引）单测一并纳入 vitest
    include: ['src/**/*.{test,spec}.{ts,tsx}', '../../packages/chat-ui/src/**/*.{test,spec}.{ts,tsx}'],
    // e2e/*.spec.ts 归 Playwright（pnpm run e2e），vitest 只跑 src + chat-ui 单测
    exclude: ['**/node_modules/**', 'e2e/**'],
  },
});
