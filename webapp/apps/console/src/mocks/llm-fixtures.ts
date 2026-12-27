// 大模型连接 fixture(切片 p2-3 §4):脱敏——apiKey 全为后端占位 "******"(GET /json
// 的真实形态);secretKey 为假占位串(仅用于验证 JSON 模式渲染前替换与 DOM 脱敏红线,
// 非真实密钥产物)。MSW(单测)与 Playwright page.route(e2e)共用。
import type {
  AgentUsage,
  ChatModel,
  ChatModelDebugResp,
  ChatModelUsageResp,
  Parameter,
} from '../features/llm/api';
// 值只从叶子模块取(见 constants.ts 头注):经 api.ts 会把 auth.ts 拉进 Playwright Node 侧。
import { API_KEY_MASK } from '../features/llm/constants';

/** 假 secretKey 占位(红线:不得渲染进 DOM;保存时须被内存原值替换回传)。 */
export const SECRET_KEY_PLACEHOLDER = 'fixture-secret-placeholder';

export const llmFixtures: ChatModel[] = [
  {
    id: 1,
    name: 'demo-openai',
    description: '演示 OpenAI 协议连接(fixture 脱敏样例)',
    createdBy: 'admin',
    admin: 'admin',
    viewers: ['alice'],
    updatedAt: '2026-01-01T10:00:00',
    config: {
      provider: 'OPEN_AI',
      baseUrl: 'https://fixture-api.example.com/v1',
      apiKey: API_KEY_MASK,
      modelName: 'gpt-4o',
      temperature: 0.0,
      timeOut: 60,
      secretKey: SECRET_KEY_PLACEHOLDER,
    },
  },
  {
    id: 2,
    name: 'demo-ollama',
    description: '演示 Ollama 本地模型',
    createdBy: 'alice',
    admin: 'alice',
    viewers: [],
    updatedAt: '2026-01-14T10:00:00',
    config: {
      provider: 'OLLAMA',
      baseUrl: 'http://fixture-ollama:11434',
      modelName: 'qwen2.5',
      timeOut: 120,
    },
  },
  {
    id: 3,
    name: 'demo-dify',
    description: '演示 Dify 协议连接',
    createdBy: 'bob',
    admin: 'bob',
    viewers: [],
    updatedAt: '2025-12-20T10:00:00',
    config: {
      provider: 'DIFY',
      baseUrl: 'https://fixture-dify.example.com/v1',
      apiKey: API_KEY_MASK,
      modelName: 'demo-app',
      timeOut: 60,
    },
  },
];

/** 动态参数 fixture(getModelParameters;name/module/dataType/candidateValues/dependencies 形态对齐后端)。 */
export const llmParametersFixture: Parameter[] = [
  {
    name: 'provider',
    comment: '接口协议',
    dataType: 'list',
    module: '对话模型配置',
    defaultValue: 'OPEN_AI',
    value: '',
    candidateValues: ['OPEN_AI', 'OLLAMA', 'DIFY'],
  },
  {
    name: 'baseUrl',
    comment: 'BaseUrl',
    dataType: 'string',
    module: '对话模型配置',
    value: '',
    candidateValues: [],
    dependencies: [
      {
        name: 'provider',
        show: { includesValue: ['OPEN_AI', 'OLLAMA', 'DIFY'] },
        setDefaultValue: { OPEN_AI: 'https://fixture-api.example.com/v1' },
      },
    ],
  },
  {
    name: 'apiKey',
    comment: 'ApiKey',
    dataType: 'password',
    module: '对话模型配置',
    value: '',
    candidateValues: [],
    dependencies: [
      {
        name: 'provider',
        show: { includesValue: ['OPEN_AI', 'DIFY'] },
        setDefaultValue: {},
      },
    ],
  },
  {
    name: 'modelName',
    comment: 'ModelName',
    dataType: 'string',
    module: '对话模型配置',
    value: '',
    candidateValues: [],
  },
  {
    name: 'temperature',
    comment: 'Temperature',
    dataType: 'slider',
    module: '对话模型配置',
    defaultValue: '0.0',
    value: '',
    candidateValues: [],
  },
];

/** 调试失败约定:prompt 含该标记时 debugConnection 返回 AUTH_ERROR 样例(带 suggestion)。 */
export const DEBUG_FAIL_MARKER = 'forbidden';

export function llmDebugFixture(prompt?: string): ChatModelDebugResp {
  if (prompt && prompt.includes(DEBUG_FAIL_MARKER)) {
    return {
      success: false,
      errorType: 'AUTH_ERROR',
      httpStatus: 401,
      latencyMs: 128,
      resolvedEndpoint: 'https://fixture-api.example.com/v1/chat/completions',
      errorMessage: 'Incorrect API key provided (fixture 模拟)',
      suggestion: '检查 API Key 是否有效,确认账号仍有额度',
    };
  }
  return {
    success: true,
    errorType: 'NONE',
    httpStatus: 200,
    latencyMs: 742,
    resolvedEndpoint: 'https://fixture-api.example.com/v1/chat/completions',
    effectiveConfig: {
      provider: 'OPEN_AI',
      baseUrl: 'https://fixture-api.example.com/v1',
      modelName: 'gpt-4o',
      temperature: 0,
      timeoutSeconds: 60,
      apiKeyConfigured: true,
      apiKeyMasked: 'sk-***abc',
    },
    responsePreview: 'fixture:模型回复预览',
    tokenUsage: { inputTokens: 18, outputTokens: 24, totalTokens: 42 },
  };
}

/** 引用预检 fixture:模型 1 被 2 个 agent 引用(禁删),其余无引用。 */
export const llmUsagesFixture: Record<string, ChatModelUsageResp> = {
  1: {
    modelId: 1,
    agentCount: 2,
    enabledAppCount: 1,
    disabledAppCount: 1,
    agents: [
      { agentId: 11, agentName: '客服助手', agentStatus: 1 } satisfies AgentUsage,
      { agentId: 12, agentName: '数据分析', agentStatus: 0 } satisfies AgentUsage,
    ],
  },
};

/** 连接测试失败约定:模型名为该值时 testConnection 返回 500。 */
export const TEST_CONN_FAIL_NAME = 'bad-model';

/** 删除失败的约定 id(fixture 模拟信封 code=500)。 */
export const DELETE_FAIL_ID = 999;
