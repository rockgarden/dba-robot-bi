// llm 契约常量叶子模块(零依赖):fixtures/e2e 在 Playwright Node 侧直接 import,
// 不能经 api.ts → client.ts → auth.ts 引入 import.meta.env(浏览器编译期注入)。
/** 后端 API_KEY_MASK(ChatModelConfig 常量,契约 GET /json 已按此脱敏)。 */
export const API_KEY_MASK = '******';

/** 接口协议枚举展示名(对齐 mockup §2.9 llmProviderTag;未收录枚举回退原值)。 */
export const LLM_PROVIDER_LABELS: Record<string, string> = {
  OPEN_AI: 'OpenAI',
  OLLAMA: 'Ollama',
  DEEPSEEK: 'DeepSeek',
  QWEN: '通义千问',
  AZURE: 'Azure OpenAI',
};

export function llmProviderLabel(provider: string | undefined | null): string {
  if (!provider) {
    return '';
  }
  return LLM_PROVIDER_LABELS[provider] ?? provider;
}
