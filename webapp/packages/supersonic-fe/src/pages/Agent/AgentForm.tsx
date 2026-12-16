import {
  Alert,
  Badge,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Tooltip,
  message,
} from 'antd';
import MainTitleMark from '@/components/MainTitleMark';
import { AgentToolType, AgentType, ChatAppConfig } from './type';
import { useEffect, useMemo, useRef, useState } from 'react';
import styles from './style.less';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  DiffOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  HistoryOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  SaveOutlined,
  SwapOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { uuid, jsonParse } from '@/utils/utils';
import ToolsSection from './ToolsSection';
import globalStyles from '@/global.less';
import SelectTMEPerson from '@/components/SelectTMEPerson';
import { getLlmModelAppList, getLlmList } from '../../services/system';
import MemorySection from './MemorySection';
import PermissionSection from './PermissionSection';
import {
  CHAT_APP_PIPELINE_GROUPS,
  CHAT_APP_BRANCH_GROUPS,
  formatPipelineStageNumber,
} from 'supersonic-chat-sdk';
import {
  AgentVersion,
  AgentVersionDiff,
  activateAgentVersion,
  createAgentVersion,
  diffAgentVersions,
  getAgentVersionDetail,
  listAgentVersions,
  updateAgentNonVersionedFields,
} from './service';

const FormItem = Form.Item;

const PROMPT_PROFILE_OPTIONS = [
  { label: '跟随系统全局配置', value: '' },
  { label: '自动按数据集语言识别 (auto)', value: 'auto' },
  { label: '中文 Schema / 语义 (zh-cn)', value: 'zh-cn' },
  { label: '英文 Schema / 语义 (en-us)', value: 'en-us' },
];
const { TextArea } = Input;

type Props = {
  editAgent?: AgentType;
  onSaveAgent: (agent: AgentType) => Promise<void>;
  onRefreshAgent: (agentId: number) => Promise<void>;
  onDirtyChange?: (hasUnsaved: boolean) => void;
};

type VersionedBaseline = {
  promptProfile: string;
  tools: AgentToolType[];
  chatAppConfig: Record<string, any>;
};

type BasicBaseline = {
  name: string;
  description: string;
  enableSearch: boolean;
  simpleMode: boolean;
  debugMode: boolean;
  admins: string[];
  viewers: string[];
  examples: string[];
};

const defaultAgentConfig = {
  simpleMode: false,
  debugMode: true,
};

const FIELD_LABELS: Record<string, string> = {
  enable: '启用状态',
  chatModelId: '应用模型',
  intercept: '拦截非数据查询与超范围问题',
  resultCorrectionEnabled: '执行结果异常自动修正',
  temperature: 'Temperature',
  selfConsistencyNumber: 'self-consistency 执行个数',
  prompt: '自定义提示词',
};

const getSmallTalkDependencyStatus = (
  chatAppConfig?: Record<string, any>,
  requiresPlanner = true,
) => {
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
    reasons.push('未启用「意图与问题规划」（或「意图与需求分析」）');
  } else if (missingIntercept) {
    reasons.push(
      '未开启「拦截非数据查询与超范围问题」开关（若未在系统参数全局开启，则不会路由到此分支）',
    );
  }
  const warningText =
    reasons.length > 0
      ? `当前配置尚未就绪：${reasons.join('；')}。请补齐后再保存以使「闲聊与能力引导」生效。`
      : '';
  return {
    smallTalkEnabled,
    plannerEnabled,
    intentEnabled,
    interceptEnabled,
    missingModel,
    missingPlanner,
    missingIntercept,
    hasDependencyIssue: missingModel || missingPlanner || missingIntercept,
    warningText,
  };
};

const normalizeChatAppForCompare = (app?: Record<string, any>) => ({
  enable: Boolean(app?.enable),
  chatModelId: app?.chatModelId ?? null,
  prompt: app?.prompt ?? '',
  intercept: app?.intercept ?? null,
  resultCorrectionEnabled:
    app?.resultCorrectionEnabled === undefined ? null : app.resultCorrectionEnabled,
  temperature:
    app?.temperature === undefined || app?.temperature === null || app?.temperature === ''
      ? null
      : Number(app.temperature),
  selfConsistencyNumber:
    app?.selfConsistencyNumber === undefined ||
    app?.selfConsistencyNumber === null ||
    app?.selfConsistencyNumber === ''
      ? null
      : Math.trunc(Number(app.selfConsistencyNumber)),
});

const sanitizeChatAppPayload = (
  defaultConfig: ChatAppConfig,
  currentConfig: Record<string, any>,
) => {
  const keys = Array.from(
    new Set([...Object.keys(defaultConfig || {}), ...Object.keys(currentConfig || {})]),
  );
  return keys.reduce<Record<string, any>>((acc, key) => {
    const merged = {
      ...(defaultConfig?.[key] || {}),
      ...(currentConfig?.[key] || {}),
    };
    acc[key] = {
      name: merged.name,
      description: merged.description,
      prompt: merged.prompt ?? '',
      enable: Boolean(merged.enable),
      chatModelId: merged.chatModelId ?? null,
      intercept: merged.intercept ?? null,
      resultCorrectionEnabled:
        merged.resultCorrectionEnabled === undefined ? null : merged.resultCorrectionEnabled,
      temperature:
        merged.temperature === undefined || merged.temperature === null || merged.temperature === ''
          ? null
          : Number(merged.temperature),
      selfConsistencyNumber:
        merged.selfConsistencyNumber === undefined ||
        merged.selfConsistencyNumber === null ||
        merged.selfConsistencyNumber === ''
          ? null
          : Math.trunc(Number(merged.selfConsistencyNumber)),
    };
    return acc;
  }, {});
};

const parseToolsFromAgent = (agent?: AgentType): AgentToolType[] => {
  const parsed = jsonParse(agent?.toolConfig, {});
  return Array.isArray(parsed?.tools) ? parsed.tools : [];
};

