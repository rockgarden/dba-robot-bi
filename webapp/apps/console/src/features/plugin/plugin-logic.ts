// 插件管理纯逻辑(切片 p3-4,任务包 §1 签字点 3 保存体白名单)。
// 契约证据:chat/server/plugin/ChatPlugin.java(字段与 dataSetList↔dataSet 逗号串)、
// chat/server/plugin/build/ParamOption.java(config.paramOptions 消费端:SEMANTIC 的
// dataSetId/elementId 参与问答 schema 匹配)、build/PluginParseConfig.java(parseModeConfig
// 恰 name/description/examples 三键,后端类无 parameters——旧版死数据不再写)。
import type { DataSetTreeNode, PluginRow } from './api';

export const PLUGIN_TYPE_WEB_PAGE = 'WEB_PAGE';
export const PLUGIN_TYPE_WEB_SERVICE = 'WEB_SERVICE';
/** 历史死类型:只读透传不提供编辑(旧版 PLUGIN_TYPE_MAP 无其显示名)。 */
export const PLUGIN_TYPE_LEGACY = 'NL2SQL_LLM';

export const PARSE_MODE_EMBEDDING = 'EMBEDDING_RECALL';
export const PARSE_MODE_FUNCTION_CALL = 'FUNCTION_CALL';

/** 可选插件类型(新建/编辑;历史类型不在列)。 */
export const EDITABLE_PLUGIN_TYPES = [PLUGIN_TYPE_WEB_PAGE, PLUGIN_TYPE_WEB_SERVICE] as const;

/** 编辑台参数行(paramType 仅后端真实消费的 CUSTOM/SEMANTIC;FORWARD 由 height 字段承载)。 */
export type ParamRowDraft = {
  key: string;
  paramType: 'CUSTOM' | 'SEMANTIC';
  value: string;
  dataSetId: number | null;
  elementId: string;
};

/** 编辑台草稿(动态行渲染用行内索引即可,无需独立 key;保存时空行过滤)。 */
export type PluginDraft = {
  id: number | null;
  name: string;
  type: string;
  parseMode: string;
  pattern: string;
  functionName: string;
  examples: string[];
  dataSetList: number[];
  url: string;
  params: ParamRowDraft[];
  height: string;
};

/** 编辑台类型态:新建/编辑/历史只读。 */
export type PluginEditorMode = 'create' | 'edit' | 'legacy';

/** config 容错解析(坏串回空,不抛);返回 url/参数行/FORWARD 高度。 */
export function parsePluginConfig(config: string | undefined): {
  url: string;
  params: ParamRowDraft[];
  height: string;
} {
  let parsed: unknown;
  try {
    parsed = config ? JSON.parse(config) : undefined;
  } catch {
    parsed = undefined;
  }
  const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
  const url = typeof obj.url === 'string' ? obj.url : '';
  const rawOptions = Array.isArray(obj.paramOptions) ? obj.paramOptions : [];
  const params: ParamRowDraft[] = [];
  let height = '';
  for (const raw of rawOptions) {
    const option = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    if (option.paramType === 'FORWARD') {
      // FORWARD 仅承载高度(旧版 onOk 恰此一键)
      if (option.key === 'height' && option.value != null) {
        height = String(option.value);
      }
      continue;
    }
    const isSemantic = option.paramType === 'SEMANTIC';
    params.push({
      key: typeof option.key === 'string' ? option.key : '',
      paramType: isSemantic ? 'SEMANTIC' : 'CUSTOM',
      value: typeof option.value === 'string' ? option.value : '',
      dataSetId: typeof option.dataSetId === 'number' ? option.dataSetId : null,
      elementId:
        option.elementId === undefined || option.elementId === null ? '' : String(option.elementId),
    });
  }
  return { url, params, height };
}

/** parseModeConfig 容错解析(恰 PluginParseConfig 三键;examples 过滤非串与空行)。 */
export function parseParseModeConfig(raw: string | undefined): {
  name: string;
  description: string;
  examples: string[];
} {
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : undefined;
  } catch {
    parsed = undefined;
  }
  const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
  const examples = Array.isArray(obj.examples)
    ? obj.examples.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
  return {
    name: typeof obj.name === 'string' ? obj.name : '',
    description: typeof obj.description === 'string' ? obj.description : '',
    examples,
  };
}

