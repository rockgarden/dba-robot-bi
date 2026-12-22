export const LLM_API_KEY_MASK = '******';

export const LLM_SUPPORTED_PROVIDERS = ['OPEN_AI', 'OLLAMA', 'DIFY'];

type ConfigFieldType = 'string' | 'number' | 'integer' | 'boolean';

/**
 * ChatModelConfig 的可编辑字段白名单。
 * 顺序同时也是 JSON 文本中的字段输出顺序，便于阅读和版本对比。
 */
const CONFIG_FIELDS: Record<string, ConfigFieldType> = {
  provider: 'string',
  baseUrl: 'string',
  apiKey: 'string',
  modelName: 'string',
  apiVersion: 'string',
  temperature: 'number',
  timeOut: 'integer',
  endpoint: 'string',
  secretKey: 'string',
  topP: 'number',
  maxRetries: 'integer',
  logRequests: 'boolean',
  logResponses: 'boolean',
  enableSearch: 'boolean',
  jsonFormat: 'boolean',
  jsonFormatType: 'string',
  enableThinking: 'boolean',
  reasoningEffort: 'string',
};

const CONNECTION_FIELDS = ['id', 'name', 'description', 'config'];
const FIELD_LABELS: Record<string, string> = {
  string: '字符串',
  number: '数字',
  integer: '整数',
  boolean: '布尔值',
};

export interface LlmJsonConnection {
  id?: number;
  name: string;
  description?: string;
  config: Record<string, any>;
}

export interface LlmJsonChanges {
  added: number;
  updated: number;
  unchanged: number;
  deleted: number;
  deleteIds: number[];
}

const isPlainObject = (value: unknown): value is Record<string, any> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * 将接口返回的连接数组转为 JSON 文本模式的数据结构。
 * 只保留可编辑字段；已有 API Key 统一转为掩码，避免在编辑器中回显真实密钥。
 */
export const buildLlmJsonConnections = (models: any[]): LlmJsonConnection[] => {
  if (!Array.isArray(models)) {
    return [];
  }
  return models.map((model) => {
    const connection: LlmJsonConnection = {
      name: typeof model?.name === 'string' ? model.name : '',
      config: {},
    };
    if (model?.id !== undefined && model?.id !== null) {
      connection.id = model.id;
    }
    if (model?.description !== undefined && model?.description !== null) {
      connection.description = model.description;
    }
    const sourceConfig = isPlainObject(model?.config) ? model.config : {};
    Object.keys(CONFIG_FIELDS).forEach((field) => {
      const value = sourceConfig[field];
      if (value === undefined || value === null) {
        return;
      }
      connection.config[field] =
        field === 'apiKey' && typeof value === 'string' && value.length > 0
          ? LLM_API_KEY_MASK
          : value;
    });
    return connection;
  });
};

export const stringifyLlmJsonConnections = (models: any[]): string =>
  JSON.stringify(buildLlmJsonConnections(models), null, 2);

const validateFieldValue = (
  prefix: string,
  path: string,
  field: string,
  value: unknown,
  type: ConfigFieldType,
) => {
  const fieldPath = `${prefix}config.${field}`;
  if (type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`${fieldPath} 必须是${FIELD_LABELS[type]}`);
    }
    return;
  }
  if (type === 'integer') {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new Error(`${fieldPath} 必须是${FIELD_LABELS[type]}`);
    }
    return;
  }
  if (typeof value !== type) {
    throw new Error(`${fieldPath} 必须是${FIELD_LABELS[type]}`);
  }
};

