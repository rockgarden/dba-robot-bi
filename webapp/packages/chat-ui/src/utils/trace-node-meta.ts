// trace 节点名解析（P6-3，等价平移 chat-sdk/src/components/ChatItem/traceNodeMeta.ts）：
// 静态映射表 + 动态 span 名 + promptMeta 兜底 → 中文展示名与问答配置路径。
import type { TraceNodeType } from '../types';
import {
  isKnownChatAppKey,
  resolveChatAppConfigMeta,
  type ChatAppConfigMap,
  type ChatAppConfigMeta,
} from './chat-app-pipeline';

export type ResolvedTraceNodeMeta = {
  displayName: string;
  rawName: string;
  hasAlias: boolean;
  config?: ChatAppConfigMeta;
  configTagText?: string;
  configPathText?: string;
};

type StaticNodeMapping = {
  displayName?: string;
  configAppKey?: string;
  /** 指向配置卡片内的具体子开关名称（如 DATA_INTERPRETER 下的「执行结果异常自动修正」） */
  configOptionHint?: string;
  /** true 时以运行时 ChatApp.name 作主展示名（kind === 'LLM' 自动追加 ' LLM'） */
  useSceneLabel?: boolean;
  /** true 时固定以 `${ChatApp.name} LLM` 作主展示名 */
  useSceneLabelWithLlmSuffix?: boolean;
};

