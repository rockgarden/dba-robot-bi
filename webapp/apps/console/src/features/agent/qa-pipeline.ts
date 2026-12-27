// 问答配置流水线静态数据(切片 p3-2):阶段分组、场景键兜底名、变量提示。
// 复刻自 chat-sdk/src/common/chatAppPipeline.ts(纯常量单一数据源,零运行时依赖——
// 任务包 §0.b-1:分组结构/键名与旧版逐字一致,新壳不引 chat-sdk 包)。
// 场景键为 UPPER_CASE(与后端 ChatAppManager/getModelAppList 键一致,任务包 §0.b-1)。

export type QaPipelineGroup = {
  title: string;
  description: string;
  appKeys: string[];
};

/** 主流水线阶段(01→04 执行顺序)。 */
export const CHAT_APP_PIPELINE_GROUPS: QaPipelineGroup[] = [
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
    description: '生成语义 SQL,并按需修正语义或物理 SQL',
    appKeys: ['S2SQL_PARSER', 'S2SQL_CORRECTOR', 'PHYSICAL_SQL_CORRECTOR'],
  },
  {
    title: '结果与回答',
    description: '整理查询结果并生成面向用户的回答',
    appKeys: ['DATA_INTERPRETER', 'UNIT_COMPLETION_PARSER'],
  },
];

/** 分支与旁路(非每轮必经)。 */
export const CHAT_APP_BRANCH_GROUPS: QaPipelineGroup[] = [
  {
    title: '条件分支',
    description: '只在非数据查询、能力与数据范围咨询或解析异常时触发',
    appKeys: ['SMALL_TALK', 'REWRITE_ERROR_MESSAGE'],
  },
  {
    title: '记忆旁路',
    description: '评估记忆内容,不属于每轮查询的必经步骤',
    appKeys: ['MEMORY_REVIEW'],
  },
];

/** 运行时尚未加载到后端 ChatApp.name 时的兜底中文名(服务端 name 优先)。 */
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

export function formatPipelineStageNumber(index: number): string {
  return String(index + 1).padStart(2, '0');
}

/** QUERY_PLANNER 主场景:无独立 prompt 编辑器(主开关+高级子场景链接,任务包 §0.b-5)。 */
export function isPlannerScene(appKey: string): boolean {
  return appKey === 'QUERY_PLANNER';
}

/** 提示词模板可用变量提示(旧版 getPromptVariableTips;三场景特化,其余默认)。 */
const DEFAULT_PROMPT_TIPS = [
  '自定义提示词模板可嵌入以下变量,将由系统自动进行替换:',
  '-{{question}} :替换成当前用户问题',
  '-{{schema}} :替换成数据集语义信息(含 SideInfo 时间与上下文补充信息)',
  '-{{currentDate}} :替换成当前日期(YYYY-MM-DD)',
];

const PROMPT_TIPS_BY_APP: Record<string, string[]> = {
  S2SQL_CORRECTOR: [
    '自定义提示词模板可嵌入以下变量,将由系统自动进行替换:',
    '-{{question}} :替换成当前用户问题',
    '-{{schema}} :替换成数据集语义信息(含 SideInfo 时间与上下文补充信息)',
    '-{{sql}} :替换成待审查与修正的语义 SQL(也兼容 {{inputSql}} / {{input_sql}})',
    '-{{sideInfo}} :替换成附加上下文信息(如 CurrentDate、LatestDataTime、术语等)',
    '-{{currentDate}} :替换成当前日期(YYYY-MM-DD)',
  ],
  PHYSICAL_SQL_CORRECTOR: [
    '自定义提示词模板可嵌入以下变量,将由系统自动进行替换:',
    '-{{question}} :替换成当前用户问题',
    '-{{sql}} :替换成待优化的物理执行 SQL',
  ],
  MEMORY_REVIEW: [
    '自定义提示词模板可嵌入以下变量,将由系统自动进行替换:',
    '-{{question}} :替换成记忆对应的用户问题',
    '-{{schema}} :替换成记忆对应的 Schema 语义信息',
    '-{{side_info}} :替换成补充上下文信息(如 CurrentDate、LatestDataTime、领域术语等)',
    '-{{sql}} :替换成待评估的语义 SQL(S2SQL)',
  ],
};

export function getPromptVariableTips(appKey: string): string[] {
  return PROMPT_TIPS_BY_APP[appKey] ?? DEFAULT_PROMPT_TIPS;
}