const normalizeConnection = (raw: unknown, index: number): LlmJsonConnection => {
  const prefix = `第 ${index + 1} 个连接：`;
  if (!isPlainObject(raw)) {
    throw new Error(`${prefix}每个数组元素都必须是 JSON 对象`);
  }
  Object.keys(raw).forEach((key) => {
    if (!CONNECTION_FIELDS.includes(key)) {
      throw new Error(
        `${prefix}包含不支持的字段 "${key}"。请使用 SuperSonic 连接结构：id（可选）、name、description、config`,
      );
    }
  });

  let id: number | undefined;
  if (raw.id !== undefined && raw.id !== null) {
    if (typeof raw.id !== 'number' || !Number.isInteger(raw.id) || raw.id <= 0) {
      throw new Error(`${prefix}id 必须是正整数；新增连接请省略 id`);
    }
    id = raw.id;
  }
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
    throw new Error(`${prefix}name 必须是非空字符串`);
  }
  const name = raw.name.trim();
  if (name.length > 100) {
    throw new Error(`${prefix}name 长度不能超过 100 个字符`);
  }
  let description: string | undefined;
  if (raw.description !== undefined && raw.description !== null) {
    if (typeof raw.description !== 'string') {
      throw new Error(`${prefix}description 必须是字符串`);
    }
    if (raw.description.length > 500) {
      throw new Error(`${prefix}description 长度不能超过 500 个字符`);
    }
    description = raw.description;
  }
  if (!isPlainObject(raw.config)) {
    throw new Error(`${prefix}config 必须是 JSON 对象`);
  }
  Object.keys(raw.config).forEach((key) => {
    if (!Object.prototype.hasOwnProperty.call(CONFIG_FIELDS, key)) {
      throw new Error(`${prefix}config 包含不支持的字段 "${key}"`);
    }
    validateFieldValue(prefix, 'config.', key, raw.config[key], CONFIG_FIELDS[key]);
  });

  const config: Record<string, any> = { ...raw.config };
  if (typeof config.provider !== 'string' || config.provider.trim().length === 0) {
    throw new Error(`${prefix}config.provider 不能为空`);
  }
  if (!LLM_SUPPORTED_PROVIDERS.includes(config.provider.trim())) {
    throw new Error(
      `${prefix}config.provider 不受支持，可选值：${LLM_SUPPORTED_PROVIDERS.join('、')}`,
    );
  }
  config.provider = config.provider.trim();
  if (typeof config.baseUrl !== 'string' || config.baseUrl.trim().length === 0) {
    throw new Error(`${prefix}config.baseUrl 不能为空`);
  }
  config.baseUrl = config.baseUrl.trim();
  if (typeof config.modelName !== 'string' || config.modelName.trim().length === 0) {
    throw new Error(`${prefix}config.modelName 不能为空`);
  }
  config.modelName = config.modelName.trim();
  if (config.temperature !== undefined && (config.temperature < 0 || config.temperature > 2)) {
    throw new Error(`${prefix}config.temperature 必须在 0 到 2 之间`);
  }
  if (config.topP !== undefined && (config.topP < 0 || config.topP > 1)) {
    throw new Error(`${prefix}config.topP 必须在 0 到 1 之间`);
  }
  if (config.timeOut !== undefined && config.timeOut <= 0) {
    throw new Error(`${prefix}config.timeOut 必须是正整数`);
  }
  if (config.maxRetries !== undefined && config.maxRetries < 0) {
    throw new Error(`${prefix}config.maxRetries 不能为负数`);
  }
  if (id === undefined && config.apiKey === LLM_API_KEY_MASK) {
    throw new Error(
      `${prefix}新增连接不能使用 API Key 占位符 ${LLM_API_KEY_MASK}，请填写真实 API Key 或留空`,
    );
  }

  const connection: Partial<LlmJsonConnection> = {};
  if (id !== undefined) {
    connection.id = id;
  }
  connection.name = name;
  if (description !== undefined) {
    connection.description = description;
  }
  connection.config = config;
  return connection as LlmJsonConnection;
};

/**
 * 解析并校验 JSON 文本，返回只包含连接可编辑字段的规范化数组。
 * 任一项不合法都会抛出带位置信息的错误，调用方据此直接展示。
 */
export const parseLlmJsonConnections = (text: string): LlmJsonConnection[] => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`JSON 语法错误：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error('JSON 最外层必须是连接数组（以 [ 开头、以 ] 结尾）');
  }
  const seenIds = new Set<number>();
  return parsed.map((item, index) => {
    const connection = normalizeConnection(item, index);
    if (connection.id !== undefined) {
      if (seenIds.has(connection.id)) {
        throw new Error(`第 ${index + 1} 个连接：id=${connection.id} 在配置中重复出现`);
      }
      seenIds.add(connection.id);
    }
    return connection;
  });
};

const sortedValue = (value: any): any => {
  if (Array.isArray(value)) {
    return value.map(sortedValue);
  }
  if (isPlainObject(value)) {
    return Object.keys(value)
      .sort()
      .reduce((result: Record<string, any>, key) => {
        result[key] = sortedValue(value[key]);
        return result;
      }, {});
  }
  return value;
};

const stableStringify = (value: any) => JSON.stringify(sortedValue(value));

/**
 * 对比加载时的基线与编辑后的连接，生成预览和需要删除的 ID。
 * 删除 ID 仅从加载时的基线中产生，避免误删编辑期间其他会话新增的连接。
 */
export const buildLlmJsonChanges = (baseline: any[], next: LlmJsonConnection[]): LlmJsonChanges => {
  const baselineConnections = buildLlmJsonConnections(baseline);
  const baselineById = new Map<number, LlmJsonConnection>();
  baselineConnections.forEach((item) => {
    if (item.id !== undefined) {
      baselineById.set(item.id, item);
    }
  });
  const nextIds = new Set<number>();
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  next.forEach((item) => {
    if (item.id === undefined) {
      added += 1;
      return;
    }
    nextIds.add(item.id);
    const before = baselineById.get(item.id);
    if (before && stableStringify(before) === stableStringify(item)) {
      unchanged += 1;
    } else {
      updated += 1;
    }
  });
  const deleteIds = Array.from(baselineById.keys()).filter((id) => !nextIds.has(id));
  return {
    added,
    updated,
    unchanged,
    deleted: deleteIds.length,
    deleteIds: deleteIds.sort((a, b) => a - b),
  };
};
