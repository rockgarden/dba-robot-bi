// 工具配置版本化纯逻辑(切片 p3-3,纯逻辑第二批)。
// wire 格式定案(chat/server/agent/AgentTool.java|DatasetTool.java|PluginTool.java|ToolConfig.java):
// toolConfig JSON 串 = {tools:[AgentTool]};AgentTool={id,name,type};
// DatasetTool 扩展 dataSetIds:number[]+exampleQuestions:string[],PluginTool 扩展 plugins:number[]。
// 后端 AgentToolType 枚举仅 DATASET("Text2SQL数据集")/PLUGIN("第三方插件")(getToolTypes 两键);
// 旧前端 type.ts 的 NL2SQL_RULE/NL2SQL_LLM 与 queryTypes 分支是死载体(后端类无 queryModes 字段)——
// 序列化按白名单剥离未知类型与多余键(签字点 2:防历史脏数据泄入);展示侧未知类型只读透传原 type。
export type KnownToolType = 'DATASET' | 'PLUGIN';

export type DatasetToolDraft = {
  id: string;
  name: string;
  type: 'DATASET';
  dataSetIds: number[];
  exampleQuestions: string[];
};

export type PluginToolDraft = {
  id: string;
  name: string;
  type: 'PLUGIN';
  plugins: number[];
};

export type AgentToolDraft = DatasetToolDraft | PluginToolDraft;

/** 未知类型工具(历史脏数据):只读透传展示,序列化时剥离。 */
export type UnknownToolDraft = {
  id: string;
  name: string;
  type: string;
  unknown: true;
};

export type ToolDraft = AgentToolDraft | UnknownToolDraft;

/** 新工具 id(旧版 uuid() 等价;crypto 不可用时退回随机串)。 */
export function newToolId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tool-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function toIdArray(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: number[] = [];
  for (const item of value) {
    const num = Number(item);
    if (Number.isFinite(num) && !out.includes(num)) {
      out.push(num);
    }
  }
  return out;
}

function toStrArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

/**
 * toolConfig JSON 串 → 草稿数组(容错:非法 JSON/非对象/tools 非数组 → 空数组)。
 * 已知类型逐字段归一(字符串数字 id 收敛为 number,去重);未知类型保留 id/name/type 只读透传。
 */
export function parseTools(toolConfig: string | null | undefined): ToolDraft[] {
  if (!toolConfig) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(toolConfig);
  } catch {
    return [];
  }
  const tools = (parsed as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools)) {
    return [];
  }
  const drafts: ToolDraft[] = [];
  for (const item of tools) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    const id = strOrNull(raw.id) ?? newToolId();
    const name = strOrNull(raw.name) ?? '';
    if (raw.type === 'DATASET') {
      drafts.push({
        id,
        name,
        type: 'DATASET',
        dataSetIds: toIdArray(raw.dataSetIds),
        exampleQuestions: toStrArray(raw.exampleQuestions),
      });
    } else if (raw.type === 'PLUGIN') {
      drafts.push({ id, name, type: 'PLUGIN', plugins: toIdArray(raw.plugins) });
    } else if (typeof raw.type === 'string') {
      drafts.push({ id, name, type: raw.type, unknown: true });
    }
  }
  return drafts;
}

/** 已知类型工具 → 保存体(键集白名单;多余键/未知类型剥离)。 */
function toPayload(tool: AgentToolDraft): Record<string, unknown> {
  const name = tool.name.trim();
  if (tool.type === 'DATASET') {
    return {
      id: tool.id,
      name,
      type: 'DATASET',
      dataSetIds: toIdArray(tool.dataSetIds),
      exampleQuestions: toStrArray(tool.exampleQuestions)
        .map((q) => q.trim())
        .filter((q) => q !== ''),
    };
  }
  return { id: tool.id, name, type: 'PLUGIN', plugins: toIdArray(tool.plugins) };
}

/**
 * 草稿数组 → 工具体数组(仅已知类型)。基本信息保存原样保留 tools(raw 透传)不经过此函数;
 * 只有工具页签编辑并入的版本管道/新建体施加白名单(签字点 2)。
 */
export function toolsToPayloads(tools: ToolDraft[]): Record<string, unknown>[] {
  const known = tools.filter((tool): tool is AgentToolDraft => !('unknown' in tool));
  return known.map(toPayload);
}

/** 草稿数组 → toolConfig JSON 串(根恰 {tools};仅已知类型入体)。 */
export function serializeTools(tools: ToolDraft[]): string {
  return JSON.stringify({ tools: toolsToPayloads(tools) });
}

/** 对比归一(单工具):dataSetIds/plugins 集合语义(排序去重),exampleQuestions 保序(展示顺序有意义)。 */
function normalizeToolForCompare(tool: ToolDraft): Record<string, unknown> {
  const base = { id: tool.id, name: tool.name.trim(), type: tool.type };
  if ('unknown' in tool) {
    return base;
  }
  if (tool.type === 'DATASET') {
    return { ...base, dataSetIds: [...tool.dataSetIds].sort((a, b) => a - b), exampleQuestions: tool.exampleQuestions };
  }
  return { ...base, plugins: [...tool.plugins].sort((a, b) => a - b) };
}

/** 对比归一(数组):工具数组重排不误报(按 type+id 稳定排序)。 */
export function normalizeToolsForCompare(tools: ToolDraft[]): Record<string, unknown>[] {
  return [...tools]
    .sort((a, b) => `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`))
    .map(normalizeToolForCompare);
}

/** 工具 dirty(数组对数组;详情页持有已解析基线,避免基线侧白名单剥离未知类型造成假 dirty)。 */
export function toolsEqual(a: ToolDraft[], b: ToolDraft[]): boolean {
  return JSON.stringify(normalizeToolsForCompare(a)) === JSON.stringify(normalizeToolsForCompare(b));
}

/** 工具 dirty:基线 toolConfig JSON vs 当前草稿(解析失败的基线视作空)。 */
export function buildToolsDirty(baselineToolConfig: string | null | undefined, draft: ToolDraft[]): boolean {
  return !toolsEqual(parseTools(baselineToolConfig), draft);
}
