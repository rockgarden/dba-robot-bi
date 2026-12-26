import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'route-manifest.json'] },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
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
