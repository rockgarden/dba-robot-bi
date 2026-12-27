// 问答配置流水线静态数据（P6-3，复刻自 chat-sdk/src/common/chatAppPipeline.ts；
// console features/agent/qa-pipeline.ts 为同源第二副本——包方向约束三份各自独立，
// 分组结构/键名逐字一致，场景键 UPPER_CASE 与后端 ChatAppManager/getModelAppList 一致）。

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

/** 主流水线阶段分组（01→04 执行顺序）。 */
export const CHAT_APP_PIPELINE_GROUPS: { title: string; appKeys: string[] }[] = [
  { title: '问题理解', appKeys: ['REWRITE_MULTI_TURN'] },
  {
    title: '意图与问题规划',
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
    appKeys: ['S2SQL_PARSER', 'S2SQL_CORRECTOR', 'PHYSICAL_SQL_CORRECTOR'],
  },
  { title: '结果与回答', appKeys: ['DATA_INTERPRETER', 'UNIT_COMPLETION_PARSER'] },
];

/** 分支与旁路（非每轮必经）。 */
export const CHAT_APP_BRANCH_GROUPS: { title: string; appKeys: string[] }[] = [
  { title: '条件分支', appKeys: ['SMALL_TALK', 'REWRITE_ERROR_MESSAGE'] },
  { title: '记忆旁路', appKeys: ['MEMORY_REVIEW'] },
];

/** 运行时尚未加载到后端 ChatApp.name 时的兜底中文名（服务端 name 优先）。 */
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

const formatPipelineStageNumber = (index: number): string => String(index + 1).padStart(2, '0');

const findGroupedStageTitle = (appKey: string): string | undefined => {
  for (let i = 0; i < CHAT_APP_PIPELINE_GROUPS.length; i += 1) {
    const group = CHAT_APP_PIPELINE_GROUPS[i];
    if (group && group.appKeys.includes(appKey)) {
      return `${formatPipelineStageNumber(i)} ${group.title}`;
    }
  }
  for (const group of CHAT_APP_BRANCH_GROUPS) {
    if (group.appKeys.includes(appKey)) {
      return group.title;
    }
  }
  return undefined;
};

export const getChatAppStageTitle = (appKey: string): string =>
  findGroupedStageTitle(appKey) || '其他场景';

export const isKnownChatAppKey = (
  appKey: string,
  runtimeChatApps?: ChatAppConfigMap
): boolean =>
  Boolean(
    findGroupedStageTitle(appKey) || DEFAULT_CHAT_APP_LABELS[appKey] || runtimeChatApps?.[appKey]
  );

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