const EXACT_NODE_META: Record<string, StaticNodeMapping> = {
  // 01 问题理解
  MultiTurnRewrite: { configAppKey: 'REWRITE_MULTI_TURN', useSceneLabel: true },
  QueryRewrite: { configAppKey: 'REWRITE_MULTI_TURN', useSceneLabelWithLlmSuffix: true },

  // 02 意图与问题规划
  QueryPlanner: { configAppKey: 'QUERY_PLANNER', useSceneLabel: true },
  IntentAnalysis: { configAppKey: 'INTENT_ANALYSIS', useSceneLabel: true },
  INTENT_ANALYSIS: { configAppKey: 'INTENT_ANALYSIS', useSceneLabelWithLlmSuffix: true },
  'QUERY_PLANNER:INTENT': { configAppKey: 'INTENT_ANALYSIS', useSceneLabelWithLlmSuffix: true },
  QueryClarification: { configAppKey: 'QUERY_CLARIFICATION', useSceneLabel: true },
  QUERY_CLARIFICATION: { configAppKey: 'QUERY_CLARIFICATION', useSceneLabelWithLlmSuffix: true },
  'QUERY_PLANNER:CLARIFICATION': {
    configAppKey: 'QUERY_CLARIFICATION',
    useSceneLabelWithLlmSuffix: true,
  },
  ClarificationFollowUp: { displayName: '澄清追问续写', configAppKey: 'QUERY_CLARIFICATION' },
  'QUERY_PLANNER:CLARIFICATION_REWRITE': {
    displayName: '追问回复改写 LLM',
    configAppKey: 'QUERY_PLANNER',
  },
  QUERY_DECOMPOSE_NECESSITY: {
    configAppKey: 'QUERY_DECOMPOSE_NECESSITY',
    useSceneLabelWithLlmSuffix: true,
  },
  'QUERY_PLANNER:NECESSITY': {
    configAppKey: 'QUERY_DECOMPOSE_NECESSITY',
    useSceneLabelWithLlmSuffix: true,
  },
  QueryDecomposition: { configAppKey: 'QUERY_DECOMPOSE', useSceneLabel: true },
  QUERY_DECOMPOSE: { configAppKey: 'QUERY_DECOMPOSE', useSceneLabelWithLlmSuffix: true },
  'QUERY_PLANNER:DECOMPOSE': { configAppKey: 'QUERY_DECOMPOSE', useSceneLabelWithLlmSuffix: true },

  // 03 SQL 生成与修正
  LLMSqlParser: { configAppKey: 'S2SQL_PARSER', useSceneLabel: true },
  OnePassSCSqlGenStrategy: { displayName: '语义SQL生成', configAppKey: 'S2SQL_PARSER' },
  LLMSqlCorrector: { configAppKey: 'S2SQL_CORRECTOR', useSceneLabel: true },
  LLMSqlCorrectorFallback: { displayName: '语义SQL修正(降级重试)', configAppKey: 'S2SQL_CORRECTOR' },
  LLMPhysicalSqlCorrector: { configAppKey: 'PHYSICAL_SQL_CORRECTOR', useSceneLabel: true },

  // 04 结果与回答
  DataInterpretProcessor: { configAppKey: 'DATA_INTERPRETER', useSceneLabel: true },
  DataInterpretProcessorVerify: {
    displayName: '结果数据解读校验',
    configAppKey: 'DATA_INTERPRETER',
  },
  SecondaryInterpretVerify: { displayName: '二次解读校验', configAppKey: 'DATA_INTERPRETER' },
  ExecutionFeedbackCorrector: {
    displayName: '执行反馈 SQL 纠错',
    configAppKey: 'DATA_INTERPRETER',
    configOptionHint: '执行结果异常自动修正',
  },
  RESULT_FEEDBACK_CORRECTING: {
    displayName: '结果异常反馈纠错',
    configAppKey: 'DATA_INTERPRETER',
    configOptionHint: '执行结果异常自动修正',
  },
  UnitCompletion: { configAppKey: 'UNIT_COMPLETION_PARSER', useSceneLabel: true },
  'UnitCompletion(PostCorrection)': {
    displayName: '单位补全解析(纠错后)',
    configAppKey: 'UNIT_COMPLETION_PARSER',
  },

  // 条件分支
  PlainTextExecutor: { configAppKey: 'SMALL_TALK', useSceneLabel: true },
  SMALL_TALK: { configAppKey: 'SMALL_TALK', useSceneLabelWithLlmSuffix: true },
  ErrorMsgRewriteProcessor: { configAppKey: 'REWRITE_ERROR_MESSAGE', useSceneLabel: true },
  ErrorMessageProcessor: {
    configAppKey: 'REWRITE_ERROR_MESSAGE',
    useSceneLabelWithLlmSuffix: true,
  },

  // 内部解析 / 映射 / 翻译 / 执行节点（非独立问答配置项）
  NL2SQLParser: { displayName: 'NL2SQL 问答解析' },
  NL2PluginParser: { displayName: '插件意图解析' },
  PlainTextParser: { displayName: '纯文本解析' },
  ParseInfoFormatProcessor: { displayName: '解析结果格式化' },
  QueryRecommendProcessor: { displayName: '相似问题推荐' },
  TimeCostCalcProcessor: { displayName: '耗时统计' },
  LightweightMap: { displayName: '轻量 Schema 预映射' },
  SchemaMapping: { displayName: 'Schema 映射' },
  KeywordMapper: { displayName: '关键词映射' },
  EmbeddingMapper: { displayName: '向量相似度映射' },
  EmbeddingLlmFilter: { displayName: '向量映射 LLM 过滤' },
  AgentDataSetMapper: { displayName: '助理数据集路由' },
  QueryFilterMapper: { displayName: '预设过滤条件映射' },
  PartitionTimeMapper: { displayName: '分区时间映射' },
  TermDescMapper: { displayName: '业务术语映射' },
  AllFieldMapper: { displayName: '全量字段映射' },
  RecallDynamicExemplars: { displayName: '动态示例召回' },
  FallbackAllFieldsRetry: { displayName: '全量字段降级重试' },
  SemanticParsing: { displayName: '语义解析阶段' },
  RuleSqlParser: { displayName: '规则 SQL 解析' },
  AggregateTypeParser: { displayName: '聚合类型解析' },
  TimeRangeParser: { displayName: '时间范围解析' },
  QueryTypeParser: { displayName: '查询类型解析' },
  S2SqlCorrecting: { displayName: 'S2SQL 修正阶段' },
  RuleSqlCorrector: { displayName: '规则 SQL 修正' },
  SchemaCorrector: { displayName: 'Schema 修正' },
  TimeCorrector: { displayName: '时间条件修正' },
  SelectCorrector: { displayName: 'SELECT 子句修正' },
  WhereCorrector: { displayName: 'WHERE 子句修正' },
  GroupByCorrector: { displayName: 'GROUP BY 修正' },
  HavingCorrector: { displayName: 'HAVING 修正' },
  AggCorrector: { displayName: '聚合函数修正' },
  GrammarCorrector: { displayName: 'SQL 语法修正' },
  SemanticTranslating: { displayName: '语义 SQL 翻译' },
  MultiFactSplitRewrite: { displayName: '多事实表拆分改写' },
  ParentGrainFanOutRewrite: { displayName: '父粒度防膨胀改写' },
  SqlQueryParser: { displayName: 'SQL 语义翻译器' },
  StructQueryParser: { displayName: '结构化查询翻译器' },
  OntologyQueryParser: { displayName: '本体查询翻译器' },
  MetricExpressionParser: { displayName: '指标表达式解析' },
  DimExpressionParser: { displayName: '维度表达式解析' },
  DefaultDimValueParser: { displayName: '默认维度值填充' },
  MetricRatioParser: { displayName: '衍生同环比解析' },
  SqlVariableParser: { displayName: 'SQL 变量替换' },
  DbDialectOptimizer: { displayName: '数据库方言优化' },
  ResultLimitOptimizer: { displayName: '结果条数限制优化' },
  QueryCacheLookup: { displayName: '查询缓存检索' },
  SqlExecutor: { displayName: 'SQL 查询执行' },
  PluginExecutor: { displayName: '插件执行' },
  FeedbackReExecute: { displayName: '纠错后重执行 SQL' },
  DimensionRecommendProcessor: { displayName: '推荐维度计算' },
  MetricRecommendProcessor: { displayName: '推荐指标计算' },
  MetricRatioCalcProcessor: { displayName: '同环比计算' },
};

