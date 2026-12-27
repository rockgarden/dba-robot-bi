// agent 契约常量叶子模块(零依赖):fixtures/e2e 在 Playwright Node 侧直接 import,
// 不能经 api.ts → client.ts → auth.ts 引入 import.meta.env(浏览器编译期注入)。
// 同 features/llm/constants.ts 约定。
/** Agent.status 语义(旧版 AgentsSection.tsx:60):1=已启用,0=已禁用。 */
export const AGENT_STATUS_ENABLED = 1;
export const AGENT_STATUS_DISABLED = 0;

/**
 * 单测/e2e 失败档约定:updateNonVersionedFields/DELETE 对该 id 返回 403
 * (模拟「前端启发式通过但后端拒绝」——验 403 兜底真实呈现,任务包 §0.b-7)。
 */
export const AGENT_FORBIDDEN_ID = 4;