const AgentForm: React.FC<Props> = ({
  editAgent,
  onSaveAgent,
  onRefreshAgent,
  onDirtyChange,
}) => {
  const [saveAction, setSaveAction] = useState<'create' | 'activate' | 'snapshot' | 'basic'>();
  const [examples, setExamples] = useState<{ id: string; question?: string }[]>([]);
  const [tools, setTools] = useState<AgentToolType[]>([]);
  const [createToolModalOpen, setCreateToolModalOpen] = useState(false);
  const [activeKey, setActiveKey] = useState('basic');
  const [modelTypeOptions, setModelTypeOptions] = useState<
    (OptionsItem & { enable: boolean; prompt: string; description: string })[]
  >([]);
  const [llmConfigListOptions, setLlmConfigListOptions] = useState<OptionsItem[]>([]);
  const [batchModelId, setBatchModelId] = useState<number | string>();
  const [currentChatModel, setCurrentChatModel] = useState<string>('');
  const [defaultChatAppConfig, setDefaultChatAppConfig] = useState<ChatAppConfig>({});
  const [systemDefaultPrompts, setSystemDefaultPrompts] = useState<Record<string, string>>({});

  // Unified immutable version state
  const [agentVersions, setAgentVersions] = useState<AgentVersion[]>([]);
  const [activeAgentVersion, setActiveAgentVersion] = useState<number>();
  const [versionRemark, setVersionRemark] = useState<string>('');
  const [loadedFromVersion, setLoadedFromVersion] = useState<number>();
  const [versionHistoryVisible, setVersionHistoryVisible] = useState(false);
  const [activatingVersion, setActivatingVersion] = useState<number>();
  const [diffBaseVersion, setDiffBaseVersion] = useState<number>();
  const [diffTargetVersion, setDiffTargetVersion] = useState<number>();
  const [versionDiff, setVersionDiff] = useState<AgentVersionDiff>();
  const [diffLoading, setDiffLoading] = useState(false);

  const [baselineVersioned, setBaselineVersioned] = useState<VersionedBaseline>({
    promptProfile: '',
    tools: [],
    chatAppConfig: {},
  });
  const [baselineBasic, setBaselineBasic] = useState<BasicBaseline>({
    name: '',
    description: '',
    enableSearch: true,
    simpleMode: false,
    debugMode: true,
    admins: [],
    viewers: [],
    examples: [],
  });

  const [formData, setFormData] = useState<any>({
    enableSearch: true,
    toolConfig: {
      ...defaultAgentConfig,
    },
  });
  const [form] = Form.useForm();
  const loadedAgentKeyRef = useRef<string | null>(null);
  const smallTalkPrefilledAgentRef = useRef<string | null>(null);

  const watchedChatAppConfig = Form.useWatch('chatAppConfig', form);
  const watchedPromptProfile = Form.useWatch(['visualConfig', 'promptProfile'], form);

  const effectiveChatAppConfig = useMemo(() => {
    const keys = Array.from(
      new Set([
        ...Object.keys(defaultChatAppConfig || {}),
        ...Object.keys(watchedChatAppConfig || {}),
      ]),
    );
    return keys.reduce<Record<string, any>>((acc, key) => {
      acc[key] = {
        ...(defaultChatAppConfig?.[key] || {}),
        ...(watchedChatAppConfig?.[key] || {}),
      };
      return acc;
    }, {});
  }, [defaultChatAppConfig, watchedChatAppConfig]);

  const hasDatasetTool = useMemo(
    () => tools.some((tool) => tool?.type === 'DATASET'),
    [tools],
  );
  const requiresPlannerForSmallTalk = !editAgent?.id || hasDatasetTool;
  const smallTalkDependency = getSmallTalkDependencyStatus(
    effectiveChatAppConfig,
    requiresPlannerForSmallTalk,
  );

  // Dirty tracking across all output-affecting versioned fields
  const dirtyAppKeys = useMemo(() => {
    if (!editAgent?.id || !modelTypeOptions.length) {
      return [] as string[];
    }
    return modelTypeOptions
      .map((item) => String(item.value))
      .filter((key) => {
        const cur = normalizeChatAppForCompare(effectiveChatAppConfig?.[key]);
        const base = normalizeChatAppForCompare(baselineVersioned.chatAppConfig?.[key]);
        return JSON.stringify(cur) !== JSON.stringify(base);
      });
  }, [editAgent?.id, modelTypeOptions, effectiveChatAppConfig, baselineVersioned.chatAppConfig]);

  const isPromptProfileDirty = useMemo(() => {
    if (!editAgent?.id) {
      return false;
    }
    return (watchedPromptProfile || '') !== (baselineVersioned.promptProfile || '');
  }, [editAgent?.id, watchedPromptProfile, baselineVersioned.promptProfile]);

  const isToolsDirty = useMemo(() => {
    if (!editAgent?.id) {
      return false;
    }
    return JSON.stringify(tools || []) !== JSON.stringify(baselineVersioned.tools || []);
  }, [editAgent?.id, tools, baselineVersioned.tools]);

  const versionedDirtyCount =
    dirtyAppKeys.length + (isPromptProfileDirty ? 1 : 0) + (isToolsDirty ? 1 : 0);

  const normalizeStringList = (arr?: any[]) =>
    (Array.isArray(arr) ? arr : []).map((v) => String(v ?? '').trim()).filter(Boolean);

  const hasBasicDirty = useMemo(() => {
    if (!editAgent?.id) {
      return false;
    }
    const currentBasic: BasicBaseline = {
      name: String(formData?.name ?? ''),
      description: String(formData?.description ?? ''),
      enableSearch: formData?.enableSearch !== false,
      simpleMode: formData?.toolConfig?.simpleMode === true,
      debugMode:
        formData?.toolConfig?.simpleMode === true ? false : formData?.toolConfig?.debugMode !== false,
      admins: normalizeStringList(formData?.admins),
      viewers: normalizeStringList(formData?.viewers),
      examples: normalizeStringList(examples.map((item) => item.question)),
    };
    return JSON.stringify(currentBasic) !== JSON.stringify(baselineBasic);
  }, [editAgent?.id, formData, examples, baselineBasic]);

  useEffect(() => {
    onDirtyChange?.(Boolean(editAgent?.id) && (versionedDirtyCount > 0 || hasBasicDirty));
  }, [editAgent?.id, versionedDirtyCount, hasBasicDirty, onDirtyChange]);

  const buildChatAppMapFromTemplates = (
    templates: Record<string, any>,
    agentApps: Record<string, any> = {},
  ) => {
    return Object.keys(templates).reduce((modelConfig: ChatAppConfig, key: string) => {
      let config = {
        ...templates[key],
        // 新建助理默认留空 prompt，自动跟随系统 .md 模板与提示词语言套件
        prompt: '',
      };
      if (agentApps[key]) {
        config = {
          ...templates[key],
          ...agentApps[key],
        };
      }
      return {
        ...modelConfig,
        [key]: config,
      };
    }, {});
  };

  const applyAgentToForm = async (agent?: AgentType, preserveSelectedScene = false) => {
    const agentTools = parseToolsFromAgent(agent);
    setTools(agentTools);
    setLoadedFromVersion(undefined);

    if (agent) {
      const config = jsonParse(agent.toolConfig, {});
      const simpleMode =
        typeof agent.visualConfig?.enableSimpleMode === 'boolean'
          ? agent.visualConfig.enableSimpleMode
          : config.simpleMode;
      const debugMode =
        typeof agent.visualConfig?.showDebugInfo === 'boolean'
          ? agent.visualConfig.showDebugInfo
          : config.debugMode;
      const promptProfile = agent.visualConfig?.promptProfile || '';
      const initData = {
        ...agent,
        enableSearch: agent.enableSearch !== 0,
        enableFeedback: agent.enableFeedback === 1,
        toolConfig: {
          ...defaultAgentConfig,
          ...config,
          ...(typeof simpleMode === 'boolean' ? { simpleMode } : {}),
          ...(typeof debugMode === 'boolean' ? { debugMode } : {}),
        },
        visualConfig: {
          ...(agent.visualConfig || {}),
          promptProfile,
        },
      };

      form.setFieldsValue(initData);
      setFormData(initData);
      const initExamples = (agent.examples || []).map((question) => ({ id: uuid(), question }));
      setExamples(initExamples);
      setBaselineBasic({
        name: String(agent.name ?? ''),
        description: String(agent.description ?? ''),
        enableSearch: agent.enableSearch !== 0,
        simpleMode: simpleMode === true,
        debugMode: simpleMode === true ? false : debugMode !== false,
        admins: normalizeStringList(agent.admins),
        viewers: normalizeStringList(agent.viewers),
        examples: normalizeStringList(agent.examples),
      });
      await queryModelTypeList(agent.chatAppConfig || {}, {
        promptProfile,
        tools: agentTools,
        preserveSelectedScene,
      });
    } else {
      form.resetFields();
      const initData = {
        enableSearch: true,
        toolConfig: { ...defaultAgentConfig },
        visualConfig: {
          enableSimpleMode: defaultAgentConfig.simpleMode,
          showDebugInfo: defaultAgentConfig.debugMode,
          promptProfile: '',
        },
      };
      form.setFieldsValue(initData);
      setFormData(initData);
      setExamples([]);
      await queryModelTypeList({}, {
        promptProfile: '',
        tools: [],
        preserveSelectedScene,
      });
    }
  };

  // Only fully initialize form when switching agents (never clobber unsaved edits on same-agent refresh)
  useEffect(() => {
    const nextAgentKey = String(editAgent?.id ?? 'new');
    if (loadedAgentKeyRef.current !== nextAgentKey) {
      loadedAgentKeyRef.current = nextAgentKey;
      applyAgentToForm(editAgent, false);
      queryLlmList();
    } else if (editAgent?.id) {
      // Sync external PermissionSection updates only if basic tab has not modified admins/viewers locally
      const curAdmins = normalizeStringList(form.getFieldValue('admins'));
      const curViewers = normalizeStringList(form.getFieldValue('viewers'));
      const nextAdmins = normalizeStringList(editAgent.admins);
      const nextViewers = normalizeStringList(editAgent.viewers);
      const patchFields: Record<string, any> = {};
      let nextBaselineBasic = baselineBasic;
      if (JSON.stringify(curAdmins) === JSON.stringify(baselineBasic.admins)) {
        patchFields.admins = editAgent.admins;
        nextBaselineBasic = { ...nextBaselineBasic, admins: nextAdmins };
      }
      if (JSON.stringify(curViewers) === JSON.stringify(baselineBasic.viewers)) {
        patchFields.viewers = editAgent.viewers;
        nextBaselineBasic = { ...nextBaselineBasic, viewers: nextViewers };
      }
      if (Object.keys(patchFields).length > 0) {
        form.setFieldsValue(patchFields);
        setFormData((prev: any) => ({ ...prev, ...patchFields }));
        setBaselineBasic(nextBaselineBasic);
      }
    }
  }, [editAgent]);

  useEffect(() => {
    const agentKey = String(editAgent?.id ?? 'new');
    if (smallTalkPrefilledAgentRef.current === agentKey) {
      return;
    }
    if (!defaultChatAppConfig?.SMALL_TALK?.enable || !llmConfigListOptions.length) {
      return;
    }
    if (editAgent?.chatAppConfig?.SMALL_TALK) {
      smallTalkPrefilledAgentRef.current = agentKey;
      return;
    }
    const existingSmallTalk = form.getFieldValue(['chatAppConfig', 'SMALL_TALK']) || {};
    if (existingSmallTalk.chatModelId) {
      smallTalkPrefilledAgentRef.current = agentKey;
      return;
    }
    const suggestedModelId =
      form.getFieldValue(['chatAppConfig', 'QUERY_PLANNER', 'chatModelId']) ??
      form.getFieldValue(['chatAppConfig', 'S2SQL_PARSER', 'chatModelId']) ??
      llmConfigListOptions[0]?.value;
    if (suggestedModelId !== undefined) {
      const prefilledSmallTalk = {
        ...defaultChatAppConfig.SMALL_TALK,
        ...existingSmallTalk,
        chatModelId: suggestedModelId,
      };
      form.setFieldsValue({
        chatAppConfig: {
          SMALL_TALK: prefilledSmallTalk,
        },
      });
      // Keep baseline aligned with automatic prefill so opening legacy agents does not show a phantom dirty state
      setBaselineVersioned((prev) => ({
        ...prev,
        chatAppConfig: {
          ...prev.chatAppConfig,
          SMALL_TALK: {
            ...(prev.chatAppConfig?.SMALL_TALK || {}),
            ...prefilledSmallTalk,
          },
        },
      }));
    }
    smallTalkPrefilledAgentRef.current = agentKey;
  }, [editAgent?.id, editAgent?.chatAppConfig, defaultChatAppConfig, llmConfigListOptions]);

  const refreshAgentVersions = async () => {
    if (!editAgent?.id) {
      setAgentVersions([]);
      setActiveAgentVersion(undefined);
      return [];
    }
    const { code, data } = await listAgentVersions(editAgent.id);
    if (code === 200 && data) {
      setAgentVersions(data);
      const active = data.find((version) => version.status === 'active');
      setActiveAgentVersion(active?.version ?? editAgent.configVersion);
      return data;
    }
    return [];
  };

  useEffect(() => {
    refreshAgentVersions();
  }, [editAgent?.id]);

  const queryLlmList = async () => {
    const { code, data } = await getLlmList();
    if (code === 200 && data) {
      const options = data.map((item: { name: string; id: number | string }) => ({
        label: item.name,
        value: item.id,
      }));
      setLlmConfigListOptions(options);
    } else {
      message.error('获取模型列表失败');
    }
  };

  const queryModelTypeList = async (
    currentAgentChatConfig: any = {},
    baselineMeta?: {
      promptProfile: string;
      tools: AgentToolType[];
      preserveSelectedScene?: boolean;
    },
  ) => {
    const { code, data } = await getLlmModelAppList();
    if (code === 200 && data) {
      const options = Object.keys(data).map((key: string) => {
        let config = data[key];
        if (currentAgentChatConfig[key]) {
          config = currentAgentChatConfig[key];
        }
        return {
          label: data[key]?.name || config.name,
          value: key,
          enable: config.enable,
          description: data[key]?.description || config.description,
          prompt: config.prompt,
        };
      });
      const sqlParserIndex = options.findIndex((item) => item.value === 'S2SQL_PARSER');
      if (sqlParserIndex >= 0) {
        options.splice(0, 0, options.splice(sqlParserIndex, 1)[0]);
      }
      if (!baselineMeta?.preserveSelectedScene || !currentChatModel) {
        const firstOption = options[0];
        if (firstOption) {
          setCurrentChatModel(String(firstOption.value));
        }
      }
      const defaultPromptMap = Object.keys(data).reduce(
        (acc: Record<string, string>, key: string) => {
          acc[key] = data[key]?.prompt || '';
          return acc;
        },
        {},
      );
      setSystemDefaultPrompts(defaultPromptMap);
      const initChatModelConfig = buildChatAppMapFromTemplates(data, currentAgentChatConfig);
      setDefaultChatAppConfig(initChatModelConfig);
      const currentValues = form.getFieldsValue();
      form.setFieldsValue({
        ...currentValues,
        chatAppConfig: initChatModelConfig,
      });
      setModelTypeOptions(options);
      if (baselineMeta) {
        setBaselineVersioned({
          promptProfile: baselineMeta.promptProfile,
          tools: baselineMeta.tools,
          chatAppConfig: sanitizeChatAppPayload(initChatModelConfig, initChatModelConfig),
        });
      }
    } else {
      message.error('获取模型场景类型失败');
    }
  };

  const enablePlannerAndIntercept = () => {
    const currentPlanner = form.getFieldValue(['chatAppConfig', 'QUERY_PLANNER']) || {};
    const currentSmallTalk = form.getFieldValue(['chatAppConfig', 'SMALL_TALK']) || {};
    const fallbackModelId =
      currentPlanner.chatModelId ??
      currentSmallTalk.chatModelId ??
      form.getFieldValue(['chatAppConfig', 'S2SQL_PARSER', 'chatModelId']) ??
      llmConfigListOptions[0]?.value;
    const nextChatAppConfig: Record<string, any> = {
      QUERY_PLANNER: {
        ...currentPlanner,
        enable: true,
        intercept: true,
        ...(fallbackModelId !== undefined ? { chatModelId: fallbackModelId } : {}),
      },
    };
    if (!currentSmallTalk.chatModelId && fallbackModelId !== undefined) {
      nextChatAppConfig.SMALL_TALK = {
        ...defaultChatAppConfig.SMALL_TALK,
        ...currentSmallTalk,
        chatModelId: fallbackModelId,
      };
    }
    form.setFieldsValue({
      chatAppConfig: nextChatAppConfig,
    });
    setCurrentChatModel('QUERY_PLANNER');
    message.success('已开启「意图与问题规划」及拦截开关，并补齐默认模型，可直接保存生效');
  };

  const handleBatchApplyModel = (scope: 'enabled' | 'all') => {
    if (batchModelId === undefined || batchModelId === null) {
      message.warning('请先选择要批量应用的目标模型');
      return;
    }
    const nextConfig: Record<string, any> = {};
    let updatedCount = 0;
    modelTypeOptions.forEach((item) => {
      const key = String(item.value);
      const currentItem = effectiveChatAppConfig?.[key] || {};
      if (scope === 'all' || Boolean(currentItem.enable)) {
        nextConfig[key] = {
          ...currentItem,
          chatModelId: batchModelId,
        };
        updatedCount += 1;
      }
    });
    if (updatedCount === 0) {
      message.info('当前没有已启用的场景可应用');
      return;
    }
    form.setFieldsValue({
      chatAppConfig: nextConfig,
    });
    const modelLabel =
      llmConfigListOptions.find((opt) => opt.value === batchModelId)?.label || batchModelId;
    message.success(
      `已将 ${updatedCount} 个${scope === 'enabled' ? '已启用' : ''}场景的模型设为「${modelLabel}」，点击上方按钮即可整包保存`,
    );
  };

  const handleResetVersionedChanges = () => {
    form.setFieldsValue({
      visualConfig: {
        ...(form.getFieldValue('visualConfig') || {}),
        promptProfile: baselineVersioned.promptProfile,
      },
      chatAppConfig: baselineVersioned.chatAppConfig,
    });
    setTools(baselineVersioned.tools);
    setLoadedFromVersion(undefined);
    setVersionRemark('');
    message.info('已撤销未保存的输出配置修改');
  };

  const buildMergedChatAppConfig = () => {
    const rawChatAppConfig = form.getFieldValue('chatAppConfig') || {};
    return sanitizeChatAppPayload(defaultChatAppConfig, rawChatAppConfig);
  };

  const handleCreateNewAgent = async () => {
    const values = await form.validateFields();
    setSaveAction('create');
    try {
      const resolvedSimpleMode = values.toolConfig?.simpleMode === true;
      const resolvedDebugMode = resolvedSimpleMode
        ? false
        : values.toolConfig?.debugMode !== false;
      const mergedChatAppConfig = buildMergedChatAppConfig();
      const agent: AgentType = {
        ...values,
        toolConfig: JSON.stringify({
          tools,
          simpleMode: resolvedSimpleMode,
          debugMode: resolvedDebugMode,
        }) as any,
        visualConfig: {
          ...(values.visualConfig || {}),
          enableSimpleMode: resolvedSimpleMode,
          showDebugInfo: resolvedDebugMode,
          promptProfile: values.visualConfig?.promptProfile || '',
        },
        examples: examples
          .map((example) => example.question)
          .filter((question): question is string => Boolean(question?.trim())),
        enableSearch: values.enableSearch ? 1 : 0,
        enableFeedback: 0,
        chatAppConfig: mergedChatAppConfig,
        isOpen: 0,
      };
      const mergedSmallTalkDep = getSmallTalkDependencyStatus(agent.chatAppConfig, true);
      if (mergedSmallTalkDep.hasDependencyIssue) {
        message.warning(mergedSmallTalkDep.warningText, 5);
      }
      await onSaveAgent?.(agent);
    } finally {
      setSaveAction(undefined);
    }
  };

  const saveNonVersionedBasicFields = async (values: Record<string, any>) => {
    if (!editAgent?.id) {
      return true;
    }
    const existingToolConfig = jsonParse(editAgent.toolConfig, {});
    const resolvedSimpleMode =
      values.toolConfig?.simpleMode !== undefined
        ? values.toolConfig.simpleMode === true
        : Boolean(existingToolConfig.simpleMode);
    const resolvedDebugMode = resolvedSimpleMode
      ? false
      : values.toolConfig?.debugMode !== undefined
      ? values.toolConfig.debugMode !== false
      : existingToolConfig.debugMode !== false;

    const { code } = await updateAgentNonVersionedFields({
      id: editAgent.id,
      name: values.name ?? editAgent.name,
      description: values.description ?? editAgent.description,
      enableSearch:
        values.enableSearch !== undefined ? (values.enableSearch ? 1 : 0) : editAgent.enableSearch,
      enableFeedback: editAgent.enableFeedback === 1 ? 1 : 0,
      visualConfig: {
        ...(editAgent.visualConfig || {}),
        enableSimpleMode: resolvedSimpleMode,
        showDebugInfo: resolvedDebugMode,
      },
      toolConfig: JSON.stringify({
        simpleMode: resolvedSimpleMode,
        debugMode: resolvedDebugMode,
      }),
      admins: values.admins ?? editAgent.admins,
      viewers: values.viewers ?? editAgent.viewers,
      adminOrgs: editAgent.adminOrgs,
      viewOrgs: editAgent.viewOrgs,
      isOpen: editAgent.isOpen,
      examples: examples
        .map((example) => example.question)
        .filter((question): question is string => Boolean(question?.trim())),
    });
    if (code !== 200) {
      message.error('基本信息保存失败');
      return false;
    }
    const cleanExamples = examples
      .map((example) => example.question)
      .filter((question): question is string => Boolean(question?.trim()));
    setBaselineBasic({
      name: String(values.name ?? editAgent.name ?? ''),
      description: String(values.description ?? editAgent.description ?? ''),
      enableSearch:
        values.enableSearch !== undefined
          ? Boolean(values.enableSearch)
          : editAgent.enableSearch !== 0,
      simpleMode: resolvedSimpleMode,
      debugMode: resolvedDebugMode,
      admins: normalizeStringList(values.admins ?? editAgent.admins),
      viewers: normalizeStringList(values.viewers ?? editAgent.viewers),
      examples: normalizeStringList(cleanExamples),
    });
    return true;
  };

  const handleSave = async (activate: boolean) => {
    if (!editAgent?.id) {
      await handleCreateNewAgent();
      return;
    }

    const values = form.getFieldsValue(true);
    if (activate && (activeKey === 'basic' || hasBasicDirty)) {
      await form.validateFields(['name']);
    }

    const actionType = activate
      ? versionedDirtyCount > 0 || activeKey === 'modelConfig' || activeKey === 'tools'
        ? 'activate'
        : 'basic'
      : 'snapshot';
    setSaveAction(actionType);

    try {
      const mergedChatAppConfig = buildMergedChatAppConfig();
      const promptProfile = values.visualConfig?.promptProfile || '';
      const mergedSmallTalkDep = getSmallTalkDependencyStatus(
        mergedChatAppConfig,
        requiresPlannerForSmallTalk,
      );
      if (mergedSmallTalkDep.hasDependencyIssue) {
        message.warning(mergedSmallTalkDep.warningText, 5);
      }

      // 1. Save non-versioned basic fields whenever activating on basic tab OR basic fields were modified before switching tabs
      const shouldSaveBasic = activate && (activeKey === 'basic' || hasBasicDirty);
      if (shouldSaveBasic) {
        const basicOk = await saveNonVersionedBasicFields(values);
        if (!basicOk) {
          return;
        }
        // If only basic non-versioned fields were edited on basic tab, finish cleanly without creating a noisy version
        if (activeKey === 'basic' && versionedDirtyCount === 0) {
          await onRefreshAgent(editAgent.id);
          message.success('基本信息已保存');
          return;
        }
      }

      // 2. Create immutable whole-bundle version snapshot (either activate immediately or keep as candidate snapshot)
      const prevActive = activeAgentVersion;
      const { code, data } = await createAgentVersion({
        agentId: editAgent.id,
        promptProfile,
        toolConfig: JSON.stringify({ tools }),
        chatAppConfig: mergedChatAppConfig,
        remark: versionRemark.trim() || undefined,
        activate,
      });

      if (code !== 200 || !data) {
        message.error(activate ? '版本保存并生效失败' : '候选版本保存失败');
        return;
      }

      await refreshAgentVersions();

      if (activate) {
        setBaselineVersioned({
          promptProfile,
          tools: [...tools],
          chatAppConfig: mergedChatAppConfig,
        });
        setLoadedFromVersion(undefined);
        setVersionRemark('');
        await onRefreshAgent(editAgent.id);
        if (data.created) {
          message.success(`已保存并生效版本 v${data.version}`);
        } else if (prevActive === data.version) {
          message.info(
            shouldSaveBasic
              ? `基本信息已保存；输出配置与当前生效版本 v${data.version} 一致，未生成新版本`
              : `配置与当前生效版本 v${data.version} 一致，无需生成新版本`,
          );
        } else {
          message.success(`配置与历史版本 v${data.version} 一致，已直接设为当前生效`);
        }
      } else {
        setVersionRemark('');
        if (data.created) {
          message.success(
            `已保存候选版本 v${data.version}（线上仍为 ${
              prevActive ? `v${prevActive}` : '原生效版本'
            }），可直接用于批量评测`,
          );
        } else {
          message.info(
            `配置与已有版本 v${data.version} 完全一致，可直接复用 v${data.version} 进行评测`,
          );
        }
      }
    } finally {
      setSaveAction(undefined);
    }
  };

  const loadDiff = async (baseVer?: number, targetVer?: number) => {
    if (!editAgent?.id || !baseVer || !targetVer) {
      setVersionDiff(undefined);
      return;
    }
    setDiffLoading(true);
    try {
      const { code, data } = await diffAgentVersions(editAgent.id, baseVer, targetVer);
      if (code === 200 && data) {
        setVersionDiff(data);
      } else {
        message.error('版本差异加载失败');
      }
    } finally {
      setDiffLoading(false);
    }
  };

  const handleOpenVersionDrawer = async () => {
    setVersionHistoryVisible(true);
    const list = await refreshAgentVersions();
    const active = list.find((item) => item.status === 'active');
    const other = list.find((item) => item.version !== active?.version);
    if (active && other) {
      setDiffBaseVersion(active.version);
      setDiffTargetVersion(other.version);
      await loadDiff(active.version, other.version);
    } else if (list.length >= 2) {
      setDiffBaseVersion(list[1].version);
      setDiffTargetVersion(list[0].version);
      await loadDiff(list[1].version, list[0].version);
    } else {
      setDiffBaseVersion(active?.version);
      setDiffTargetVersion(undefined);
      setVersionDiff(undefined);
    }
  };

  const handleActivateVersion = async (version: number) => {
    if (!editAgent?.id) {
      return;
    }
    setActivatingVersion(version);
    try {
      const { code } = await activateAgentVersion(editAgent.id, version);
      if (code !== 200) {
        message.error('切换生效版本失败');
        return;
      }
      const { code: detailCode, data: detail } = await getAgentVersionDetail(
        editAgent.id,
        version,
      );
      if (detailCode === 200 && detail?.snapshot) {
        const snapTools = parseToolsFromAgent({ toolConfig: detail.snapshot.toolConfig } as any);
        const snapPromptProfile = detail.snapshot.promptProfile || '';
        const snapChatApps = sanitizeChatAppPayload(
          defaultChatAppConfig,
          detail.snapshot.chatAppConfig || {},
        );
        form.setFieldsValue({
          visualConfig: {
            ...(form.getFieldValue('visualConfig') || {}),
            promptProfile: snapPromptProfile,
          },
          chatAppConfig: snapChatApps,
        });
        setTools(snapTools);
        setBaselineVersioned({
          promptProfile: snapPromptProfile,
          tools: snapTools,
          chatAppConfig: snapChatApps,
        });
        setLoadedFromVersion(undefined);
      }
      await onRefreshAgent(editAgent.id);
      await refreshAgentVersions();
      message.success(`已将 v${version} 设为当前生效版本`);
    } finally {
      setActivatingVersion(undefined);
    }
  };

  const handleLoadVersionIntoEditor = async (version: number) => {
    if (!editAgent?.id) {
      return;
    }
    const { code, data } = await getAgentVersionDetail(editAgent.id, version);
    if (code !== 200 || !data?.snapshot) {
      message.error('载入版本配置失败');
      return;
    }
    const snapTools = parseToolsFromAgent({ toolConfig: data.snapshot.toolConfig } as any);
    const snapPromptProfile = data.snapshot.promptProfile || '';
    const snapChatApps = sanitizeChatAppPayload(
      defaultChatAppConfig,
      data.snapshot.chatAppConfig || {},
    );
    form.setFieldsValue({
      visualConfig: {
        ...(form.getFieldValue('visualConfig') || {}),
        promptProfile: snapPromptProfile,
      },
      chatAppConfig: snapChatApps,
    });
    setTools(snapTools);
    setLoadedFromVersion(version);
    setVersionHistoryVisible(false);
    message.success(`已将 v${version} 载入编辑器，微调后可保存为新版本`);
  };

  const getModelLabel = (modelId: any) => {
    if (modelId === null || modelId === undefined || modelId === '') {
      return '未设置 / 继承';
    }
    const found = llmConfigListOptions.find((opt) => String(opt.value) === String(modelId));
    return found ? `${found.label} (#${modelId})` : `#${modelId}`;
  };

  const getSceneLabel = (appKey: string) => {
    const found = modelTypeOptions.find((item) => String(item.value) === appKey);
    return found ? `${found.label} (${appKey})` : appKey;
  };

  const formatDiffValue = (field: string, val: any) => {
    if (field === 'chatModelId') {
      return getModelLabel(val);
    }
    if (field === 'enable' || field === 'intercept') {
      if (val === null || val === undefined) {
        return '未设置（跟随全局）';
      }
      return val ? '开启' : '关闭';
    }
    if (field === 'resultCorrectionEnabled') {
      if (val === true) return '开启';
      if (val === false) return '关闭';
      return '跟随全局设置';
    }
    if (field === 'promptProfile') {
      const opt = PROMPT_PROFILE_OPTIONS.find((item) => item.value === (val || ''));
      return opt ? opt.label : String(val);
    }
    if (field === 'prompt') {
      return val && String(val).trim() ? String(val) : '（跟随系统默认模板）';
    }
    if (val === null || val === undefined || val === '') {
      return '（未设置 / 继承默认）';
    }
    return String(val);
  };

  const layout = {
    labelCol: { span: 8 },
    wrapperCol: { span: 16 },
  };

  const defaultTips = [
    '自定义提示词模板可嵌入以下变量，将由系统自动进行替换：',
    '-{{exemplar}} :替换成few-shot示例，示例个数由系统配置',
    '-{{question}} :替换成用户问题，拼接了一定的补充信息',
    '-{{schema}} :替换成数据语义信息，根据用户问题映射而来',
  ];

  const getPromptVariableTips = (appKey: string) => {
    if (appKey === 'S2SQL_CORRECTOR') {
      return [
        '自定义提示词模板可嵌入以下变量，将由系统自动进行替换：',
        '-{{question}} :替换成当前用户问题',
        '-{{schema}} :替换成数据集语义信息（含 SideInfo 时间与上下文补充信息）',
        '-{{sql}} :替换成待审查与修正的语义 SQL（也兼容 {{inputSql}} / {{input_sql}}）',
        '-{{sideInfo}} :替换成附加上下文信息（如 CurrentDate、LatestDataTime、术语等）',
        '-{{currentDate}} :替换成当前日期（YYYY-MM-DD）',
      ];
    }
    if (appKey === 'PHYSICAL_SQL_CORRECTOR') {
      return [
        '自定义提示词模板可嵌入以下变量，将由系统自动进行替换：',
        '-{{question}} :替换成当前用户问题',
        '-{{sql}} :替换成待优化的物理执行 SQL',
      ];
    }
    if (appKey === 'MEMORY_REVIEW') {
      return [
        '自定义提示词模板可嵌入以下变量，将由系统自动进行替换：',
        '-{{question}} :替换成记忆对应的用户问题',
        '-{{schema}} :替换成记忆对应的 Schema 语义信息',
        '-{{side_info}} :替换成补充上下文信息（如 CurrentDate、LatestDataTime、领域术语等）',
        '-{{sql}} :替换成待评估的语义 SQL（S2SQL）',
        '输出格式要求：opinion=POSITIVE,comment=简短评语（或 opinion=NEGATIVE,comment=简短评语，也兼容 JSON 格式）',
      ];
    }
    return defaultTips;
  };

  const isCorrectorMissingModel = (appKey: string) =>
    (appKey === 'S2SQL_CORRECTOR' || appKey === 'PHYSICAL_SQL_CORRECTOR') &&
    Boolean(effectiveChatAppConfig?.[appKey]?.enable) &&
    !effectiveChatAppConfig?.[appKey]?.chatModelId;

  const isMemoryReviewMissingModel = (appKey: string) =>
    appKey === 'MEMORY_REVIEW' &&
    Boolean(effectiveChatAppConfig?.[appKey]?.enable) &&
    !effectiveChatAppConfig?.[appKey]?.chatModelId;

  const renderChatAppScene = (item: (typeof modelTypeOptions)[number]) => {
    const key = String(item.value);
    const isDirty = dirtyAppKeys.includes(key);
    return (
      <div
        key={item.value}
        className={`${styles.pipelineScene} ${
          currentChatModel === item.value ||
          (item.value === 'QUERY_PLANNER' &&
            [
              'INTENT_ANALYSIS',
              'QUERY_CLARIFICATION',
              'QUERY_DECOMPOSE_NECESSITY',
              'QUERY_DECOMPOSE',
            ].includes(currentChatModel)) ||
          (item.value === 'QUERY_DECOMPOSE' && currentChatModel === 'QUERY_DECOMPOSE_NECESSITY')
            ? styles.pipelineSceneActive
            : ''
        }`}
        onClick={() => setCurrentChatModel(key)}
      >
        <div className={styles.pipelineSceneName}>
          {isDirty && (
            <Tooltip title="该场景有未保存的修改">
              <Badge status="processing" />
            </Tooltip>
          )}
          <span>{item.label}</span>
          <Tooltip title={item.description}>
            <QuestionCircleOutlined />
          </Tooltip>
          {item.value === 'SMALL_TALK' && smallTalkDependency.hasDependencyIssue && (
            <Tooltip title={smallTalkDependency.warningText}>
              <ExclamationCircleOutlined style={{ color: '#faad14' }} />
            </Tooltip>
          )}
          {isCorrectorMissingModel(key) && (
            <Tooltip title="已开启该修正场景，但尚未选择应用模型，运行时将自动跳过">
              <ExclamationCircleOutlined style={{ color: '#faad14' }} />
            </Tooltip>
          )}
          {isMemoryReviewMissingModel(key) && (
            <Tooltip title="已开启「记忆启用评估」，但尚未选择应用模型，定时评估将自动安全跳过">
              <ExclamationCircleOutlined style={{ color: '#faad14' }} />
            </Tooltip>
          )}
        </div>
        <FormItem
          name={['chatAppConfig', item.value, 'enable']}
          valuePropName="checked"
          style={{ marginBottom: 0 }}
        >
          <Switch size="small" />
        </FormItem>
      </div>
    );
  };

  const getChatAppScenes = (appKeys: string[]) =>
    appKeys.reduce<(typeof modelTypeOptions)[number][]>((scenes, appKey) => {
      const scene = modelTypeOptions.find((item) => item.value === appKey);
      if (scene) {
        scenes.push(scene);
      }
      return scenes;
    }, []);

  const assignedAppKeys = new Set([
    ...CHAT_APP_PIPELINE_GROUPS.flatMap((group) => group.appKeys),
    ...CHAT_APP_BRANCH_GROUPS.flatMap((group) => group.appKeys),
  ]);
  const ungroupedChatApps = modelTypeOptions.filter(
    (item) => !assignedAppKeys.has(String(item.value)),
  );
  const selectedChatApp = modelTypeOptions.find((item) => item.value === currentChatModel);
  const isDecomposeNecessityConfig = currentChatModel === 'QUERY_DECOMPOSE_NECESSITY';

  const formTabList = [
    {
      label: '基本信息',
      key: 'basic',
      children: (
        <div className={styles.agentFormContainer}>
          <div className={styles.versionedFields}>
            <FormItem
              name="name"
              label="名称"
              rules={[{ required: true, message: '请输入助理名称' }]}
            >
              <Input placeholder="请输入助理名称" />
            </FormItem>
            <FormItem name="enableSearch" label="开启输入联想" valuePropName="checked" htmlFor="">
              <Switch />
            </FormItem>
            <FormItem
              name={['toolConfig', 'simpleMode']}
              label="开启精简模式"
              tooltip="精简模式下不可调整查询条件、不显示调试信息、不显示可视化组件"
              valuePropName="checked"
              htmlFor=""
            >
              <Switch />
            </FormItem>
            <FormItem
              name={['toolConfig', 'debugMode']}
              label="开启调试信息"
              hidden={formData?.toolConfig?.simpleMode === true}
              tooltip="包含问答处理流水线各节点耗时、Prompt/响应、Schema映射、SQL演化与执行明细"
              valuePropName="checked"
              htmlFor=""
            >
              <Switch />
            </FormItem>
            <FormItem
              name={['visualConfig', 'promptProfile']}
              label={
                <Space size={4}>
                  <span>提示词语言套件</span>
                  {isPromptProfileDirty && <Tag color="processing">已修改</Tag>}
                </Space>
              }
              tooltip="控制未自定义提示词的场景加载哪套语言模板；属于影响输出的版本化配置，变更将随整包版本保存。"
            >
              <Select options={PROMPT_PROFILE_OPTIONS} placeholder="跟随系统全局配置" />
            </FormItem>
            <FormItem name="description" label="描述">
              <TextArea placeholder="请输入助理描述" />
            </FormItem>
          </div>
          <div className={styles.nonVersionedFields}>
            <FormItem name="admins" label="管理员">
              <SelectTMEPerson placeholder="请邀请团队成员" />
            </FormItem>
            <FormItem tooltip="选择用户后，该助理只对所选用户可见" name="viewers" label="使用者">
              <SelectTMEPerson placeholder="请邀请团队成员" />
            </FormItem>
            <FormItem name="examples" label="示例问题">
              <div className={styles.paramsSection}>
                {examples.map((example) => {
                  const { id, question } = example;
                  return (
                    <div className={styles.filterRow} key={id}>
                      <Input
                        placeholder="示例问题"
                        value={question}
                        className={styles.questionExample}
                        onChange={(e) => {
                          example.question = e.target.value;
                          setExamples([...examples]);
                        }}
                        allowClear
                      />
                      <DeleteOutlined
                        onClick={() => {
                          setExamples(examples.filter((item) => item.id !== id));
                        }}
                      />
                    </div>
                  );
                })}
                <Button
                  onClick={() => {
                    setExamples([...examples, { id: uuid() }]);
                  }}
                >
                  <PlusOutlined />
                  新增示例问题
                </Button>
              </div>
            </FormItem>
          </div>
        </div>
      ),
    },
    {
      label: (
        <Space size={4}>
          <span>问答配置</span>
          {dirtyAppKeys.length > 0 && <Badge count={dirtyAppKeys.length} size="small" />}
        </Space>
      ),
      key: 'modelConfig',
      children: (
        <div
          className={styles.agentFormContainer}
          style={{ width: '100%', maxWidth: '1200px', marginTop: 20 }}
        >
          <div className={styles.pipelineToolbar}>
            <div className={styles.pipelineTitle} style={{ marginBottom: 0 }}>
              <Space>
                问答处理流水线 <MainTitleMark />
              </Space>
              <span className={styles.pipelineHint}>
                可跨多个节点自由编辑后一次性整包保存为不可变版本，供自动化评测对比与择优上线。
              </span>
            </div>
            <div className={styles.batchModelBar}>
              <SwapOutlined style={{ color: '#1677ff' }} />
              <span className={styles.batchModelLabel}>批量设置模型：</span>
              <Select
                size="small"
                style={{ width: 200 }}
                placeholder="选择目标应用模型"
                value={batchModelId}
                onChange={setBatchModelId}
                options={llmConfigListOptions}
                allowClear
              />
              <Button size="small" onClick={() => handleBatchApplyModel('enabled')}>
                应用到已启用场景
              </Button>
              <Button size="small" onClick={() => handleBatchApplyModel('all')}>
                应用到全部场景
              </Button>
            </div>
          </div>

          {(loadedFromVersion || versionedDirtyCount > 0) && editAgent?.id && (
            <Alert
              type={loadedFromVersion ? 'info' : 'warning'}
              showIcon
              style={{ marginBottom: 16 }}
              message={
                <Space wrap>
                  {loadedFromVersion && (
                    <span>当前编辑器已载入历史版本 v{loadedFromVersion} 的配置。</span>
                  )}
                  {versionedDirtyCount > 0 ? (
                    <span>
                      当前共有 <strong>{versionedDirtyCount}</strong> 项输出配置未保存
                      {dirtyAppKeys.length > 0 && `（涉及 ${dirtyAppKeys.length} 个问答场景`}
                      {isToolsDirty && `${dirtyAppKeys.length > 0 ? '、' : '（'}工具配置`}
                      {isPromptProfileDirty &&
                        `${dirtyAppKeys.length > 0 || isToolsDirty ? '、' : '（'}提示词语言套件`}
                      {versionedDirtyCount > 0 && '）'}
                    </span>
                  ) : (
                    <span>配置与当前线上生效版本一致。</span>
                  )}
                </Space>
              }
              action={
                <Button size="small" icon={<UndoOutlined />} onClick={handleResetVersionedChanges}>
                  撤销修改
                </Button>
              }
            />
          )}

          <div className={styles.pipelineLayout}>
            <div className={styles.pipelineNavigation}>
              {CHAT_APP_PIPELINE_GROUPS.map((group, index) => {
                const scenes = getChatAppScenes(group.appKeys);
                if (!scenes.length) {
                  return null;
                }
                const hasDecompositionDependency =
                  scenes.some((item) => item.value === 'QUERY_DECOMPOSE_NECESSITY') &&
                  scenes.some((item) => item.value === 'QUERY_DECOMPOSE');
                const decompositionScene = scenes.find((item) => item.value === 'QUERY_DECOMPOSE');
                const necessityScene = scenes.find(
                  (item) => item.value === 'QUERY_DECOMPOSE_NECESSITY',
                );
                const plannerScene = scenes.find((item) => item.value === 'QUERY_PLANNER');
                return (
                  <section className={styles.pipelineStage} key={group.title}>
                    <div className={styles.pipelineStageHeader}>
                      <span className={styles.pipelineStageNumber}>
                        {formatPipelineStageNumber(index)}
                      </span>
                      <div>
                        <div className={styles.pipelineStageTitle}>{group.title}</div>
                        <div className={styles.pipelineStageDescription}>{group.description}</div>
                      </div>
                    </div>
                    {plannerScene ? (
                      <div className={styles.pipelineDependencyFlow}>
                        <div className={styles.pipelineDependencyItem}>
                          {renderChatAppScene(plannerScene)}
                          <div
                            className={`${styles.pipelineDependencyAdvanced} ${styles.pipelinePlannerAdvanced}`}
                          >
                            <span>主开关关闭时，仍遵循旧场景配置。</span>
                            {scenes
                              .filter((item) => item.value !== 'QUERY_PLANNER')
                              .map((item) => (
                                <Button
                                  key={item.value}
                                  type="link"
                                  size="small"
                                  className={styles.pipelineAdvancedButton}
                                  onClick={() => setCurrentChatModel(String(item.value))}
                                >
                                  {dirtyAppKeys.includes(String(item.value)) ? '● ' : ''}
                                  {item.label}配置
                                </Button>
                              ))}
                          </div>
                        </div>
                      </div>
                    ) : hasDecompositionDependency && decompositionScene && necessityScene ? (
                      <div className={styles.pipelineDependencyFlow}>
                        <div className={styles.pipelineDependencyItem}>
                          {renderChatAppScene(decompositionScene)}
                          <div className={styles.pipelineDependencyAdvanced}>
                            <span>自动执行必要性判断，必要时再拆解</span>
                            <Button
                              type="link"
                              size="small"
                              className={styles.pipelineAdvancedButton}
                              onClick={() => setCurrentChatModel(String(necessityScene.value))}
                            >
                              {dirtyAppKeys.includes(String(necessityScene.value)) ? '● ' : ''}
                              高级配置
                            </Button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className={styles.pipelineStageScenes}>
                        {scenes.map(renderChatAppScene)}
                      </div>
                    )}
                  </section>
                );
              })}
              <div className={styles.pipelineBranches}>
                <div className={styles.pipelineBranchesTitle}>分支与旁路</div>
                {CHAT_APP_BRANCH_GROUPS.map((group) => {
                  const scenes = getChatAppScenes(group.appKeys);
                  if (!scenes.length) {
                    return null;
                  }
                  return (
                    <section className={styles.pipelineBranchGroup} key={group.title}>
                      <div className={styles.pipelineBranchTitle}>{group.title}</div>
                      <div className={styles.pipelineStageDescription}>{group.description}</div>
                      <div className={styles.pipelineStageScenes}>
                        {scenes.map(renderChatAppScene)}
                      </div>
                    </section>
                  );
                })}
                {ungroupedChatApps.length > 0 && (
                  <section className={styles.pipelineBranchGroup}>
                    <div className={styles.pipelineBranchTitle}>其他场景</div>
                    <div className={styles.pipelineStageScenes}>
                      {ungroupedChatApps.map(renderChatAppScene)}
                    </div>
                  </section>
                )}
              </div>
            </div>
            <div className={styles.pipelineEditor}>
              <div className={styles.pipelineEditorHeader}>
                <div className={styles.pipelineEditorTitle}>
                  <Space>
                    <span>
                      {isDecomposeNecessityConfig
                        ? '拆解必要性判定 · 高级配置'
                        : selectedChatApp?.label || '场景配置'}
                    </span>
                    {currentChatModel && dirtyAppKeys.includes(currentChatModel) && (
                      <Tag color="processing">已修改</Tag>
                    )}
                  </Space>
                </div>
                <div className={styles.pipelineStageDescription}>
                  {isDecomposeNecessityConfig
                    ? '必要性判断会随多数据集问题拆解自动执行；此处用于自定义判定提示词。'
                    : selectedChatApp?.description || '选择左侧场景查看并编辑配置'}
                </div>
              </div>
              {modelTypeOptions.map((item) => {
                return (
                  <div
                    key={`setting-${item.value}`}
                    style={{
                      display: currentChatModel === item.value ? 'block' : 'none',
                    }}
                  >
                    {isCorrectorMissingModel(String(item.value)) && (
                      <Alert
                        type="warning"
                        showIcon
                        style={{ marginBottom: 16 }}
                        message="尚未选择应用模型"
                        description="当前修正场景已开启，但未绑定应用模型；运行时将自动安全跳过，请在下方选择应用模型后保存。"
                      />
                    )}
                    {isMemoryReviewMissingModel(String(item.value)) && (
                      <Alert
                        type="warning"
                        showIcon
                        style={{ marginBottom: 16 }}
                        message="尚未选择应用模型"
                        description="「记忆启用评估」已开启，但未绑定应用模型；后台定时评估将自动安全跳过，请在下方选择应用模型后保存。"
                      />
                    )}
                    {item.value === 'SMALL_TALK' && smallTalkDependency.smallTalkEnabled && (
                      <Alert
                        type={smallTalkDependency.hasDependencyIssue ? 'warning' : 'info'}
                        showIcon
                        style={{ marginBottom: 16 }}
                        message={
                          smallTalkDependency.hasDependencyIssue
                            ? '配置尚未就绪'
                            : '闲聊与能力引导已就绪'
                        }
                        description={
                          smallTalkDependency.hasDependencyIssue
                            ? smallTalkDependency.warningText
                            : requiresPlannerForSmallTalk
                            ? '已配置应用模型并开启「意图与问题规划」及拦截开关，非数据查询和助理能力/数据范围咨询将自动进入此分支回复。'
                            : '当前助理未绑定数据集工具，用户对话将直接进入此分支回复。'
                        }
                        action={
                          smallTalkDependency.missingPlanner ||
                          smallTalkDependency.missingIntercept ? (
                            <Space direction="vertical" size={4}>
                              <Button
                                size="small"
                                type="primary"
                                onClick={enablePlannerAndIntercept}
                              >
                                一键开启
                              </Button>
                              <Button
                                size="small"
                                onClick={() => setCurrentChatModel('QUERY_PLANNER')}
                              >
                                前往配置
                              </Button>
                            </Space>
                          ) : undefined
                        }
                      />
                    )}
                    {(item.value === 'INTENT_ANALYSIS' || item.value === 'QUERY_PLANNER') && (
                      <FormItem
                        name={['chatAppConfig', item.value, 'intercept']}
                        label="拦截非数据查询与超范围问题"
                        valuePropName="checked"
                        tooltip="开启后直接拦截非数据查询或超出数据范围的问题；若同时开启「闲聊与能力引导」，非数据查询及能力/数据范围咨询将交由其回复。未设置时按旧意图场景和全局参数回退。"
                      >
                        <Switch />
                      </FormItem>
                    )}
                    {item.value === 'DATA_INTERPRETER' && (
                      <FormItem
                        name={['chatAppConfig', item.value, 'resultCorrectionEnabled']}
                        label="执行结果异常自动修正"
                        getValueProps={(value) => ({
                          value:
                            value === true
                              ? 'ENABLED'
                              : value === false
                              ? 'DISABLED'
                              : 'FOLLOW_GLOBAL',
                        })}
                        getValueFromEvent={(val) =>
                          val === 'ENABLED' ? true : val === 'DISABLED' ? false : null
                        }
                        tooltip="与「系统设置 → 查询执行配置 → 运行模式」三态联动：系统为 OFF 时全局熔断关闭；系统为 AGENT_OPT_IN 时仅此处选「开启」的助理生效（单助理灰度）；系统为 ON 时默认开启，选「关闭」可单独禁用本助理。"
                      >
                        <Select
                          options={[
                            { label: '跟随全局设置（默认）', value: 'FOLLOW_GLOBAL' },
                            { label: '开启（支持单助理灰度）', value: 'ENABLED' },
                            { label: '关闭（禁用本助理自动修正）', value: 'DISABLED' },
                          ]}
                        />
                      </FormItem>
                    )}
                    {item.value === 'QUERY_PLANNER' && (
                      <FormItem
                        label="歧义澄清追问"
                        tooltip="在生成 SQL 前基于召回 Schema 检测多指标/口径/时间/数据集冲突并向用户发起结构化追问。点击右侧前往子场景独立开启并自定义提示词。"
                      >
                        <Space>
                          <Tag
                            color={
                              effectiveChatAppConfig?.QUERY_CLARIFICATION?.enable
                                ? 'processing'
                                : 'default'
                            }
                          >
                            {effectiveChatAppConfig?.QUERY_CLARIFICATION?.enable
                              ? '已开启'
                              : '未开启'}
                          </Tag>
                          <Button
                            type="link"
                            size="small"
                            style={{ padding: 0 }}
                            onClick={() => setCurrentChatModel('QUERY_CLARIFICATION')}
                          >
                            前往配置
                          </Button>
                        </Space>
                      </FormItem>
                    )}
                    {item.value === 'QUERY_CLARIFICATION' && (
                      <FormItem
                        name={['chatAppConfig', item.value, 'enable']}
                        label="启用歧义澄清追问"
                        valuePropName="checked"
                        tooltip="开启后，在生成 SQL 前会基于已召回的 Schema 检测高风险语义歧义（如多指标/维度/时间口径/数据集冲突），并向用户发起选项化追问；模型留空时继承「意图与问题规划」主模型。"
                      >
                        <Switch />
                      </FormItem>
                    )}
                    {(item.value === 'INTENT_ANALYSIS' || item.value === 'QUERY_DECOMPOSE') && (
                      <FormItem
                        name={['chatAppConfig', item.value, 'enable']}
                        label="启用场景 / 高级覆盖"
                        valuePropName="checked"
                      >
                        <Switch />
                      </FormItem>
                    )}
                    {item.value === 'QUERY_DECOMPOSE_NECESSITY' && (
                      <FormItem
                        name={['chatAppConfig', item.value, 'enable']}
                        label="使用自定义判定提示词"
                        valuePropName="checked"
                        tooltip="关闭后仍会执行必要性判断，但使用系统内置提示词。"
                      >
                        <Switch />
                      </FormItem>
                    )}
                    <FormItem
                      name={['chatAppConfig', item.value, 'chatModelId']}
                      label="应用模型"
                      tooltip={item.description}
                    >
                      <Select
                        allowClear={[
                          'INTENT_ANALYSIS',
                          'QUERY_CLARIFICATION',
                          'QUERY_DECOMPOSE',
                          'QUERY_DECOMPOSE_NECESSITY',
                          'SMALL_TALK',
                        ].includes(String(item.value))}
                        placeholder={
                          item.value === 'SMALL_TALK'
                            ? '请选择用于生成回复的应用模型'
                            : [
                                'INTENT_ANALYSIS',
                                'QUERY_CLARIFICATION',
                                'QUERY_DECOMPOSE',
                                'QUERY_DECOMPOSE_NECESSITY',
                              ].includes(String(item.value))
                            ? '留空时继承主规划/拆解模型'
                            : ''
                        }
                        options={llmConfigListOptions}
                      />
                    </FormItem>
                    {item.value === 'S2SQL_PARSER' && (
                      <>
                        <FormItem
                          name={['chatAppConfig', item.value, 'selfConsistencyNumber']}
                          label="self-consistency 执行个数（可选覆盖）"
                          tooltip="留空时继承系统设置的全局默认值；设为大于 1（如 3～5）时，将多次并发生成 S2SQL 并通过多路投票选出最优结果，Token 消耗约为设定值的对应倍数。"
                        >
                          <InputNumber
                            min={1}
                            max={10}
                            step={1}
                            precision={0}
                            style={{ width: '100%' }}
                            placeholder="留空则继承系统设置的全局默认值"
                          />
                        </FormItem>
                        {Number(watchedChatAppConfig?.[item.value]?.selfConsistencyNumber) > 1 && (
                          <div
                            style={{
                              marginTop: -12,
                              marginBottom: 16,
                              padding: '8px 12px',
                              borderRadius: 6,
                              backgroundColor: '#fffbeb',
                              border: '1px solid #fde68a',
                              color: '#92400e',
                              fontSize: 12,
                              lineHeight: '20px',
                            }}
                          >
                            已为当前助理开启{' '}
                            {Number(watchedChatAppConfig?.[item.value]?.selfConsistencyNumber)}{' '}
                            路投票选优：多路投票需依赖采样差异，若缺少多样 few-shot 样例且
                            Temperature 为 0，多次输出可能一致，建议将下方 Temperature 设为
                            0.2～0.5；同时 Token 消耗约为设定值的{' '}
                            {Number(watchedChatAppConfig?.[item.value]?.selfConsistencyNumber)} 倍。
                          </div>
                        )}
                        <FormItem
                          name={['chatAppConfig', item.value, 'temperature']}
                          label="Temperature（可选覆盖）"
                          tooltip="留空时继承所选大模型连接的默认 Temperature；开启多路 self-consistency（> 1）且缺少多样 few-shot 样例时，建议在此单独设为 0.2～0.5，不影响其他步骤。"
                        >
                          <InputNumber
                            min={0}
                            max={1}
                            step={0.1}
                            precision={2}
                            style={{ width: '100%' }}
                            placeholder="留空则继承所选大模型的默认 Temperature"
                          />
                        </FormItem>
                      </>
                    )}
                    {item.value !== 'QUERY_PLANNER' &&
                      (() => {
                        const currentPromptValue =
                          watchedChatAppConfig?.[item.value]?.prompt ?? '';
                        const sysDefaultPrompt = systemDefaultPrompts[item.value] || '';
                        const isFollowingSystem =
                          !currentPromptValue.trim() ||
                          (Boolean(sysDefaultPrompt) && currentPromptValue === sysDefaultPrompt);
                        const setPromptValue = (nextPrompt: string) => {
                          const curItem = form.getFieldValue(['chatAppConfig', item.value]) || {};
                          form.setFieldsValue({
                            chatAppConfig: {
                              [item.value]: {
                                ...curItem,
                                prompt: nextPrompt,
                              },
                            },
                          });
                        };
                        return (
                          <FormItem>
                            <div className={styles.promptToolbar}>
                              <Space size={6} align="center">
                                <span className={styles.promptLabel}>提示词模板</span>
                                <Tooltip
                                  overlayInnerStyle={{ width: 400 }}
                                  title={
                                    <>
                                      {getPromptVariableTips(String(item.value)).map((tip) => (
                                        <div key={tip}>{tip}</div>
                                      ))}
                                    </>
                                  }
                                >
                                  <QuestionCircleOutlined className={styles.promptHelpIcon} />
                                </Tooltip>
                                <Tag
                                  color={isFollowingSystem ? 'green' : 'blue'}
                                  style={{ marginRight: 0 }}
                                >
                                  {isFollowingSystem ? '跟随系统默认' : '已自定义覆盖'}
                                </Tag>
                              </Space>
                              {currentPromptValue.trim() ? (
                                <Button
                                  size="small"
                                  icon={<UndoOutlined />}
                                  onClick={() => setPromptValue('')}
                                >
                                  恢复跟随系统默认
                                </Button>
                              ) : (
                                sysDefaultPrompt && (
                                  <Button
                                    size="small"
                                    icon={<EditOutlined />}
                                    onClick={() => setPromptValue(sysDefaultPrompt)}
                                  >
                                    载入系统模板并自定义
                                  </Button>
                                )
                              )}
                            </div>
                            <FormItem name={['chatAppConfig', item.value, 'prompt']} noStyle>
                              <Input.TextArea
                                style={{ minHeight: 600 }}
                                placeholder="留空即跟随系统默认模板（随提示词语言套件与外部 .md 热重载自动生效）；如需为当前助理单独定制，请直接输入或点击上方「载入系统模板并自定义」。"
                              />
                            </FormItem>
                          </FormItem>
                        );
                      })()}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ),
    },
    {
      label: (
        <Space size={4}>
          <span>工具配置</span>
          {isToolsDirty && <Badge status="processing" />}
        </Space>
      ),
      key: 'tools',
      children: (
        <ToolsSection
          currentAgent={editAgent}
          tools={tools}
          createModalOpen={createToolModalOpen}
          onCloseCreateModal={() => setCreateToolModalOpen(false)}
          onToolsChange={setTools}
        />
      ),
    },
    {
      label: '记忆管理',
      key: 'memory',
      children: <MemorySection agentId={editAgent?.id} />,
    },
    {
      label: '权限管理',
      key: 'permissonSetting',
      children: (
        <PermissionSection
          currentAgent={editAgent}
          onSaveAgent={onSaveAgent}
          onRefreshAgent={onRefreshAgent}
        />
      ),
    },
  ];

  const showUnifiedVersionBar =
    Boolean(editAgent?.id) && activeKey !== 'memory' && activeKey !== 'permissonSetting';
  const showCandidateAction =
    showUnifiedVersionBar &&
    (activeKey === 'modelConfig' || activeKey === 'tools' || versionedDirtyCount > 0);

  const versionSelectOptions = agentVersions.map((v) => ({
    label: `v${v.version}${v.status === 'active' ? ' (生效中)' : ''}${
      v.remark ? ` · ${v.remark}` : ''
    }`,
    value: v.version,
  }));

  return (
    <Form
      {...layout}
      form={form}
      initialValues={formData}
      onValuesChange={(value, values) => {
        setFormData(values);
      }}
      className={globalStyles.supersonicForm}
    >
      <Tabs
        tabBarExtraContent={
          <Space size={8} wrap>
            {activeKey === 'tools' && (
              <Button
                onClick={() => {
                  setCreateToolModalOpen(true);
                }}
              >
                <PlusOutlined /> 新增工具
              </Button>
            )}
            {!editAgent?.id && activeKey !== 'memory' && activeKey !== 'permissonSetting' && (
              <Button
                type="primary"
                loading={saveAction === 'create'}
                onClick={() => handleSave(true)}
              >
                保 存
              </Button>
            )}
            {showUnifiedVersionBar && (
              <div className={styles.unifiedVersionBar}>
                {showCandidateAction && (
                  <Input
                    size="small"
                    className={styles.versionRemarkInput}
                    placeholder="实验备注（可选，如 模型B+SC3）"
                    maxLength={200}
                    value={versionRemark}
                    onChange={(e) => setVersionRemark(e.target.value)}
                  />
                )}
                {showCandidateAction && (
                  <Tooltip title="生成不可变候选快照供批量自动化评测对比，不影响当前线上生效版本">
                    <Button
                      size="small"
                      icon={<SaveOutlined />}
                      loading={saveAction === 'snapshot'}
                      disabled={Boolean(saveAction)}
                      onClick={() => handleSave(false)}
                    >
                      存为候选版本
                    </Button>
                  </Tooltip>
                )}
                <Button
                  size="small"
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  loading={saveAction === 'activate' || saveAction === 'basic'}
                  disabled={Boolean(saveAction)}
                  onClick={() => handleSave(true)}
                >
                  {activeKey === 'basic' && versionedDirtyCount === 0
                    ? '保存基本信息'
                    : versionedDirtyCount > 0
                    ? `保存并生效 (${versionedDirtyCount})`
                    : '保存并生效'}
                </Button>
                <Button
                  size="small"
                  icon={<HistoryOutlined />}
                  disabled={Boolean(saveAction)}
                  onClick={handleOpenVersionDrawer}
                >
                  版本管理：{activeAgentVersion ? `v${activeAgentVersion}` : '未初始化'}
                </Button>
              </div>
            )}
          </Space>
        }
        defaultActiveKey="basic"
        activeKey={activeKey}
        onChange={(key) => {
          setActiveKey(key);
        }}
        items={formTabList}
      />

      <Drawer
        title="助理配置版本管理与对比"
        width={820}
        open={versionHistoryVisible}
        onClose={() => setVersionHistoryVisible(false)}
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            message={
              <Space>
                <span>
                  当前线上生效版本：
                  <strong>{activeAgentVersion ? `v${activeAgentVersion}` : '暂无'}</strong>
                </span>
                <span>·</span>
                <span>共 {agentVersions.length} 个不可变整包版本（评测接口可传 agentVersion 指定任意版本执行）</span>
              </Space>
            }
          />

          <div className={styles.versionList}>
            {agentVersions.length === 0 ? (
              <Empty description="暂无版本记录" />
            ) : (
              agentVersions.map((version) => {
                const isActive = version.status === 'active';
                return (
                  <div
                    key={version.version}
                    className={`${styles.versionRow} ${isActive ? styles.versionRowActive : ''}`}
                  >
                    <div className={styles.versionRowMain}>
                      <Space size={8} wrap>
                        <strong className={styles.versionNumber}>v{version.version}</strong>
                        <Tag color={isActive ? 'green' : 'default'}>
                          {isActive ? '生效中' : '候选快照'}
                        </Tag>
                        {version.remark && (
                          <span className={styles.versionRemarkText}>{version.remark}</span>
                        )}
                      </Space>
                      <div className={styles.versionRowMeta}>
                        <span>{version.createdBy || 'system'}</span>
                        <span>·</span>
                        <span>{version.createdAt}</span>
                      </div>
                    </div>
                    <Space size={4}>
                      {!isActive && activeAgentVersion && (
                        <Button
                          type="link"
                          size="small"
                          icon={<DiffOutlined />}
                          onClick={() => {
                            setDiffBaseVersion(activeAgentVersion);
                            setDiffTargetVersion(version.version);
                            loadDiff(activeAgentVersion, version.version);
                          }}
                        >
                          与生效版对比
                        </Button>
                      )}
                      <Button
                        type="link"
                        size="small"
                        onClick={() => handleLoadVersionIntoEditor(version.version)}
                      >
                        载入编辑
                      </Button>
                      {!isActive && (
                        <Button
                          type="primary"
                          ghost
                          size="small"
                          loading={activatingVersion === version.version}
                          onClick={() => {
                            Modal.confirm({
                              title: `将 v${version.version} 设为当前生效版本？`,
                              content:
                                '整套工具与问答流水线配置将原子切换为该版本并立即对线上生效。',
                              okText: '确认切换',
                              cancelText: '取消',
                              onOk: () => handleActivateVersion(version.version),
                            });
                          }}
                        >
                          设为当前生效
                        </Button>
                      )}
                    </Space>
                  </div>
                );
              })
            )}
          </div>

          {agentVersions.length >= 2 && (
            <Card
              size="small"
              title={
                <Space>
                  <DiffOutlined />
                  <span>版本结构化差异对比</span>
                </Space>
              }
              extra={
                <Space size={8}>
                  <span>基准：</span>
                  <Select
                    size="small"
                    style={{ width: 200 }}
                    value={diffBaseVersion}
                    options={versionSelectOptions}
                    onChange={(val) => {
                      setDiffBaseVersion(val);
                      loadDiff(val, diffTargetVersion);
                    }}
                  />
                  <span>对比：</span>
                  <Select
                    size="small"
                    style={{ width: 200 }}
                    value={diffTargetVersion}
                    options={versionSelectOptions}
                    onChange={(val) => {
                      setDiffTargetVersion(val);
                      loadDiff(diffBaseVersion, val);
                    }}
                  />
                </Space>
              }
              loading={diffLoading}
            >
              {!versionDiff ? (
                <Empty description="请选择两个版本进行对比" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              ) : !versionDiff.hasChanges ? (
                <Alert type="success" showIcon message="两个版本的输出配置完全一致" />
              ) : (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  {versionDiff.promptProfileDiff && (
                    <Card size="small" type="inner" title="提示词语言套件">
                      <Space>
                        <Tag>{formatDiffValue('promptProfile', versionDiff.promptProfileDiff.before)}</Tag>
                        <span>→</span>
                        <Tag color="blue">
                          {formatDiffValue('promptProfile', versionDiff.promptProfileDiff.after)}
                        </Tag>
                      </Space>
                    </Card>
                  )}

                  {versionDiff.toolConfigDiff && (
                    <Card size="small" type="inner" title="工具配置变更">
                      <Descriptions size="small" column={1} bordered>
                        <Descriptions.Item label={`v${versionDiff.baseVersion}`}>
                          <pre className={styles.diffPre}>
                            {JSON.stringify(versionDiff.toolConfigDiff.before, null, 2)}
                          </pre>
                        </Descriptions.Item>
                        <Descriptions.Item label={`v${versionDiff.targetVersion}`}>
                          <pre className={styles.diffPre}>
                            {JSON.stringify(versionDiff.toolConfigDiff.after, null, 2)}
                          </pre>
                        </Descriptions.Item>
                      </Descriptions>
                    </Card>
                  )}

                  {Object.entries(versionDiff.chatAppDiffs || {}).map(([appKey, fields]) => (
                    <Card
                      key={appKey}
                      size="small"
                      type="inner"
                      title={getSceneLabel(appKey)}
                    >
                      <Descriptions size="small" column={1} bordered>
                        {Object.entries(fields).map(([fieldName, change]) => (
                          <Descriptions.Item
                            key={fieldName}
                            label={FIELD_LABELS[fieldName] || fieldName}
                          >
                            {fieldName === 'prompt' ? (
                              <div className={styles.promptDiffGrid}>
                                <div>
                                  <div className={styles.promptDiffHeader}>
                                    v{versionDiff.baseVersion}
                                  </div>
                                  <pre className={styles.diffPre}>
                                    {formatDiffValue('prompt', change.before)}
                                  </pre>
                                </div>
                                <div>
                                  <div className={styles.promptDiffHeader}>
                                    v{versionDiff.targetVersion}
                                  </div>
                                  <pre className={styles.diffPre}>
                                    {formatDiffValue('prompt', change.after)}
                                  </pre>
                                </div>
                              </div>
                            ) : (
                              <Space wrap>
                                <Tag>{formatDiffValue(fieldName, change.before)}</Tag>
                                <span>→</span>
                                <Tag color="blue">{formatDiffValue(fieldName, change.after)}</Tag>
                              </Space>
                            )}
                          </Descriptions.Item>
                        ))}
                      </Descriptions>
                    </Card>
                  ))}
                </Space>
              )}
            </Card>
          )}
        </Space>
      </Drawer>
    </Form>
  );
};

export default AgentForm;
