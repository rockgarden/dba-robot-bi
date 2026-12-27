// 问答配置版本化纯逻辑(切片 p3-2):草稿归一、场景级 dirty、整包保存体、diff 格式化。
// 全部纯函数——单测 version-logic.test.ts 锁行为(计划 §0.c 纯逻辑抽测第一批)。
// 语义来源:旧 AgentForm.tsx normalizeChatAppForCompare(:155-172)/sanitizeChatAppPayload(:174-208)/
// 版本化 dirty 三路(:302-330)/formatDiffValue(:1035-1061)/handleSave 创建版本体(:855-861)。
// toolConfig 为版本化整包成员;p3-3 起工具页签转正——options.toolsDraft 提供时以
// serializeTools 白名单序列化(根恰 {tools};未知类型/多余键剥离,签字点 2),未提供时
// 只读透传 agent.toolConfig(基本信息等页签保存不携带工具草稿,同 qa 草稿不随 basic 走)。
import type { Agent, AgentVersionCreateBody, ModelAppConfig } from './api';
import { serializeTools } from './tools-logic';
import type { ToolDraft } from './tools-logic';

/** 场景草稿(保存体 9 键白名单,sanitizeChatAppPayload 同构)。 */
export type ChatAppDraft = {
  name?: string;
  description?: string;
  prompt: string;
  enable: boolean;
  chatModelId: number | null;
  intercept: boolean | null;
  resultCorrectionEnabled: boolean | null;
  temperature: number | null;
  selfConsistencyNumber: number | null;
};

/** 版本化草稿(promptProfile + 场景 map)。 */
export type QaDraft = {
  promptProfile: string;
  chatAppConfig: Record<string, ChatAppDraft>;
};

/** 版本化基线(对比用)。 */
export type QaBaseline = QaDraft;

/** diff 渲染输入(契约 AgentVersionDiffResp 的 FieldDiff;before/after 为任意 JSON)。 */
export type FieldDiff = { before?: unknown; after?: unknown };

export type AgentVersionDiffLike = {
  baseVersion?: number;
  targetVersion?: number;
  hasChanges?: boolean;
  promptProfileDiff?: FieldDiff;
  toolConfigDiff?: FieldDiff;
  chatAppDiffs?: Record<string, Record<string, FieldDiff>>;
};

function toNumberOrNull(value: unknown): number | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * 场景级对比归一(七字段):布尔/null/字符串数字统一形态,避免「'' vs null」假 dirty。
 * 与旧 normalizeChatAppForCompare 逐字段等价。
 */
export function normalizeChatAppForCompare(app?: Partial<ChatAppDraft> | null) {
  const sc = toNumberOrNull(app?.selfConsistencyNumber);
  return {
    enable: Boolean(app?.enable),
    chatModelId: app?.chatModelId ?? null,
    prompt: app?.prompt ?? '',
    intercept: app?.intercept ?? null,
    resultCorrectionEnabled:
      app?.resultCorrectionEnabled === undefined ? null : app.resultCorrectionEnabled,
    temperature: toNumberOrNull(app?.temperature),
    selfConsistencyNumber: sc === null ? null : Math.trunc(sc),
  };
}

function normalizeApp(app: unknown): ChatAppDraft {
  const raw = (app && typeof app === 'object' ? app : {}) as Record<string, unknown>;
  return {
    name: typeof raw.name === 'string' ? raw.name : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
    enable: raw.enable === true,
    chatModelId: toNumberOrNull(raw.chatModelId),
    intercept: typeof raw.intercept === 'boolean' ? raw.intercept : null,
    resultCorrectionEnabled:
      typeof raw.resultCorrectionEnabled === 'boolean' ? raw.resultCorrectionEnabled : null,
    temperature: toNumberOrNull(raw.temperature),
    selfConsistencyNumber: toNumberOrNull(raw.selfConsistencyNumber),
  };
}

/**
 * 模板 ∪ 当前配置合并为草稿(旧 buildChatAppMapFromTemplates + sanitize 等价):
 * 键集=模板键 ∪ 现配置键(未分组键不丢);模板字段做底、当前值覆盖;新建态模板 prompt 置空
 * 由调用方传 emptyPrompt 控制(P3-1 红线:模板 prompt 不自动采集,用户显式编辑/载入才写入)。
 */
