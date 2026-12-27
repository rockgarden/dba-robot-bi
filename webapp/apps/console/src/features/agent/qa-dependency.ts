// 问答配置依赖就绪检查纯逻辑(切片 p3-2,任务包 §0.b-4):
// SMALL_TALK 三查(缺模型/缺规划器/缺拦截)+ 修正场景与记忆评估缺模型警告。
// 语义来源:旧 AgentForm.tsx getSmallTalkDependencyStatus(:110-153)/
// isCorrectorMissingModel(:1106-1109)/isMemoryReviewMissingModel(:1111-1114)。
import type { ChatAppDraft } from './version-logic';

export type SmallTalkDependencyStatus = {
  smallTalkEnabled: boolean;
  missingModel: boolean;
  missingPlanner: boolean;
  missingIntercept: boolean;
  hasDependencyIssue: boolean;
  warningText: string;
};

/**
 * SMALL_TALK 依赖三查:闲聊开启时要求应用模型 +「意图与问题规划」(或旧意图场景)开启
 * 且拦截开关开启;requiresPlanner=false 用于未绑定数据集工具的助理(对话直接进闲聊分支)。
 * 规划器主开关关闭时按旧场景配置回退(QUERY_PLANNER.intercept ?? INTENT_ANALYSIS.intercept)。
 */
export function getSmallTalkDependencyStatus(
  chatAppConfig: Record<string, ChatAppDraft> | undefined,
  requiresPlanner = true,
): SmallTalkDependencyStatus {
  const smallTalkEnabled = Boolean(chatAppConfig?.SMALL_TALK?.enable);
  const plannerEnabled = Boolean(chatAppConfig?.QUERY_PLANNER?.enable);
  const legacyIntentEnabled = Boolean(chatAppConfig?.INTENT_ANALYSIS?.enable);
  const intentEnabled = plannerEnabled || legacyIntentEnabled;
  const plannerIntercept = chatAppConfig?.QUERY_PLANNER?.intercept;
  const legacyIntercept = chatAppConfig?.INTENT_ANALYSIS?.intercept;
  const interceptEnabled = plannerEnabled
    ? Boolean(plannerIntercept ?? legacyIntercept)
    : Boolean(legacyIntercept);
  const missingModel = smallTalkEnabled && !chatAppConfig?.SMALL_TALK?.chatModelId;
  const missingPlanner = requiresPlanner && smallTalkEnabled && !intentEnabled;
  const missingIntercept =
    requiresPlanner && smallTalkEnabled && intentEnabled && !interceptEnabled;
  const reasons: string[] = [];
  if (missingModel) {
    reasons.push('尚未为「闲聊与能力引导」选择应用模型');
  }
  if (missingPlanner) {
    reasons.push('未启用「意图与问题规划」(或「意图与需求分析」)');
  } else if (missingIntercept) {
    reasons.push('未开启「拦截非数据查询与超范围问题」');
  }
  const hasDependencyIssue = Boolean(missingModel || missingPlanner || missingIntercept);
  return {
    smallTalkEnabled,
    missingModel,
    missingPlanner,
    missingIntercept,
    hasDependencyIssue,
    warningText: hasDependencyIssue
      ? `当前配置尚未就绪:${reasons.join('；')}。请补齐后再保存以使「闲聊与能力引导」生效。`
      : '',
  };
}

/** 修正场景(S2SQL/物理 SQL)开启但未绑定模型→运行时自动安全跳过警告。 */
export function isCorrectorMissingModel(
  appKey: string,
  chatAppConfig: Record<string, ChatAppDraft> | undefined,
): boolean {
  return (
    (appKey === 'S2SQL_CORRECTOR' || appKey === 'PHYSICAL_SQL_CORRECTOR') &&
    Boolean(chatAppConfig?.[appKey]?.enable) &&
    !chatAppConfig?.[appKey]?.chatModelId
  );
}

/** 记忆启用评估开启但未绑定模型→后台定时评估自动安全跳过警告。 */
export function isMemoryReviewMissingModel(
  appKey: string,
  chatAppConfig: Record<string, ChatAppDraft> | undefined,
): boolean {
  return (
    appKey === 'MEMORY_REVIEW' &&
    Boolean(chatAppConfig?.MEMORY_REVIEW?.enable) &&
    !chatAppConfig?.MEMORY_REVIEW?.chatModelId
  );
}

/**
 * SMALL_TALK 一键开启输出(旧 enablePlannerAndIntercept 等价):开启规划器主场景+拦截开关,
 * 并为缺模型的闲聊补默认模型(fallbackModelId=LLM 选项第一个)。
 */
export function buildPlannerPreset(
  chatAppConfig: Record<string, ChatAppDraft>,
  fallbackModelId: number | null,
): Record<string, ChatAppDraft> {
  const next: Record<string, ChatAppDraft> = { ...chatAppConfig };
  const planner = next.QUERY_PLANNER ?? { prompt: '', enable: false, chatModelId: null, intercept: null, resultCorrectionEnabled: null, temperature: null, selfConsistencyNumber: null };
  next.QUERY_PLANNER = { ...planner, enable: true, intercept: true };
  const smallTalk = next.SMALL_TALK ?? { prompt: '', enable: false, chatModelId: null, intercept: null, resultCorrectionEnabled: null, temperature: null, selfConsistencyNumber: null };
  if (!smallTalk.chatModelId && fallbackModelId !== null) {
    next.SMALL_TALK = { ...smallTalk, chatModelId: fallbackModelId };
  }
  return next;
}
