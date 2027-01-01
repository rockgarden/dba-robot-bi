// 助理基本信息纯逻辑(切片 p3-1):展示开关解析、基线对比、保存/新建 payload 组装。
// 全部为纯函数——不触 fetch/React,单测 basic-dirty.test.ts 锁行为(计划 §0.c 纯逻辑抽测)。
// 语义来源:后端 updateNonVersionedFields(null 字段跳过 patch,AgentServiceImpl.java:147-211)、
// 旧前端 AgentForm.tsx saveNonVersionedBasicFields / handleCreateNewAgent。
// promptProfile 为版本化字段(updateNonVersionedFields 不持久化),一律不进保存体——防假保存。
import type { Agent, ChatApp, ModelAppConfig } from './api';
import type { QaDraft } from './version-logic';
import { toolsToPayloads } from './tools-logic';
import type { ToolDraft } from './tools-logic';

/** 基本信息页签可编辑字段(全部非版本化;示例为行内编辑的字符串数组)。 */
export type BasicFields = {
  name: string;
  description: string;
  categoryLabel: string;
  enableSearch: boolean;
  enableFeedback: boolean;
  simpleMode: boolean;
  debugMode: boolean;
  examples: string[];
};

/** 展示开关联动:精简模式开启时调试信息强制关闭(旧版 resolvedDebugMode 语义)。 */
export function resolveDisplayFlags(
  simpleMode: boolean,
  debugMode: boolean,
): { simpleMode: boolean; debugMode: boolean } {
  return simpleMode ? { simpleMode: true, debugMode: false } : { simpleMode: false, debugMode };
}

/**
 * toolConfig JSON 解析(后端存 JSON 字符串)。display flags 缺省同旧版 jsonParse 链:
 * simpleMode=false、debugMode=true;tools 仅在新建合并时消费(本切片恒为 [])。
 */
export function parseToolConfig(toolConfig: string | null | undefined): {
  simpleMode: boolean;
  debugMode: boolean;
  tools: unknown[];
} {
  let parsed: Record<string, unknown> = {};
  if (toolConfig) {
    try {
      const raw: unknown = JSON.parse(toolConfig);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        parsed = raw as Record<string, unknown>;
      }
    } catch {
      // 非法 JSON 按空配置处理(旧版 jsonParse 行为)
    }
  }
  return {
    simpleMode: parsed.simpleMode === true,
    debugMode: parsed.debugMode !== false,
    tools: Array.isArray(parsed.tools) ? parsed.tools : [],
  };
}

/** 服务端 Agent → 基本信息表单基线(enableSearch 缺省启用,同旧版 `enableSearch !== 0`)。 */
export function toBasicFields(agent: Agent): BasicFields {
  const flags = parseToolConfig(agent.toolConfig);
  return {
    name: agent.name ?? '',
    description: agent.description ?? '',
    categoryLabel: agent.visualConfig?.categoryLabel ?? '',
    enableSearch: agent.enableSearch !== 0,
    enableFeedback: agent.enableFeedback === 1,
    simpleMode: agent.visualConfig?.enableSimpleMode ?? flags.simpleMode,
    debugMode: agent.visualConfig?.showDebugInfo ?? flags.debugMode,
    examples: agent.examples ?? [],
  };
}

export function isBasicDirty(baseline: BasicFields, current: BasicFields): boolean {
  return (
    baseline.name !== current.name ||
    baseline.description !== current.description ||
    baseline.categoryLabel !== current.categoryLabel ||
    baseline.enableSearch !== current.enableSearch ||
    baseline.enableFeedback !== current.enableFeedback ||
    baseline.simpleMode !== current.simpleMode ||
    baseline.debugMode !== current.debugMode ||
    JSON.stringify(baseline.examples) !== JSON.stringify(current.examples)
  );
}

/**
 * 保存体(编辑态):仅非版本化字段;visualConfig 只回传展示开关(后端逐字段合并,
 * 传入的 visualConfig.promptProfile 不会被持久化——显式不携带,对齐用例 4「不含 promptProfile」);
 * enableFeedback 与 categoryLabel 均为非版本化字段;admins/viewers 等 null 跳过由后端保持原值。
 */
