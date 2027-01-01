// 助理详情页(切片 p3-1/p3-2/p3-3):五页签壳 + 基本信息页签(非版本化字段,右侧 ⓁⓀ 收口卡)
// + 问答配置页签(版本化整包:流水线/场景编辑/批量模型/依赖提示)+ 工具配置页签(ⓃⓄ 行内编辑,
// dirty 并入整包版本管道,签字点 2)+ 记忆管理页签(服务端分页+行编辑,无版本条)+ 权限管理页签
// (显式保存修正旧版自动保存缺陷,签字点 4)+ 版本条(存候选/保存并生效/版本管理抽屉,按页签显隐:
// basic/qa/tools 显示、memory/perm 隐藏)+ 并发乐观检查 + 非 admin 只读降级。
// promptProfile 转正为可编辑下拉:版本化字段,随整包版本保存,不进非版本化保存体。
// 新建态 qa/工具页签可编辑,POST 路径携带草稿(buildCreateAgentPayload);记忆/权限页签新建态禁用。
// 「对话测试」不渲染(P6 前);Mockup「待发布草稿/发布新版本」不实现(签字点 1:草稿不存在)。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { t, type MessageKey } from '../../shared/i18n';
import { ApiError } from '../../shared/api/client';
import { HelpPopover } from '../../shared/ui/help-popover';
import { Modal } from '../../shared/ui/modal';
import { useUnsavedGuard } from '../../shared/ui/use-unsaved-guard';
import { reportAction } from '../telemetry/telemetry';
import {
  buildCreateAgentPayload,
  buildNonVersionedPayload,
  emptyBasicFields,
  isBasicDirty,
  toBasicFields,
} from './basic-dirty';
import type { BasicFields } from './basic-dirty';
import { AGENT_STATUS_DISABLED, AGENT_STATUS_ENABLED } from './constants';
import {
  buildPermPayload,
  buildPermSummary,
  canEditAgent,
  isPermDirty,
  toPermDraft,
} from './permission';
import type { PermDraft } from './permission';
import { newToolId, parseTools, toolsEqual } from './tools-logic';
import type { ToolDraft } from './tools-logic';
import type { ToolPatch } from './agent-tools-tab';
import { AgentToolsTab } from './agent-tools-tab';
import { AgentMemoryTab } from './agent-memory-tab';
import { AgentPermissionTab } from './agent-permission-tab';
import { AgentPreviewCard } from './agent-preview-card';
import { AgentChatTestModal } from './agent-chat-test-modal';
import {
  createAgent,
  createAgentVersion,
  getDomainDataSetTree,
  getLlmOptions,
  getAgentList,
  getCurrentUser,
  getModelAppList,
  getOrganizationTree,
  getPluginList,
  getToolTypes,
  getUserList,
  listAgentVersions,
  updateAgentNonVersionedFields,
} from './api';
import type { Agent } from './api';
import { AgentQaTab } from './agent-qa-tab';
import type { QaScenario } from './agent-qa-tab';
import { AgentVersionDrawer } from './agent-version-drawer';
import { buildPlannerPreset } from './qa-dependency';
import { DEFAULT_CHAT_APP_LABELS } from './qa-pipeline';
import {
  buildCreateVersionPayload,
  buildQaDraft,
  computeQaDirty,
  emptyQaDraft,
  resolveCreateVersionOutcome,
  snapshotToQaDraft,
} from './version-logic';
import type { ChatAppDraft, CreateVersionOutcome, QaDraft } from './version-logic';

const TAB_KEYS = ['basic', 'qa', 'tools', 'memory', 'perm'] as const;
type TabKey = (typeof TAB_KEYS)[number];
const TAB_LABEL: Record<TabKey, MessageKey> = {
  basic: 'agent.tab.basic',
  qa: 'agent.tab.qa',
  tools: 'agent.tab.tools',
  memory: 'agent.tab.memory',
  perm: 'agent.tab.perm',
};

/** createVersion 结果分支 → 提示文案(四分支归一,version-logic 同源)。 */
const SAVE_OUTCOME_KEY: Record<CreateVersionOutcome, MessageKey> = {
  'saved-activated': 'agent.qa.save.savedActivated',
  'same-as-current': 'agent.qa.save.sameAsCurrent',
  'reuse-historical': 'agent.qa.save.reuseHistorical',
  'saved-candidate': 'agent.qa.save.savedCandidate',
  'reuse-candidate': 'agent.qa.save.reuseCandidate',
};

/** 提示词语言套件选项(值与后端 promptProfile 枚举一致;''=跟随系统全局)。 */
const PROMPT_PROFILE_OPTIONS: Array<{ value: string; labelKey: MessageKey }> = [
  { value: '', labelKey: 'agent.editor.promptProfile.follow' },
  { value: 'auto', labelKey: 'agent.editor.promptProfile.auto' },
  { value: 'zh-cn', labelKey: 'agent.editor.promptProfile.zh' },
  { value: 'en-us', labelKey: 'agent.editor.promptProfile.en' },
];