export function buildQaDraft(
  agent: Agent | undefined,
  modelAppList: Record<string, ModelAppConfig>,
  options?: { emptyPrompt?: boolean },
): QaDraft {
  const current = (agent?.chatAppConfig ?? {}) as Record<string, unknown>;
  const keys = Array.from(new Set([...Object.keys(modelAppList), ...Object.keys(current)]));
  const chatAppConfig: Record<string, ChatAppDraft> = {};
  for (const key of keys) {
    const template = modelAppList[key] ?? {};
    const merged = normalizeApp({ ...template, ...(current[key] as object | undefined) });
    if (options?.emptyPrompt && !(key in current)) {
      merged.prompt = '';
    }
    chatAppConfig[key] = merged;
  }
  const promptProfile =
    agent?.visualConfig?.promptProfile ?? (agent as { promptProfile?: string } | undefined)?.promptProfile ?? '';
  return { promptProfile, chatAppConfig };
}

/** 新建态空草稿(模板键集 + prompt 全空串,红线)。 */
export function emptyQaDraft(modelAppList: Record<string, ModelAppConfig>): QaDraft {
  return buildQaDraft(undefined, modelAppList, { emptyPrompt: true });
}

/**
 * 版本快照 → 草稿(载入编辑/激活后回填;旧 handleLoadVersionIntoEditor 的
 * sanitizeChatAppPayload(defaultChatAppConfig, snapshot.chatAppConfig) 等价):
 * 键集=模板 ∪ 快照键,promptProfile 取快照值。
 */
export function snapshotToQaDraft(
  snapshot: { promptProfile?: string; chatAppConfig?: Record<string, unknown> },
  modelAppList: Record<string, ModelAppConfig>,
): QaDraft {
  const current = snapshot.chatAppConfig ?? {};
  const keys = Array.from(new Set([...Object.keys(modelAppList), ...Object.keys(current)]));
  const chatAppConfig: Record<string, ChatAppDraft> = {};
  for (const key of keys) {
    chatAppConfig[key] = normalizeApp({
      ...(modelAppList[key] ?? {}),
      ...(current[key] as object | undefined),
    });
  }
  return { promptProfile: snapshot.promptProfile ?? '', chatAppConfig };
}

/** 场景级 dirty 键集 + promptProfile dirty + 未保存计数(tools dirty 由 buildToolsDirty 单独算,详情页合并)。 */
export function computeQaDirty(
  baseline: QaBaseline,
  current: QaDraft,
): { dirtyKeys: string[]; promptProfileDirty: boolean; count: number } {
  const dirtyKeys = Object.keys(current.chatAppConfig).filter((key) => {
    const base = baseline.chatAppConfig[key];
    if (!base) {
      return true;
    }
    return (
      JSON.stringify(normalizeChatAppForCompare(base)) !==
      JSON.stringify(normalizeChatAppForCompare(current.chatAppConfig[key]))
    );
  });
  const promptProfileDirty = (baseline.promptProfile || '') !== (current.promptProfile || '');
  return { dirtyKeys, promptProfileDirty, count: dirtyKeys.length + (promptProfileDirty ? 1 : 0) };
}

/**
 * 整包版本保存体(POST /api/chat/agent/versions;契约 AgentVersionCreateReq):
 * chatAppConfig 场景对象按 9 键白名单输出;toolsDraft 提供时 toolConfig=serializeTools 白名单
 * 串(根恰 {tools};simpleMode/debugMode 展示旗标由 visualConfig 承载,后端 Agent.java 优先读
 * visualConfig,legacy toolConfig.debugMode 仅 fallback,可安全剥离),否则只读透传当前值;
 * remark undefined 时不带键(后端 ≤500 字,前端输入限 200)。
 */