/** 参数行 → 后端 ParamOption(恰键白名单;空 key 行与缺 dataSetId 的 SEMANTIC 行丢弃)。 */
export function serializeParamRow(row: ParamRowDraft): Record<string, unknown> | null {
  const key = row.key.trim();
  if (!key) {
    return null;
  }
  if (row.paramType === 'SEMANTIC') {
    if (row.dataSetId == null) {
      return null;
    }
    return {
      paramType: 'SEMANTIC',
      key,
      dataSetId: row.dataSetId,
      ...(row.elementId !== '' ? { elementId: Number(row.elementId) } : {}),
    };
  }
  return { paramType: 'CUSTOM', key, ...(row.value !== '' ? { value: row.value } : {}) };
}

/** 保存体白名单(POST/PUT /api/chat/plugin 恰八键;FORWARD height 恒追加,与旧版 onOk 同构)。 */
export function serializePluginBody(draft: PluginDraft): {
  id?: number;
  name: string;
  type: string;
  parseMode: string;
  pattern: string;
  dataSetList: number[];
  config: string;
  parseModeConfig: string;
} {
  const paramOptions: Record<string, unknown>[] = [];
  for (const row of draft.params) {
    const option = serializeParamRow(row);
    if (option) {
      paramOptions.push(option);
    }
  }
  paramOptions.push({
    paramType: 'FORWARD',
    key: 'height',
    ...(draft.height !== '' ? { value: Number(draft.height) } : {}),
  });
  const body = {
    name: draft.name.trim(),
    type: draft.type,
    parseMode: draft.parseMode,
    pattern: draft.pattern,
    dataSetList: draft.dataSetList,
    config: JSON.stringify({ url: draft.url.trim(), paramOptions }),
    parseModeConfig: JSON.stringify({
      name: draft.functionName.trim(),
      description: draft.pattern,
      examples: draft.examples.map((item) => item.trim()).filter((item) => item !== ''),
    }),
  };
  return draft.id != null ? { id: draft.id, ...body } : body;
}

/** 行 → 编辑台草稿(pattern 取顶层字段;parseModeConfig.description 与顶层双写,顶层为准)。 */
export function rowToDraft(row: PluginRow): PluginDraft {
  const { url, params, height } = parsePluginConfig(row.config);
  const parseModeConfig = parseParseModeConfig(row.parseModeConfig);
  return {
    id: row.id ?? null,
    name: row.name ?? '',
    type: row.type ?? PLUGIN_TYPE_WEB_SERVICE,
    parseMode: row.parseMode ?? PARSE_MODE_FUNCTION_CALL,
    pattern: row.pattern ?? '',
    functionName: parseModeConfig.name,
    examples: parseModeConfig.examples,
    dataSetList: Array.isArray(row.dataSetList) ? row.dataSetList : [],
    url,
    params,
    height,
  };
}

/** 新建空草稿(类型/解析模式默认值与 mockup 编辑台一致)。 */
export function emptyDraft(): PluginDraft {
  return {
    id: null,
    name: '',
    type: PLUGIN_TYPE_WEB_SERVICE,
    parseMode: PARSE_MODE_FUNCTION_CALL,
    pattern: '',
    functionName: '',
    examples: [],
    dataSetList: [],
    url: '',
    params: [],
    height: '',
  };
}

/** 草稿是否可保存(名称与 url 必填;历史只读态由调用方以 mode 控制)。 */
export function validateDraft(draft: PluginDraft): { name?: string; url?: string } {
  const errors: { name?: string; url?: string } = {};
  if (!draft.name.trim()) {
    errors.name = 'required';
  }
  if (!draft.url.trim()) {
    errors.url = 'required';
  }
  return errors;
}

/** 数据集树平铺(DOMAIN 分组头+DATASET 选项;与 agent tools 同语义,feature 内自治不跨引)。 */
export type FlatDataSetNode = { type: 'DOMAIN' | 'DATASET'; id: number; name: string };

export function flattenDataSetTree(nodes: DataSetTreeNode[]): FlatDataSetNode[] {
  const out: FlatDataSetNode[] = [];
  const walk = (list: DataSetTreeNode[]) => {
    for (const node of list) {
      const type = node.type === 'DATASET' ? 'DATASET' : 'DOMAIN';
      out.push({ type, id: node.id, name: node.name });
      if (node.children && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return out;
}

/** 绑定标签(-1=默认,文案由组件传 t() 值;未知 id #id 透出,防绑定悬空不可见)。 */
export function dataSetListLabels(
  ids: number[],
  namesById: Map<number, string>,
  defaultLabel: string,
): string[] {
  return ids.map((id) => (id === -1 ? defaultLabel : (namesById.get(id) ?? `#${id}`)));
}
