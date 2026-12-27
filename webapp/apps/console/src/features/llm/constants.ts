// llm 契约常量叶子模块(零依赖):fixtures/e2e 在 Playwright Node 侧直接 import,
// 不能经 api.ts → client.ts → auth.ts 引入 import.meta.env(浏览器编译期注入)。
/** 后端 API_KEY_MASK(ChatModelConfig 常量,契约 GET /json 已按此脱敏)。 */
export const API_KEY_MASK = '******';
