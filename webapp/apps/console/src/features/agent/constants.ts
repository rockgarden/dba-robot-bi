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

/** ChatMemory.status 语义(chat/common/ChatMemory.java):PENDING=待评估;ENABLED=已启用(入向量库召回);DISABLED=已禁用。 */
export const MEMORY_STATUS_PENDING = 'PENDING';
export const MEMORY_STATUS_ENABLED = 'ENABLED';
export const MEMORY_STATUS_DISABLED = 'DISABLED';
export type MemoryStatus = 'PENDING' | 'ENABLED' | 'DISABLED';

/** 记忆评估结果(POSITIVE=通过,NEGATIVE=不通过;后端 createMemory 硬置 humanReviewRet=POSITIVE)。 */
export const MEMORY_REVIEW_POSITIVE = 'POSITIVE';
export const MEMORY_REVIEW_NEGATIVE = 'NEGATIVE';
export type MemoryReviewResult = 'POSITIVE' | 'NEGATIVE';

/** 记忆状态 → i18n key 尾段映射(徽标;任务包签字用例 3;字面量联合供模板键类型收窄)。 */
export const MEMORY_STATUS_LABEL_KEYS: Record<MemoryStatus, 'pending' | 'enabled' | 'disabled'> = {
  PENDING: 'pending',
  ENABLED: 'enabled',
  DISABLED: 'disabled',
};
