import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    // e2e/*.spec.ts 归 Playwright（pnpm run e2e），vitest 只跑 src 单测
    exclude: ['**/node_modules/**', 'e2e/**'],
  },
});