export function AgentDetailPage() {
  const params = useParams();
  const navigate = useNavigate();
  const message = useMessage();
  const queryClient = useQueryClient();
  const isCreate = params.agentId === 'new';
  const agentId = isCreate ? undefined : Number(params.agentId);
  const invalid = !isCreate && (!Number.isInteger(agentId) || agentId! <= 0);

  const [activeTab, setActiveTab] = useState<TabKey>('basic');
  const [baseline, setBaseline] = useState<BasicFields | null>(null);
  const [form, setForm] = useState<BasicFields | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  /** 详情头部启停中的行(防重复提交)。 */
  const [toggling, setToggling] = useState(false);

  // ---- 问答配置版本化状态(p3-2;详情页持有,qa 页签/抽屉为受控视图)----
  const [qaDraft, setQaDraft] = useState<QaDraft | null>(null);
  const [qaBaseline, setQaBaseline] = useState<QaDraft | null>(null);
  /** 载入版本前的草稿/基线(「撤销」回退锚点,同步涵盖问答与工具草稿)。 */
  const [qaUndo, setQaUndo] = useState<{
    draft: QaDraft;
    baseline: QaDraft;
    toolsDraft: ToolDraft[] | null;
    toolsBaseline: ToolDraft[] | null;
  } | null>(null);
  /** 本地基线生效版本(并发检查对照;自身保存/激活后推进)。 */
  const [baselineActiveVersion, setBaselineActiveVersion] = useState<number | undefined>(undefined);
  const [loadedFromVersion, setLoadedFromVersion] = useState<number | undefined>(undefined);
  const [remark, setRemark] = useState('');
  const [qaSaving, setQaSaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** 并发冲突弹窗:记录服务端最新生效版本(非空即弹)。 */
  const [conflictActive, setConflictActive] = useState<number | null>(null);

  // ---- 工具配置版本化状态(p3-3;与 qa 同管道:草稿/基线/选中卡)----
  const [toolsDraft, setToolsDraft] = useState<ToolDraft[] | null>(null);
  const [toolsBaseline, setToolsBaseline] = useState<ToolDraft[] | null>(null);
  const [selectedToolId, setSelectedToolId] = useState<string | null>(null);
  // ---- 权限页签状态(p3-3;显式保存,签字点 4)----
  const [permDraft, setPermDraft] = useState<PermDraft | null>(null);
  const [permBaseline, setPermBaseline] = useState<PermDraft | null>(null);
  const [permSaving, setPermSaving] = useState(false);
  // ---- 对话测试模态(P6-1;仅编辑态既有助理开放)----
  const [chatTestOpen, setChatTestOpen] = useState(false);

  const listQuery = useQuery({
    queryKey: ['agent', 'list'],
    queryFn: getAgentList,
    enabled: !isCreate && !invalid,
  });
  const userQuery = useQuery({ queryKey: ['agent', 'currentUser'], queryFn: getCurrentUser });
  const modelAppListQuery = useQuery({
    queryKey: ['agent', 'modelAppList'],
    queryFn: getModelAppList,
    enabled: !invalid,
  });
  const llmQuery = useQuery({
    queryKey: ['agent', 'llmOptions'],
    queryFn: getLlmOptions,
    enabled: !invalid,
  });
  // p3-3 数据源:工具三源 + 权限两选择器(均为只读契约数据,UI 不硬编码类型键)
  const toolTypesQuery = useQuery({
    queryKey: ['agent', 'toolTypes'],
    queryFn: getToolTypes,
    enabled: !invalid,
  });
  const dataSetTreeQuery = useQuery({
    queryKey: ['agent', 'dataSetTree'],
    queryFn: getDomainDataSetTree,
    enabled: !invalid,
  });
  const pluginQuery = useQuery({
    queryKey: ['agent', 'plugins'],
    // p3-4:getPluginList 带 filter 参数,此处显式空参避免 QueryFunctionContext 误入筛选体
    queryFn: () => getPluginList(),
    enabled: !invalid,
  });
  const usersQuery = useQuery({
    queryKey: ['agent', 'users'],
    queryFn: getUserList,
    enabled: !invalid,
  });
  const orgTreeQuery = useQuery({
    queryKey: ['agent', 'orgTree'],
    queryFn: getOrganizationTree,
    enabled: !invalid,
  });
  const agent = useMemo<Agent | undefined>(
    () => listQuery.data?.find((row) => row.id === agentId),
    [listQuery.data, agentId],
  );
  const editable = isCreate || (agent ? canEditAgent(agent, userQuery.data) : false);
  // 版本五接口后端校验助理级管理权(superAdmin/createdBy/admins/adminOrgs),不要求全局 isAdmin===1;
  // 若后端仍返回 403 则自动只读降级。
  const canTryVersion = editable && !isCreate;

  const versionsQuery = useQuery({
    queryKey: ['agent', 'versions', agentId],
    queryFn: () => listAgentVersions(agentId!),
    enabled: canTryVersion && agentId !== undefined,
  });
  const versionForbidden =
    versionsQuery.error instanceof ApiError && versionsQuery.error.code === 403;
  const versionEditable = canTryVersion && !versionForbidden;

  // 仅在助理切换/首载/进入新建态时重置表单;保存后的列表 refetch 不打断编辑
  const agentKey = isCreate ? 'new' : (agentId ?? null);
  useEffect(() => {
    if (isCreate) {
      const empty = emptyBasicFields();
      setBaseline(empty);
      setForm(empty);
      return;
    }
    const fresh = listQuery.data?.find((row) => row.id === agentId);
    if (!fresh) {
      return;
    }
    const fields = toBasicFields(fresh);
    setBaseline(fields);
    setForm(fields);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 依赖刻意收窄到助理标识,refetch 不重置表单
  }, [isCreate, agentKey, listQuery.isSuccess]);

  // qa 草稿初始化:编辑态=模板∪现配置;新建态=模板键集+prompt 置空(红线)。
  // 依赖刻意收窄:仅助理切换/模板首载时重置,后续 refetch/编辑不重置
  useEffect(() => {
    setBaselineActiveVersion(undefined);
    setQaUndo(null);
    setLoadedFromVersion(undefined);
    setRemark('');
    if (!modelAppListQuery.isSuccess) {
      return;
    }
    const modelAppList = modelAppListQuery.data ?? {};
    if (isCreate) {
      const empty = emptyQaDraft(modelAppList);
      setQaBaseline(empty);
      setQaDraft(empty);
      return;
    }
    const fresh = listQuery.data?.find((row) => row.id === agentId);
    if (!fresh) {
      return;
    }
    const draft = buildQaDraft(fresh, modelAppList);
    setQaBaseline(draft);
    setQaDraft(draft);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 同上,收窄到助理标识与模板就绪
  }, [isCreate, agentKey, listQuery.isSuccess, modelAppListQuery.isSuccess]);

  // 工具/权限草稿初始化(p3-3):编辑态=解析 agent.toolConfig/toPermDraft;新建态=空草稿
  // (工具页签新建态可编辑,POST 时并入;权限新建态页签禁用,POST 固定 isOpen=0)。
  // 依赖刻意收窄:仅助理切换/首载时重置,后续 refetch/编辑不重置
  useEffect(() => {
    setSelectedToolId(null);
    if (isCreate) {
      setToolsBaseline([]);
      setToolsDraft([]);
      return;
    }
    const fresh = listQuery.data?.find((row) => row.id === agentId);
    if (!fresh) {
      return;
    }
    const tools = parseTools(fresh.toolConfig);
    setSelectedToolId(tools[0]?.id ?? null);
    const perm = toPermDraft(fresh);
    setToolsBaseline(tools);
    setToolsDraft(tools);
    setPermBaseline(perm);
    setPermDraft(perm);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 同上,收窄到助理标识
  }, [isCreate, agentKey, listQuery.isSuccess]);

  // 本地基线生效版本:版本列表首载时快照一次(prev ?? active,自身激活后手动推进)
  useEffect(() => {
    const active = versionsQuery.data?.find((row) => row.status === 'active')?.version;
    if (active !== undefined) {
      setBaselineActiveVersion((prev) => (prev === undefined ? active : prev));
    }
  }, [versionsQuery.data]);

  const dirty = Boolean(form && baseline && isBasicDirty(baseline, form));
  const qaDirty = useMemo(
    () => (qaDraft && qaBaseline ? computeQaDirty(qaBaseline, qaDraft) : null),
    [qaDraft, qaBaseline],
  );
  const toolsDirty = useMemo(
    () => Boolean(toolsDraft && toolsBaseline && !toolsEqual(toolsBaseline, toolsDraft)),
    [toolsDraft, toolsBaseline],
  );
  const permDirty = useMemo(
    () => Boolean(permDraft && permBaseline && isPermDirty(permBaseline, permDraft)),
    [permDraft, permBaseline],
  );
  /** 版本化未保存计数(qa 场景数 + 工具并 1;签字点 2:工具并入整包版本管道)。 */
  const versionedDirtyCount = (qaDirty?.count ?? 0) + (toolsDirty ? 1 : 0);
  const anyDirty = dirty || versionedDirtyCount > 0 || permDirty;
  const unsaved = useUnsavedGuard(anyDirty);

  const patchForm = (patch: Partial<BasicFields>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const scenarios = useMemo<QaScenario[]>(() => {
    if (!qaDraft) {
      return [];
    }
    const templates = modelAppListQuery.data ?? {};
    return Object.keys(qaDraft.chatAppConfig).map((appKey) => ({
      appKey,
      label: templates[appKey]?.name ?? DEFAULT_CHAT_APP_LABELS[appKey] ?? appKey,
      description: templates[appKey]?.description ?? '',
      defaultPrompt: templates[appKey]?.prompt ?? '',
    }));
  }, [qaDraft, modelAppListQuery.data]);

  const patchQaApp = (appKey: string, patch: Partial<ChatAppDraft>) => {
    setQaDraft((prev) =>
      prev && prev.chatAppConfig[appKey]
        ? {
            ...prev,
            chatAppConfig: {
              ...prev.chatAppConfig,
              [appKey]: { ...prev.chatAppConfig[appKey]!, ...patch },
            },
          }
        : prev,
    );
  };

  /** 工具草稿补丁(p3-3;类型切换时组件已随补丁重置另一类型专属字段)。 */
  const patchTools = (id: string, patch: ToolPatch) => {
    setToolsDraft((prev) =>
      prev
        ? prev.map((tool) =>
            tool.id === id && !('unknown' in tool) ? ({ ...tool, ...patch } as ToolDraft) : tool,
          )
        : prev,
    );
  };

  /** 权限显式保存(签字点 4:修正旧版 onValuesChange 自动保存;保存体恰六键,空数组显式传)。 */
  const onSavePerm = async () => {
    if (!agent?.id || !permDraft || permSaving) {
      return;
    }
    setPermSaving(true);
    const start = Date.now();
    try {
      const ok = await updateAgentNonVersionedFields(
        buildPermPayload(agent.id, permDraft) as Partial<Agent>,
      );
      if (!ok) {
        throw new Error(t('agent.perm.save.fail'));
      }
      reportAction('agent.perm_save', 'success', Date.now() - start);
      void message.success(t('agent.perm.save.success'));
      setPermBaseline(permDraft);
      await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
    } catch (error) {
      reportAction('agent.perm_save', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.perm.save.fail'));
    } finally {
      setPermSaving(false);
    }
  };

  const onBatchApply = (modelId: number, scope: 'enabled' | 'all') => {
    setQaDraft((prev) => {
      if (!prev) {
        return prev;
      }
      const next: Record<string, ChatAppDraft> = {};
      for (const [key, app] of Object.entries(prev.chatAppConfig)) {
        next[key] = scope === 'all' || app.enable ? { ...app, chatModelId: modelId } : app;
      }
      return { ...prev, chatAppConfig: next };
    });
  };

  const onPlannerPreset = () => {
    setQaDraft((prev) =>
      prev
        ? {
            ...prev,
            chatAppConfig: buildPlannerPreset(prev.chatAppConfig, llmQuery.data?.[0]?.id ?? null),
          }
        : prev,
    );
  };

  const onResetVersioned = () => {
    if (qaUndo) {
      setQaDraft(qaUndo.draft);
      setQaBaseline(qaUndo.baseline);
      if (qaUndo.toolsDraft !== null) {
        setToolsDraft(qaUndo.toolsDraft);
      }
      if (qaUndo.toolsBaseline !== null) {
        setToolsBaseline(qaUndo.toolsBaseline);
      }
      setQaUndo(null);
      setLoadedFromVersion(undefined);
      return;
    }
    if (qaBaseline) {
      setQaDraft(qaBaseline);
    }
    if (toolsBaseline) {
      setToolsDraft(toolsBaseline);
    }
  };

  /** 版本快照回填编辑器(载入编辑/激活后);qa 与工具(p3-3)草稿/基线同步重置。 */
  const refillFromSnapshot = (snapshot: { promptProfile?: string; chatAppConfig?: Record<string, unknown>; toolConfig?: string }, version: number, keepLoadedMark: boolean) => {
    const modelAppList = modelAppListQuery.data ?? {};
    const draft = snapshotToQaDraft(snapshot, modelAppList);
    setQaUndo((prev) =>
      prev ??
      (qaDraft && qaBaseline
        ? { draft: qaDraft, baseline: qaBaseline, toolsDraft, toolsBaseline }
        : null),
    );
    setQaDraft(draft);
    setQaBaseline(draft);
    const tools = parseTools(snapshot.toolConfig);
    setToolsDraft(tools);
    setToolsBaseline(tools);
    setLoadedFromVersion(keepLoadedMark ? version : undefined);
  };

  const onBack = () => {
    if (anyDirty) {
      setLeaveOpen(true);
      return;
    }
    navigate('/agent');
  };

  const onToggleStatus = async (next: boolean) => {
    if (!agent?.id || toggling) {
      return;
    }
    setToggling(true);
    const start = Date.now();
    try {
      const ok = await updateAgentNonVersionedFields({
        id: agent.id,
        status: next ? AGENT_STATUS_ENABLED : AGENT_STATUS_DISABLED,
      });
      if (!ok) {
        throw new Error(t('agent.toggle.fail'));
      }
      reportAction('agent.toggle', 'success', Date.now() - start);
      await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
    } catch (error) {
      reportAction('agent.toggle', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.toggle.fail'));
    } finally {
      setToggling(false);
    }
  };

  /** 非版本化字段保存(版本条保存并生效的前置步骤;基本信息页签保存共用)。 */
  const saveBasic = async (current: BasicFields, start: number): Promise<void> => {
    if (!agent?.id) {
      throw new Error(t('agent.save.fail'));
    }
    const ok = await updateAgentNonVersionedFields(buildNonVersionedPayload(agent.id, agent, current));
    if (!ok) {
      throw new Error(t('agent.save.fail'));
    }
    reportAction('agent.save', 'success', Date.now() - start);
    setBaseline(current);
    await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
  };

  const onSave = async () => {
    if (!form || saving) {
      return;
    }
    if (!form.name.trim()) {
      void message.warning(t('agent.name.required'));
      return;
    }
    setSaving(true);
    const start = Date.now();
    try {
      if (isCreate) {
        // 新建:先取场景模板(getModelAppList)合并再 POST;qa/工具页签有改动时携带草稿
        const modelAppList = await queryClient.fetchQuery({
          queryKey: ['agent', 'modelAppList'],
          queryFn: getModelAppList,
        });
        const withQaDraft = qaDraft && qaBaseline && (qaDirty?.count ?? 0) > 0 ? qaDraft : undefined;
        const withTools = toolsDraft && toolsBaseline && !toolsEqual(toolsBaseline, toolsDraft) ? toolsDraft : undefined;
        const created = await createAgent(buildCreateAgentPayload(form, modelAppList, withQaDraft ?? undefined, withTools));
        if (created.id === undefined) {
          throw new Error(t('agent.create.fail'));
        }
        reportAction('agent.create', 'success', Date.now() - start);
        void message.success(t('agent.create.success', { version: created.configVersion ?? 1 }));
        await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
        unsaved.bypass();
        navigate(`/agent/${created.id}`, { replace: true });
      } else {
        await saveBasic(form, start);
        void message.success(t('agent.save.success'));
      }
    } catch (error) {
      reportAction(isCreate ? 'agent.create' : 'agent.save', 'fail', Date.now() - start);
      void message.error(
        error instanceof Error ? error.message : t(isCreate ? 'agent.create.fail' : 'agent.save.fail'),
      );
    } finally {
      setSaving(false);
    }
  };

  /**
   * 整包版本保存(存候选/保存并生效;签字点 2 并发检查):
   * 基本信息有改动先保存非版本化字段 → activate 时 refetch 版本列表,生效版本被推进则
   * 弹确认(基于最新覆盖保存/取消)→ POST versions → 四分支提示 → 草稿转为基线。
   */
  const onSaveQa = async (activate: boolean, skipConflictCheck = false) => {
    if (!agent?.id || !form || !qaDraft || qaSaving || saving) {
      return;
    }
    setQaSaving(true);
    const start = Date.now();
    try {
      if (dirty) {
        await saveBasic(form, start);
      }
      let prevActive = baselineActiveVersion;
      if (activate && !skipConflictCheck) {
        // 并发检查必须真打网络:全局 staleTime=30s 会让 fetchQuery 吐缓存,漏检他人推进的生效版本
        const versions = await queryClient.fetchQuery({
          queryKey: ['agent', 'versions', agent.id],
          queryFn: () => listAgentVersions(agent.id!),
          staleTime: 0,
        });
        const latest = versions.find((row) => row.status === 'active')?.version;
        if (latest !== undefined && baselineActiveVersion !== undefined && latest !== baselineActiveVersion) {
          setConflictActive(latest);
          return;
        }
        prevActive = latest;
      }
      const payload = buildCreateVersionPayload(agent.id, agent, qaDraft, {
        remark: remark.trim() ? remark.trim() : undefined,
        activate,
        // 工具 dirty 时以草稿经白名单序列化入体;否则透传 agent.toolConfig(不动未知历史类型)
        toolsDraft: toolsDraft && toolsDirty ? toolsDraft : undefined,
      });
      const created = await createAgentVersion(payload);
      const outcome = resolveCreateVersionOutcome(created.created, activate, created.version ?? 0, prevActive);
      reportAction('agent.qa_save', 'success', Date.now() - start);
      void message.success(t(SAVE_OUTCOME_KEY[outcome], { version: created.version ?? 0 }));
      setQaBaseline(qaDraft);
      if (toolsDraft) {
        setToolsBaseline(toolsDraft);
      }
      setQaUndo(null);
      setLoadedFromVersion(undefined);
      setRemark('');
      if (activate) {
        setBaselineActiveVersion(created.version ?? prevActive);
      }
      await queryClient.refetchQueries({ queryKey: ['agent', 'versions', agent.id] });
    } catch (error) {
      reportAction('agent.qa_save', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.qa.save.fail'));
    } finally {
      setQaSaving(false);
    }
  };

  if (invalid || (!isCreate && listQuery.isSuccess && !agent)) {
    return (
      <div className="s2-db-page">
        <div className="s2-card s2-error-state" role="alert">
          <p>{t('agent.detail.404')}</p>
          <button type="button" className="s2-btn" onClick={() => navigate('/agent')}>
            {t('agent.detail.back')}
          </button>
        </div>
      </div>
    );
  }

  const loading = !isCreate && listQuery.isPending;
  const qaReady = qaDraft !== null && qaBaseline !== null;
  const activeVersionShown = baselineActiveVersion ?? versionsQuery.data?.find((row) => row.status === 'active')?.version;
  const qaSavingInFlight = qaSaving || saving;
  // 版本条按页签显隐(basic/qa/tools 显示;memory/perm 非版本化,旧版同款,任务包 §0.b-2)
    const qaEnabledCount = qaDraft
    ? Object.values(qaDraft.chatAppConfig).filter((app) => app.enable).length
    : 0;
  const qaTotalCount = scenarios.length;
  const toolCount = toolsDraft?.length ?? 0;
  const promptProfileVal = qaDraft?.promptProfile ?? '';
  const promptProfileOpt = PROMPT_PROFILE_OPTIONS.find((opt) => opt.value === promptProfileVal);
  const promptProfileShortKey: Record<string, MessageKey> = {
    '': 'agent.detail.profile.followShort',
    auto: 'agent.detail.profile.autoShort',
    'zh-cn': 'agent.detail.profile.zhShort',
    'en-us': 'agent.detail.profile.enShort',
  };
  const promptProfileLabel = promptProfileShortKey[promptProfileVal]
    ? t(promptProfileShortKey[promptProfileVal])
    : promptProfileOpt
      ? t(promptProfileOpt.labelKey)
      : promptProfileVal;

  return (
    <div className="s2-db-page s2-agent-detail-page">
      <div className="s2-detail-bar">
        <header className="s2-detail-bar-top">
          <div className="s2-detail-head">
            <button type="button" className="s2-btn s2-btn-secondary s2-detail-back" aria-label={t('agent.detail.back')} title={t('agent.detail.back')} onClick={onBack}>←</button>
            <h1 className="s2-detail-title">{isCreate ? t('agent.create.title') : (agent?.name ?? '')}</h1>
            {!isCreate && agent && (
              <label className="s2-detail-status">
                <input
                  type="checkbox"
                  className="s2-toggle"
                  role="switch"
                  aria-label={t('agent.toggle.aria', { name: agent.name ?? '' })}
                  title={editable ? undefined : t('agent.toggle.noPerm')}
                  checked={agent.status === AGENT_STATUS_ENABLED}
                  disabled={toggling || !editable}
                  onChange={(event) => void onToggleStatus(event.target.checked)}
                />
              </label>
            )}
            {qaReady && qaDraft && (
              <span className="s2-badge s2-badge-muted s2-detail-profile-pill">
                {t('agent.detail.profilePill', { label: promptProfileLabel })}
              </span>
            )}
          </div>
          <div className="s2-detail-actions">
            {anyDirty && <span className="s2-badge s2-badge-warning">{t('agent.detail.unsaved')}</span>}
            {!isCreate && agentId !== undefined && (
              <button type="button" className="s2-btn s2-btn-secondary" data-testid="agent-preview-chat-test" onClick={() => setChatTestOpen(true)}>
                {t('agent.preview.chatTest')}
              </button>
            )}
            {!isCreate && (
              <button type="button" className="s2-btn s2-btn-secondary s2-detail-version-history" disabled={!versionEditable || qaSavingInFlight} onClick={() => setDrawerOpen(true)}>
                {t('agent.detail.versionHistory')}
                <span className={`s2-detail-version-badge ${activeVersionShown ? 's2-badge-success' : 's2-badge-muted'}`}>
                  {activeVersionShown ? `v${activeVersionShown}` : t('agent.version.unpublished')}
                </span>
              </button>
            )}
            {activeTab === 'basic' && form && (isCreate || agent) && (
              <button type="button" className="s2-btn s2-detail-primary-save" data-testid="agent-basic-save" disabled={!editable || saving || (isCreate ? !form.name.trim() : !dirty)} onClick={() => void onSave()}>
                {saving ? t('agent.editor.saving') : t('agent.detail.saveChanges')}
              </button>
            )}
            {(activeTab === 'qa' || activeTab === 'tools') && !isCreate && (
              <button type="button" className="s2-btn s2-detail-primary-save" disabled={!versionEditable || qaSavingInFlight || versionedDirtyCount === 0} onClick={() => void onSaveQa(true)}>
                {t('agent.detail.saveActivate')}
              </button>
            )}
            {activeTab === 'perm' && !isCreate && (
              <button type="button" className="s2-btn s2-detail-primary-save" disabled={!editable || permSaving || !permDirty} onClick={() => void onSavePerm()}>
                {t('agent.perm.save')}
              </button>
            )}
          </div>
        </header>

        <nav className="s2-tabs s2-detail-tabs" role="tablist" aria-label={t('agent.detail.tabs')}>
          {TAB_KEYS.map((key) => {
            // p3-3:五页签全启用;qa 未就绪禁用,记忆/权限新建态禁用(需既有 agentId)
            const disabled =
              key === 'qa' ? !qaReady : key === 'tools' ? false : key === 'basic' ? false : isCreate;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                className={key === activeTab ? 's2-tab s2-tab-active' : 's2-tab'}
                aria-selected={key === activeTab}
                disabled={disabled}
                title={disabled ? (isCreate && key !== 'qa' ? t('agent.perm.create.hint') : t('agent.tab.migrating')) : undefined}
                onClick={() => setActiveTab(key)}
              >
                {t(TAB_LABEL[key])}
                {key === 'qa' && qaReady && qaTotalCount > 0 && (
                  <span className="s2-detail-tab-pill" aria-hidden="true">
                    {qaEnabledCount}/{qaTotalCount}
                  </span>
                )}
                {key === 'tools' && toolsDraft !== null && (
                  <span className="s2-detail-tab-pill" aria-hidden="true">
                    {toolCount}
                  </span>
                )}
                {key === 'memory' && agent?.memoryCount !== undefined && (
                  <span className="s2-detail-tab-pill" aria-hidden="true">
                    {agent.memoryCount}
                  </span>
                )}
                {key === 'qa' && (qaDirty?.count ?? 0) > 0 && (
                  <span className="s2-qa-tab-count">{qaDirty!.count}</span>
                )}
                {key === 'tools' && toolsDirty && <span className="s2-qa-tab-count">1</span>}
                {key === 'perm' && permDirty && <span className="s2-qa-tab-count">1</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {loading && (
        <div className="s2-card s2-skeleton" role="status" aria-label={t('common.loading')}>
          {[1, 2, 3].map((n) => (
            <div key={n} className="s2-skeleton-row" />
          ))}
        </div>
      )}

      {listQuery.isError && (
        <div className="s2-card s2-error-state" role="alert">
          <p>{t('agent.detail.load.error')}</p>
          <button type="button" className="s2-btn" onClick={() => void listQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {activeTab === 'qa' && qaReady && qaDraft && (
        <AgentQaTab
          editable={isCreate ? editable : versionEditable}
          isCreate={isCreate}
          saving={qaSavingInFlight}
          draft={qaDraft}
          scenarios={scenarios}
          llmOptions={llmQuery.data ?? []}
          dirtyKeys={qaDirty?.dirtyKeys ?? []}
          loadedFromVersion={loadedFromVersion}
          onPatchApp={patchQaApp}
          onBatchApply={onBatchApply}
          onPlannerPreset={onPlannerPreset}
          onResetVersioned={onResetVersioned}
          onSaveActivate={() => void onSave()}
          versionEditable={versionEditable}
          activeVersion={activeVersionShown}
          remark={remark}
          versionedDirtyCount={versionedDirtyCount}
          basicDirty={dirty}
          onRemarkChange={setRemark}
          onSaveCandidate={() => void onSaveQa(false)}
          onSaveVersionActivate={() => void onSaveQa(true)}
          onOpenVersions={() => setDrawerOpen(true)}
        />
      )}

      {activeTab === 'tools' && toolsDraft && toolsBaseline && (
        <AgentToolsTab
          editable={isCreate ? editable : versionEditable}
          isCreate={isCreate}
          saving={qaSavingInFlight}
          tools={toolsDraft}
          toolTypes={toolTypesQuery.data ?? {}}
          dataSetNodes={dataSetTreeQuery.data ?? []}
          plugins={pluginQuery.data ?? []}
          selectedToolId={selectedToolId}
          onSelectTool={setSelectedToolId}
          onCreate={() => {
            const id = newToolId();
            setToolsDraft((prev) =>
              prev
                ? [...prev, { id, name: '', type: 'DATASET', dataSetIds: [], exampleQuestions: [] }]
                : prev,
            );
            setSelectedToolId(id);
          }}
          onPatch={patchTools}
          onDelete={(id) => {
            setToolsDraft((prev) => (prev ? prev.filter((tool) => tool.id !== id) : prev));
            setSelectedToolId((prev) => (prev === id ? (toolsDraft?.find((tool) => tool.id !== id)?.id ?? null) : prev));
          }}
          onSaveCreate={() => void onSave()}
          toolsDirty={toolsDirty}
          versionedDirtyCount={versionedDirtyCount}
          onResetTool={(id) => {
            const baselineTool = toolsBaseline.find((tool) => tool.id === id);
            if (baselineTool) {
              setToolsDraft((prev) =>
                prev ? prev.map((tool) => (tool.id === id ? baselineTool : tool)) : prev,
              );
            } else {
              setToolsDraft((prev) => (prev ? prev.filter((tool) => tool.id !== id) : prev));
              setSelectedToolId(toolsBaseline[0]?.id ?? null);
            }
          }}
          onConvertTool={(id) => {
            setToolsDraft((prev) =>
              prev
                ? prev.map((tool) => {
                    if (tool.id !== id || !('unknown' in tool)) return tool;
                    const rawIds = Array.isArray(tool.raw.dataSetIds) ? tool.raw.dataSetIds : [];
                    const rawExamples = Array.isArray(tool.raw.exampleQuestions)
                      ? tool.raw.exampleQuestions.filter((item): item is string => typeof item === 'string')
                      : [];
                    return {
                      id: tool.id,
                      name: tool.name,
                      type: 'DATASET' as const,
                      dataSetIds: rawIds.map(Number).filter(Number.isFinite),
                      exampleQuestions: rawExamples,
                    };
                  })
                : prev,
            );
          }}
          onSaveCandidate={() => void onSaveQa(false)}
          onSaveVersionActivate={() => void onSaveQa(true)}
        />
      )}

      {activeTab === 'memory' && agentId !== undefined && (
        <AgentMemoryTab agentId={agentId} editable={editable} />
      )}

      {activeTab === 'perm' && permDraft && permBaseline && (
        <AgentPermissionTab
          editable={editable}
          saving={permSaving}
          draft={permDraft}
          users={usersQuery.data ?? []}
          orgTree={orgTreeQuery.data ?? []}
          dirty={permDirty}
          onPatch={(patch) => setPermDraft((prev) => (prev ? { ...prev, ...patch } : prev))}
          onSave={() => void onSavePerm()}
        />
      )}

      {activeTab === 'basic' && form && (isCreate || agent) && (
        <div className="s2-basic-layout">
          <div className="s2-basic-cards" data-testid="agent-basic-form">
            {!editable && <p className="s2-hint">{t('agent.editor.noPerm')}</p>}
            <section className="s2-card s2-basic-card">
              <div className="s2-basic-card-head">
                <h2 className="s2-basic-card-title">{t('agent.basic.card.general')}</h2>
                <span className="s2-badge s2-badge-muted">{t('agent.basic.immediateBadge')}</span>
                <span className="s2-basic-card-desc">{t('agent.basic.immediateDesc')}</span>
              </div>
              <div className="s2-basic-name-row">
                <label className="s2-field">
                  <span className="s2-basic-label-row">
                    <span className="s2-field-label"><span className="s2-required" aria-hidden="true">*</span>{t('agent.editor.field.name')}</span>
                    <span className="s2-basic-count">{form.name.length}/30</span>
                  </span>
                  <input className="s2-input s2-input-lg" aria-label={t('agent.editor.field.name')} maxLength={30} value={form.name} disabled={!editable || saving} onChange={(event) => patchForm({ name: event.target.value })} />
                </label>
                <label className="s2-field">
                  <span className="s2-basic-label-row">
                    <span className="s2-field-label">{t('agent.editor.field.categoryLabel')}</span>
                    <span className="s2-basic-count">{form.categoryLabel.length}/20</span>
                  </span>
                  <input className="s2-input s2-input-lg" aria-label={t('agent.editor.field.categoryLabel')} placeholder={t('agent.editor.categoryLabel.placeholder')} maxLength={20} value={form.categoryLabel} disabled={!editable || saving} onChange={(event) => patchForm({ categoryLabel: event.target.value })} />
                </label>
              </div>
              <div className="s2-basic-two-col">
                {qaReady && qaDraft && (
                  <div className="s2-field">
                    <span className="s2-basic-label-row">
                      <span className="s2-field-label">
                        {t('agent.editor.field.promptProfile')}
                        <HelpPopover ariaLabel={t('agent.editor.field.promptProfile')} content={t('agent.editor.promptProfile.hint')} />
                        {qaDirty?.promptProfileDirty && <span className="s2-badge s2-badge-warning">{t('agent.qa.dirty.tag')}</span>}
                      </span>
                      <span className="s2-badge s2-badge-primary">{t('agent.basic.promptVersionBadge')}</span>
                    </span>
                    <select className="s2-input s2-input-lg" aria-label={t('agent.editor.field.promptProfile')} data-testid="agent-prompt-profile" value={qaDraft.promptProfile} disabled={!editable || qaSavingInFlight} onChange={(event) => setQaDraft((prev) => (prev ? { ...prev, promptProfile: event.target.value } : prev))}>
                      {PROMPT_PROFILE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{t(opt.labelKey)}</option>)}
                    </select>
                    <span className="s2-basic-field-help">{t('agent.basic.promptVersionDesc')}</span>
                    {qaDirty?.promptProfileDirty && (
                      <span className="s2-basic-prompt-dirty">
                        {t('agent.basic.promptDirty')}
                        <button type="button" className="s2-link" onClick={() => setActiveTab('qa')}>{t('agent.basic.promptDirtyAction')}</button>
                      </span>
                    )}
                  </div>
                )}
                <label className="s2-field">
                  <span className="s2-basic-label-row">
                    <span className="s2-field-label">{t('agent.editor.field.description')}</span>
                    <span className="s2-basic-count">{form.description.length}/200</span>
                  </span>
                  <textarea className="s2-input s2-basic-description" aria-label={t('agent.editor.field.description')} maxLength={200} rows={3} value={form.description} disabled={!editable || saving} onChange={(event) => patchForm({ description: event.target.value })} />
                </label>
              </div>
            </section>
            <section className="s2-card s2-basic-card">
              <div className="s2-basic-card-head">
                <h2 className="s2-basic-card-title">{t('agent.basic.card.interaction')}</h2>
                <span className="s2-badge s2-badge-muted">{t('agent.basic.immediateBadge')}</span>
              </div>
              {[
                { key: 'enableSearch' as const, label: t('agent.editor.field.enableSearch'), desc: t('agent.basic.enableSearch.desc') },
                { key: 'enableFeedback' as const, label: t('agent.editor.field.enableFeedback'), desc: t('agent.basic.enableFeedback.desc') },
                { key: 'simpleMode' as const, label: t('agent.editor.field.simpleMode'), desc: t('agent.basic.simpleMode.desc') },
                { key: 'debugMode' as const, label: t('agent.editor.field.debugMode'), desc: t('agent.basic.debugMode.desc') },
              ].map((item) => (
                <label className="s2-basic-switch-row" key={item.key}>
                  <span className="s2-basic-switch-info">
                    <span className="s2-basic-switch-title">{item.label}</span>
                    <span className="s2-basic-switch-desc">{item.desc}</span>
                  </span>
                  <input type="checkbox" className="s2-toggle" checked={form[item.key]} disabled={!editable || saving || (item.key === 'debugMode' && form.simpleMode)} aria-label={item.label} onChange={(event) => patchForm({ [item.key]: event.target.checked })} />
                </label>
              ))}
            </section>
            <section className="s2-card s2-basic-card">
              <div className="s2-basic-card-head">
                <h2 className="s2-basic-card-title">{t('agent.basic.card.examples')}</h2>
                <span className="s2-badge s2-badge-muted">{t('agent.basic.examplesBadge')}</span>
                <span className="s2-basic-card-desc">{t('agent.basic.examplesCount', { n: form.examples.length })}</span>
              </div>
              {form.examples.map((question, index) => (
                <div className="s2-basic-example-row" key={index}>
                  <span className="s2-basic-example-index">{index + 1}</span>
                  <input className="s2-input" value={question} placeholder={t('agent.editor.example.placeholder')} aria-label={t('agent.editor.example.aria', { n: index + 1 })} disabled={!editable || saving} onChange={(event) => { const next = [...form.examples]; next[index] = event.target.value; patchForm({ examples: next }); }} />
                  <button type="button" className="s2-basic-example-remove" aria-label={t('agent.editor.example.remove')} title={t('agent.editor.example.remove')} disabled={!editable || saving} onClick={() => patchForm({ examples: form.examples.filter((_, i) => i !== index) })}>✕</button>
                </div>
              ))}
              <button type="button" className="s2-dashed-btn" disabled={!editable || saving} onClick={() => patchForm({ examples: [...form.examples, ''] })}>＋ {t('agent.editor.example.add')}</button>
            </section>
          </div>
          <AgentPreviewCard name={form.name} description={form.description} examples={form.examples} enableSearch={form.enableSearch} enableFeedback={form.enableFeedback} simpleMode={form.simpleMode} debugMode={form.debugMode} summary={permDraft ? buildPermSummary(permDraft.isOpen, permDraft.admins, permDraft.viewers) : null} onGotoPerm={() => setActiveTab('perm')} />
        </div>
      )}

      {drawerOpen && agentId !== undefined && (
        <AgentVersionDrawer
          agentId={agentId}
          open
          activeVersion={activeVersionShown}
          llmOptions={llmQuery.data ?? []}
          onClose={() => setDrawerOpen(false)}
          onLoadVersion={(snapshot, version) => refillFromSnapshot(snapshot, version, true)}
          onActivated={(snapshot, version) => {
            refillFromSnapshot(snapshot, version, false);
            setBaselineActiveVersion(version);
            void queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
          }}
        />
      )}

      {chatTestOpen && agentId !== undefined && (
        <AgentChatTestModal agentId={agentId} onClose={() => setChatTestOpen(false)} />
      )}

      {conflictActive !== null && (
        <Modal
          open
          onClose={() => setConflictActive(null)}
          ariaLabel={t('agent.qa.conflict.title')}
          dialogTestId="agent-qa-conflict-modal"
        >
          <header className="s2-sql-head">
            <h2 className="s2-sql-title">{t('agent.qa.conflict.title')}</h2>
            <button
              type="button"
              className="s2-link"
              onClick={() => setConflictActive(null)}
              aria-label={t('database.action.cancel')}
            >
              ✕
            </button>
          </header>
          <div className="s2-modal-body">
            <p className="s2-json-hint">
              {t('agent.qa.conflict.body', {
                base: baselineActiveVersion ?? '—',
                latest: conflictActive,
              })}
            </p>
          </div>
          <footer className="s2-editor-foot">
            <button
              type="button"
              className="s2-btn"
              data-testid="agent-qa-conflict-proceed"
              onClick={() => {
                const latest = conflictActive;
                setConflictActive(null);
                if (latest !== null) {
                  setBaselineActiveVersion(latest);
                  void onSaveQa(true, true);
                }
              }}
            >
              {t('agent.qa.conflict.proceed')}
            </button>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              onClick={() => setConflictActive(null)}
            >
              {t('agent.qa.conflict.cancel')}
            </button>
          </footer>
        </Modal>
      )}

      {unsaved.blockerNode}

      {(leaveOpen || unsaved.blocked) && (
        <Modal
          open
          onClose={() => {
            setLeaveOpen(false);
            unsaved.stay();
          }}
          ariaLabel={t('agent.leave.title')}
          dialogTestId="agent-leave-modal"
        >
          <header className="s2-sql-head">
            <h2 className="s2-sql-title">{t('agent.leave.title')}</h2>
            <button
              type="button"
              className="s2-link"
              onClick={() => {
                setLeaveOpen(false);
                unsaved.stay();
              }}
              aria-label={t('database.action.cancel')}
            >
              ✕
            </button>
          </header>
          <div className="s2-modal-body">
            <p className="s2-json-hint">{t('agent.leave.body')}</p>
          </div>
          <footer className="s2-editor-foot">
            <button
              type="button"
              className="s2-btn"
              onClick={() => {
                const viaBlocker = unsaved.blocked;
                setLeaveOpen(false);
                unsaved.bypass();
                if (viaBlocker) {
                  unsaved.proceed();
                } else {
                  navigate('/agent');
                }
              }}
            >
              {t('agent.leave.discard')}
            </button>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              onClick={() => {
                setLeaveOpen(false);
                unsaved.stay();
              }}
            >
              {t('agent.leave.stay')}
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出(router.tsx);测试用具名导出。
export default AgentDetailPage;
