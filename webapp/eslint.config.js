import { createRequire } from 'node:module';

// 插件物理上装在 apps/console（pnpm 严格布局，webapp 根 node_modules 无提升），
// 以 console 的 package.json 为 require 锚点解析，避免把 eslint 依赖重复声明到根。
const consoleRequire = createRequire(new URL('./apps/console/package.json', import.meta.url));
const reactHooks = consoleRequire('eslint-plugin-react-hooks');
const tseslint = consoleRequire('typescript-eslint');

// eslint 配置位于 workspace 根（webapp/）：P6-1 起 lint 范围含 packages/chat-ui
// （workspace 源码直引），ESLint 9 flat config 只会匹配配置文件目录内/之下的文件，
// 放在 apps/console 时目录外包一律 "outside of base path" 忽略，故上移到公共祖先。
// lint 脚本（apps/console/package.json）以 console 为 cwd 传入 `.` 与
// ../../packages/chat-ui/src，legacy supersonic-fe 不在参数内、不进 lint。
export default tseslint.config(
  { ignores: ['**/dist', '**/node_modules', '**/route-manifest.json', '**/test-results'] },
  ...tseslint.configs.recommended,
  {
    files: ['apps/console/**/*.{ts,tsx}', 'packages/chat-ui/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // 计划 §6.3：新工程 no-explicit-any 报错；API 层只用 packages/contracts 生成类型
      '@typescript-eslint/no-explicit-any': 'error',
      // 计划 §3.1：新工程不得从旧工程 src 深层 import
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/supersonic-fe/**', '**/chat-sdk/**'],
              message:
                '新控制台禁止引用旧工程（计划 §3.1）。需要复用的纯逻辑先抽成独立模块并补测试，再引入新工程。',
            },
          ],
        },
      ],
    },
  },
);
