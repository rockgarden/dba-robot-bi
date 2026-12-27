// 数据库连接密码的对外占位符,与后端 DatabaseResp.PASSWORD_MASK 对齐(切片
// p2-fix-secrets-masking)。零依赖叶子模块:e2e/Playwright Node 侧只能从这里导入
// 运行时值,不得经 api.ts → client.ts → auth.ts 链(会把 import.meta.env 带进 Node),
// 约定同 features/llm/constants.ts。
export const PASSWORD_MASK = '******';
