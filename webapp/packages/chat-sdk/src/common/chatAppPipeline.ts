export type ChatAppPipelineGroup = {
  title: string;
  description: string;
  appKeys: string[];
};

export type ChatAppRuntimeMeta = {
  name?: string;
  description?: string;
  enable?: boolean;
};

export type ChatAppConfigMap = Record<string, ChatAppRuntimeMeta>;

export type ChatAppConfigMeta = {
  appKey: string;
  stageTitle: string;
  sceneLabel: string;
};

/**
 * 「助理配置 → 问答配置」的主流水线阶段分组（单一数据源，由 AgentForm 与 PipelineDebugPanel 共用）。
 */
export const CHAT_APP_PIPELINE_GROUPS: ChatAppPipelineGroup[] = [
  {
    title: '问题理解',
    description: '按需补全多轮对话上下文',
    appKeys: ['REWRITE_MULTI_TURN'],
  },
  {
    title: '意图与问题规划',
    description: '识别查询意图、消歧追问、判断数据范围并按需拆解',
    appKeys: [
      'QUERY_PLANNER',
      'INTENT_ANALYSIS',
      'QUERY_CLARIFICATION',
      'QUERY_DECOMPOSE_NECESSITY',
      'QUERY_DECOMPOSE',
    ],
  },
  {
    title: 'SQL 生成与修正',
    description: '生成语义 SQL，并按需修正语义或物理 SQL',
    appKeys: ['S2SQL_PARSER', 'S2SQL_CORRECTOR', 'PHYSICAL_SQL_CORRECTOR'],
  },
  {
    title: '结果与回答',
    description: '整理查询结果并生成面向用户的回答',
    appKeys: ['DATA_INTERPRETER', 'UNIT_COMPLETION_PARSER'],
  },
];

/**
 * 「助理配置 → 问答配置」的分支与旁路分组（单一数据源，由 AgentForm 与 PipelineDebugPanel 共用）。
 */
export const CHAT_APP_BRANCH_GROUPS: ChatAppPipelineGroup[] = [
  {
    title: '条件分支',
    description: '只在非数据查询、能力与数据范围咨询或解析异常时触发',
    appKeys: ['SMALL_TALK', 'REWRITE_ERROR_MESSAGE'],
  },
  {
    title: '记忆旁路',
    description: '评估记忆内容，不属于每轮查询的必经步骤',
    appKeys: ['MEMORY_REVIEW'],
  },
];

/**
 * 当运行时尚未加载到后端 ChatApp.name 时的兜底中文名称。
 */
export const DEFAULT_CHAT_APP_LABELS: Record<string, string> = {
  REWRITE_MULTI_TURN: '多轮对话改写',
  QUERY_PLANNER: '意图与问题规划',
  INTENT_ANALYSIS: '意图与需求分析',
  QUERY_CLARIFICATION: '歧义澄清追问',
  QUERY_DECOMPOSE_NECESSITY: '拆解必要性判定',
  QUERY_DECOMPOSE: '多数据集问题拆解',
  S2SQL_PARSER: '语义SQL解析',
  S2SQL_CORRECTOR: '语义SQL修正',
  PHYSICAL_SQL_CORRECTOR: '物理SQL修正',
  DATA_INTERPRETER: '结果数据解读',
  UNIT_COMPLETION_PARSER: '单位补全解析器',
  SMALL_TALK: '闲聊与能力引导',
  REWRITE_ERROR_MESSAGE: '异常提示改写',
  MEMORY_REVIEW: '记忆启用评估',
};

export const formatPipelineStageNumber = (index: number): string => {
  return String(index + 1).padStart(2, '0');
};

const findGroupedStageTitle = (appKey: string): string | undefined => {
  for (let i = 0; i < CHAT_APP_PIPELINE_GROUPS.length; i += 1) {
    const group = CHAT_APP_PIPELINE_GROUPS[i];
    if (group.appKeys.includes(appKey)) {
      return `${formatPipelineStageNumber(i)} ${group.title}`;
    }
  }
  for (let i = 0; i < CHAT_APP_BRANCH_GROUPS.length; i += 1) {
    const group = CHAT_APP_BRANCH_GROUPS[i];
    if (group.appKeys.includes(appKey)) {
      return group.title;
    }
  }
  return undefined;
};

export const getChatAppStageTitle = (appKey: string): string => {
  return findGroupedStageTitle(appKey) || '其他场景';
};

export const isKnownChatAppKey = (
  appKey: string,
  runtimeChatApps?: ChatAppConfigMap
): boolean => {
  return Boolean(
    findGroupedStageTitle(appKey) ||
      DEFAULT_CHAT_APP_LABELS[appKey] ||
      runtimeChatApps?.[appKey]
  );
};

export const resolveChatAppConfigMeta = (
  appKey: string,
  runtimeChatApps?: ChatAppConfigMap
): ChatAppConfigMeta | undefined => {
  if (!isKnownChatAppKey(appKey, runtimeChatApps)) {
    return undefined;
  }
  const runtimeName = runtimeChatApps?.[appKey]?.name?.trim();
  return {
    appKey,
    stageTitle: getChatAppStageTitle(appKey),
    sceneLabel: runtimeName || DEFAULT_CHAT_APP_LABELS[appKey] || appKey,
  };
};
