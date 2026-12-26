import { defineConfig } from '@playwright/test';

// P2-1 e2e 基建：vite dev server（8794）+ 用例内 page.route 拦 API，
// fixture 与 vitest 单测共用 src/mocks/database-fixtures（切片 p2-1 §6）。
// Spring 分流深链（/webapp/database forward）与缓存响应头验证属于部署验收，
// 见任务包 p2-1-database-list.md §8，不在本配置内。
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:8794',
  },
  webServer: {
    command: 'pnpm run dev',
    url: 'http://localhost:8794',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