export function buildNonVersionedPayload(
  id: number,
  agent: Agent,
  current: BasicFields,
): Record<string, unknown> {
  const flags = resolveDisplayFlags(current.simpleMode, current.debugMode);
  return {
    id,
    name: current.name,
    description: current.description,
    enableSearch: current.enableSearch ? 1 : 0,
    enableFeedback: current.enableFeedback ? 1 : 0,
    visualConfig: {
      enableSimpleMode: flags.simpleMode,
      showDebugInfo: flags.debugMode,
      categoryLabel: current.categoryLabel.trim(),
    },
    // p3-3:tools 原样保留(parseToolConfig 的 raw 数组透传,未知类型也不动)——本页签不编辑
    // 工具,防 P3-2 时代「重写 toolConfig 丢 tools」的静默数据丢失;白名单归整只发生在工具页签
    // 的版本管道(serializeTools)。
    toolConfig: JSON.stringify({
      tools: parseToolConfig(agent.toolConfig).tools,
      simpleMode: flags.simpleMode,
      debugMode: flags.debugMode,
    }),
    examples: current.examples.filter((question) => question.trim().length > 0),
  };
}

/**
 * 新建 body(签字点 4,P3-2 扩展):与旧 handleCreateNewAgent(AgentForm.tsx:707-745)等价——
 * getModelAppList 场景模板合并;prompt 一律置空(红线:模板 prompt 不自动采集,qa 页签
 * 用户显式编辑/载入才写入);qaDraft 提供时(P3-2 新建态 qa 页签可编辑)以草稿为准;
 * toolsDraft 提供时经 toolsToPayloads 白名单入体(p3-3 新建态工具页签可编辑),否则空 tools;
 * isOpen=0(默认私有,权限管理 P3-3 承载)。
 */
export function buildCreateAgentPayload(
  form: BasicFields,
  modelAppList: Record<string, ModelAppConfig>,
  qaDraft?: QaDraft,
  toolsDraft?: ToolDraft[],
): Agent {
  const flags = resolveDisplayFlags(form.simpleMode, form.debugMode);
  // 草稿字段含 null(继承语义),与 openapi ChatApp 可选字段不重合,经 unknown 断言;
  // 后端 Jackson 对 null 字段按空处理,与旧版整包提交语义一致
  const chatAppConfig: Record<string, ChatApp> = qaDraft
    ? (Object.fromEntries(
        Object.entries(qaDraft.chatAppConfig).map(([appKey, app]) => [
          appKey,
          {
            name: app.name,
            description: app.description,
            prompt: app.prompt ?? '',
            enable: Boolean(app.enable),
            chatModelId: app.chatModelId,
            intercept: app.intercept,
            resultCorrectionEnabled: app.resultCorrectionEnabled,
            temperature: app.temperature,
            selfConsistencyNumber: app.selfConsistencyNumber,
          },
        ]),
      ) as unknown as Record<string, ChatApp>)
    : Object.fromEntries(
        Object.entries(modelAppList).map(([appKey, template]) => [
          appKey,
          {
            name: template.name,
            description: template.description,
            prompt: '',
            enable: template.enable ?? true,
          },
        ]),
      );
  return {
    name: form.name.trim(),
    description: form.description,
    enableSearch: form.enableSearch ? 1 : 0,
    enableFeedback: form.enableFeedback ? 1 : 0,
    examples: form.examples.filter((question) => question.trim().length > 0),
    toolConfig: JSON.stringify({
      tools: toolsDraft ? toolsToPayloads(toolsDraft) : [],
      simpleMode: flags.simpleMode,
      debugMode: flags.debugMode,
    }),
    visualConfig: {
      enableSimpleMode: flags.simpleMode,
      showDebugInfo: flags.debugMode,
      promptProfile: qaDraft?.promptProfile ?? '',
      categoryLabel: form.categoryLabel.trim(),
    },
    chatAppConfig,
    isOpen: 0,
  };
}

/** 新建态空表单基线(离开拦截与 dirty 判定的对照)。 */
export function emptyBasicFields(): BasicFields {
  return {
    name: '',
    description: '',
    categoryLabel: '',
    enableSearch: true,
    enableFeedback: false,
    simpleMode: false,
    debugMode: true,
    examples: [],
  };
}