export function buildCreateVersionPayload(
  agentId: number,
  agent: Agent,
  draft: QaDraft,
  options: { remark?: string; activate: boolean; toolsDraft?: ToolDraft[] },
): AgentVersionCreateBody {
  const chatAppConfig = Object.fromEntries(
    Object.entries(draft.chatAppConfig).map(([key, app]) => {
      const normalized = normalizeApp(app);
      return [
        key,
        {
          name: normalized.name,
          description: normalized.description,
          prompt: normalized.prompt,
          enable: normalized.enable,
          chatModelId: normalized.chatModelId,
          intercept: normalized.intercept,
          resultCorrectionEnabled: normalized.resultCorrectionEnabled,
          temperature: normalized.temperature,
          selfConsistencyNumber: normalized.selfConsistencyNumber,
        },
      ];
    }),
  );
  const payload: AgentVersionCreateBody = {
    agentId,
    promptProfile: draft.promptProfile,
    toolConfig: options.toolsDraft ? serializeTools(options.toolsDraft) : (agent.toolConfig ?? undefined),
    chatAppConfig,
    activate: options.activate,
  };
  const remark = options.remark?.trim();
  if (remark) {
    payload.remark = remark;
  }
  return payload;
}

/**
 * createVersion 结果分支(旧 handleSave 四种提示归一,created=contentHash 去重命中):
 * saved-activated 已保存并生效 / same-as-current 与当前生效一致未生成 / reuse-historical
 * 与历史版本一致直接设为生效 / saved-candidate 已存候选(线上仍为 prevActive) /
 * reuse-candidate 与已有候选一致可复用。i18n key 映射在组件层。
 */
export type CreateVersionOutcome =
  | 'saved-activated'
  | 'same-as-current'
  | 'reuse-historical'
  | 'saved-candidate'
  | 'reuse-candidate';

export function resolveCreateVersionOutcome(
  created: boolean | undefined,
  activate: boolean,
  version: number,
  prevActive: number | undefined,
): CreateVersionOutcome {
  if (activate) {
    if (!created) {
      return 'saved-activated';
    }
    return prevActive === version ? 'same-as-current' : 'reuse-historical';
  }
  return created ? 'reuse-candidate' : 'saved-candidate';
}

/** diff 字段中文标签条目表(旧 FIELD_LABELS;消除映射字面量散落)。 */
export const QA_FIELD_LABELS: Record<string, string> = {
  enable: '启用状态',
  chatModelId: '应用模型',
  intercept: '拦截非数据查询与超范围问题',
  resultCorrectionEnabled: '执行结果异常自动修正',
  temperature: 'Temperature',
  selfConsistencyNumber: 'self-consistency 执行个数',
  prompt: '自定义提示词',
};

/** diff 值格式化(旧 formatDiffValue 等价;chatModelId 显示「名称 (#id)」)。 */
export function formatDiffValue(
  field: string,
  value: unknown,
  llmNameOf?: (id: number) => string | undefined,
): string {
  if (field === 'chatModelId') {
    if (value === null || value === undefined || value === '') {
      return '未设置 / 继承';
    }
    const id = Number(value);
    const name = llmNameOf?.(id);
    return name ? `${name} (#${id})` : `#${id}`;
  }
  if (field === 'enable' || field === 'intercept') {
    if (value === null || value === undefined) {
      return '未设置(跟随全局)';
    }
    return value ? '开启' : '关闭';
  }
  if (field === 'resultCorrectionEnabled') {
    if (value === true) {
      return '开启';
    }
    if (value === false) {
      return '关闭';
    }
    return '跟随全局设置';
  }
  if (field === 'promptProfile') {
    const options: Array<[string, string]> = [
      ['', '跟随系统全局配置'],
      ['auto', '自动按数据集语言识别 (auto)'],
      ['zh-cn', '中文 Schema / 语义 (zh-cn)'],
      ['en-us', '英文 Schema / 语义 (en-us)'],
    ];
    return options.find(([v]) => v === (value || ''))?.[1] ?? String(value);
  }
  if (field === 'prompt') {
    return value && String(value).trim() ? String(value) : '(跟随系统默认模板)';
  }
  if (value === null || value === undefined || value === '') {
    return '(未设置 / 继承默认)';
  }
  return String(value);
}