const extractPromptAppKey = (
  node: TraceNodeType,
  runtimeChatApps?: ChatAppConfigMap
): string | undefined => {
  const candidates: string[] = [];
  if (typeof node.attrs?.promptMeta === 'string') {
    candidates.push(node.attrs.promptMeta);
  }
  node.artifacts?.forEach((art) => {
    const data = art?.data as { promptMeta?: unknown } | null | undefined;
    if (art?.type === 'llm_io' && typeof data?.promptMeta === 'string') {
      candidates.push(data.promptMeta);
    }
  });
  if (typeof node.summary === 'string' && node.summary.includes('id=')) {
    candidates.push(node.summary);
  }
  for (const text of candidates) {
    const match = text.match(/\bid=([A-Z0-9_]+)\b/);
    const hit = match?.[1];
    if (hit && isKnownChatAppKey(hit, runtimeChatApps)) {
      return hit;
    }
  }
  return undefined;
};

const resolveDynamicMapping = (node: TraceNodeType): StaticNodeMapping | undefined => {
  const name = node.name || '';
  let match = name.match(/^Text2SQLRound#(\d+)$/);
  if (match) {
    return { displayName: `语义SQL生成 第${match[1]}轮`, configAppKey: 'S2SQL_PARSER' };
  }
  match = name.match(/^Candidate#(\d+)$/);
  if (match) {
    return { displayName: `候选方案 #${match[1]}` };
  }
  match = name.match(/^FallbackCandidate#(\d+)$/);
  if (match) {
    return { displayName: `降级候选方案 #${match[1]}` };
  }
  match = name.match(/^QueryLatestDataTime#(\d+)$/);
  if (match) {
    return { displayName: `查询最新数据时间 #${match[1]}` };
  }
  match = name.match(/^SubQuestion#(\d+)$/);
  if (match) {
    return { displayName: `子问题 #${match[1]}` };
  }
  match = name.match(/^DependentSubQuestion#(\d+)$/);
  if (match) {
    return { displayName: `依赖子问题 #${match[1]}` };
  }
  if (node.kind === 'PHASE' && node.stage === 'DATA_INTERPRET') {
    return { displayName: name || '结果数据解读', configAppKey: 'DATA_INTERPRETER' };
  }
  return undefined;
};

export const resolveTraceNodeMeta = (
  node: TraceNodeType,
  runtimeChatApps?: ChatAppConfigMap
): ResolvedTraceNodeMeta => {
  const rawName = node.name || '';
  const staticHit = EXACT_NODE_META[rawName] || resolveDynamicMapping(node);
  const promptAppKey = extractPromptAppKey(node, runtimeChatApps);
  const appKey =
    staticHit?.configAppKey ||
    (!staticHit &&
      (promptAppKey || (isKnownChatAppKey(rawName, runtimeChatApps) ? rawName : undefined))) ||
    undefined;
  const config = appKey ? resolveChatAppConfigMeta(appKey, runtimeChatApps) : undefined;

  let displayName = staticHit?.displayName || rawName;
  if (config) {
    if (staticHit?.useSceneLabel) {
      displayName = node.kind === 'LLM' ? `${config.sceneLabel} LLM` : config.sceneLabel;
    } else if (staticHit?.useSceneLabelWithLlmSuffix) {
      displayName = `${config.sceneLabel} LLM`;
    } else if (!staticHit?.displayName && node.kind === 'LLM') {
      displayName = `${config.sceneLabel} LLM`;
    } else if (!staticHit?.displayName && rawName === appKey) {
      displayName = config.sceneLabel;
    }
  } else if (
    staticHit?.displayName &&
    node.kind === 'LLM' &&
    !staticHit.displayName.endsWith('LLM')
  ) {
    displayName = `${staticHit.displayName} LLM`;
  }

  const hasAlias = Boolean(rawName) && displayName !== rawName;

  if (!config) {
    return { displayName, rawName, hasAlias };
  }

  const optionHint = staticHit?.configOptionHint;
  const configTagText = optionHint
    ? `问答配置 · ${config.sceneLabel}(${optionHint})`
    : displayName === config.sceneLabel
      ? `问答配置 · ${config.stageTitle}`
      : `问答配置 · ${config.sceneLabel}`;

  const configPathText = optionHint
    ? `${config.stageTitle} → ${config.sceneLabel} (${config.appKey}) → ${optionHint}`
    : `${config.stageTitle} → ${config.sceneLabel} (${config.appKey})`;

  return { displayName, rawName, hasAlias, config, configTagText, configPathText };
};
