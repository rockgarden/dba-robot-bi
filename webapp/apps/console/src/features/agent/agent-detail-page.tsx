// 助理详情页(切片 p3-1/p3-2):五页签壳 + 基本信息页签(非版本化字段)+ 问答配置页签
// (版本化整包:流水线/场景编辑/批量模型/依赖提示,签字点 1)+ 版本条(存候选/保存并生效/
// 版本管理抽屉)+ 并发乐观检查(保存前 refetch 版本,生效版本被推进则确认覆盖,签字点 2)
// + 非 admin 只读降级(版本五接口 requireAdmin,qa 页签仅读列表数据,签字点 3)。
// promptProfile 转正为可编辑下拉:版本化字段,随整包版本保存,不进非版本化保存体。
// 新建态 qa 页签可编辑,P3-1 POST 路径在 qa 有改动时携带草稿(buildCreateAgentPayload)。
// 「对话测试」不渲染(P6 前);Mockup「待发布草稿/发布新版本」不实现(签字点 1:草稿不存在)。
import { useEffect, useMemo, useState } from 'react';
import { App } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { t, type MessageKey } from '../../shared/i18n';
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
import { canEditAgent } from './permission';
import {
  createAgent,
  createAgentVersion,
  getLlmOptions,
  getAgentList,
  getCurrentUser,
  getModelAppList,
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
  const { message } = App.useApp();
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
  /** 载入版本前的草稿/基线(「撤销」回退锚点)。 */
  const [qaUndo, setQaUndo] = useState<{ draft: QaDraft; baseline: QaDraft } | null>(null);
  /** 本地基线生效版本(并发检查对照;自身保存/激活后推进)。 */
  const [baselineActiveVersion, setBaselineActiveVersion] = useState<number | undefined>(undefined);
  const [loadedFromVersion, setLoadedFromVersion] = useState<number | undefined>(undefined);
  const [remark, setRemark] = useState('');
  const [qaSaving, setQaSaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** 并发冲突弹窗:记录服务端最新生效版本(非空即弹)。 */
  const [conflictActive, setConflictActive] = useState<number | null>(null);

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
  const agent = useMemo<Agent | undefined>(
    () => listQuery.data?.find((row) => row.id === agentId),
    [listQuery.data, agentId],
  );
  const editable = isCreate || (agent ? canEditAgent(agent, userQuery.data) : false);
  // 版本五接口 requireAdmin(任务包 §0.b-9):非 admin 一律只读降级,不发版本请求
  const versionEditable = editable && !isCreate && userQuery.data?.isAdmin === 1;

  const versionsQuery = useQuery({
    queryKey: ['agent', 'versions', agentId],
    queryFn: () => listAgentVersions(agentId!),
    enabled: versionEditable && agentId !== undefined,
  });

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
  const anyDirty = dirty || (qaDirty?.count ?? 0) > 0;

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
      setQaUndo(null);
      setLoadedFromVersion(undefined);
      return;
    }
    if (qaBaseline) {
      setQaDraft(qaBaseline);
    }
  };

  /** 版本快照回填编辑器(载入编辑/激活后);基线同步重置,撤销锚点记录载入前状态。 */
  const refillFromSnapshot = (snapshot: { promptProfile?: string; chatAppConfig?: Record<string, unknown> }, version: number, keepLoadedMark: boolean) => {
    const modelAppList = modelAppListQuery.data ?? {};
    const draft = snapshotToQaDraft(snapshot, modelAppList);
    setQaUndo((prev) =>
      prev ?? (qaDraft && qaBaseline ? { draft: qaDraft, baseline: qaBaseline } : null),
    );
    setQaDraft(draft);
    setQaBaseline(draft);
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
        // 新建:先取场景模板(getModelAppList)合并再 POST;qa 页签有改动时携带草稿
        const modelAppList = await queryClient.fetchQuery({
          queryKey: ['agent', 'modelAppList'],
          queryFn: getModelAppList,
        });
        const withQaDraft = qaDraft && qaBaseline && (qaDirty?.count ?? 0) > 0 ? qaDraft : undefined;
        const created = await createAgent(buildCreateAgentPayload(form, modelAppList, withQaDraft ?? undefined));
        if (created.id === undefined) {
          throw new Error(t('agent.create.fail'));
        }
        reportAction('agent.create', 'success', Date.now() - start);
        void message.success(t('agent.create.success', { version: created.configVersion ?? 1 }));
        await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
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
      });
      const created = await createAgentVersion(payload);
      const outcome = resolveCreateVersionOutcome(created.created, activate, created.version ?? 0, prevActive);
      reportAction('agent.qa_save', 'success', Date.now() - start);
      void message.success(t(SAVE_OUTCOME_KEY[outcome], { version: created.version ?? 0 }));
      setQaBaseline(qaDraft);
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
  const versionBarEnabled = versionEditable && qaReady && (activeTab === 'basic' || activeTab === 'qa');

  return (
    <div className="s2-db-page">
      <header className="s2-db-toolbar">
        <div className="s2-detail-head">
          <button type="button" className="s2-btn s2-btn-secondary" onClick={onBack}>
            {t('agent.detail.back')}
          </button>
          <h1 className="s2-db-title">{isCreate ? t('agent.create.title') : (agent?.name ?? '')}</h1>
          {anyDirty && <span className="s2-badge s2-badge-warn">{t('agent.detail.unsaved')}</span>}
        </div>
        {!isCreate && agent && (
          <div className="s2-db-filters">
            <label className="s2-field-check">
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
              <span className="s2-field-label">
                {agent.status === AGENT_STATUS_ENABLED
                  ? t('agent.status.enabled')
                  : t('agent.status.disabled')}
              </span>
            </label>
          </div>
        )}
      </header>

      <nav className="s2-tabs" role="tablist" aria-label={t('agent.detail.tabs')}>
        {TAB_KEYS.map((key) => {
          const disabled = key === 'qa' ? !qaReady : key !== 'basic';
          return (
            <button
              key={key}
              type="button"
              role="tab"
              className={key === activeTab ? 's2-tab s2-tab-active' : 's2-tab'}
              aria-selected={key === activeTab}
              disabled={disabled}
              title={disabled ? t('agent.tab.migrating') : undefined}
              onClick={() => setActiveTab(key)}
            >
              {t(TAB_LABEL[key])}
              {key === 'qa' && (qaDirty?.count ?? 0) > 0 && (
                <span className="s2-qa-tab-count">{qaDirty!.count}</span>
              )}
            </button>
          );
        })}
      </nav>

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

      {versionBarEnabled && (
        <div className="s2-qa-versionbar" data-testid="agent-qa-versionbar">
          <span className="s2-qa-versionbar-live">
            {t('agent.qa.versionbar.live', { version: activeVersionShown ?? '—' })}
          </span>
          <input
            className="s2-input s2-qa-versionbar-remark"
            aria-label={t('agent.qa.versionbar.remark.placeholder')}
            placeholder={t('agent.qa.versionbar.remark.placeholder')}
            maxLength={200}
            value={remark}
            disabled={qaSavingInFlight}
            onChange={(event) => setRemark(event.target.value)}
          />
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="agent-qa-save-candidate"
            disabled={qaSavingInFlight || ((qaDirty?.count ?? 0) === 0 && !dirty)}
            onClick={() => void onSaveQa(false)}
          >
            {t('agent.qa.versionbar.candidate')}
          </button>
          <button
            type="button"
            className="s2-btn"
            data-testid="agent-qa-save-activate"
            disabled={qaSavingInFlight || ((qaDirty?.count ?? 0) === 0 && !dirty)}
            onClick={() => void onSaveQa(true)}
          >
            {(qaDirty?.count ?? 0) > 0
              ? t('agent.qa.versionbar.activateCount', { count: qaDirty!.count })
              : t('agent.qa.versionbar.activate')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="agent-qa-version-manage"
            disabled={qaSavingInFlight}
            onClick={() => setDrawerOpen(true)}
          >
            {t('agent.qa.versionbar.manage')}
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
        />
      )}

      {activeTab === 'basic' && form && (isCreate || agent) && (
        <div className="s2-card s2-editor" data-testid="agent-basic-form">
          {!editable && <p className="s2-hint">{t('agent.editor.noPerm')}</p>}
          <label className="s2-field">
            <span className="s2-field-label">{t('agent.editor.field.name')} *</span>
            <input
              className="s2-input"
              aria-label={t('agent.editor.field.name')}
              value={form.name}
              disabled={!editable || saving}
              onChange={(event) => patchForm({ name: event.target.value })}
            />
          </label>
          <label className="s2-field">
            <span className="s2-field-label">{t('agent.editor.field.description')}</span>
            <input
              className="s2-input"
              aria-label={t('agent.editor.field.description')}
              value={form.description}
              disabled={!editable || saving}
              onChange={(event) => patchForm({ description: event.target.value })}
            />
          </label>
          <label className="s2-field-check">
            <input
              type="checkbox"
              checked={form.enableSearch}
              disabled={!editable || saving}
              aria-label={t('agent.editor.field.enableSearch')}
              onChange={(event) => patchForm({ enableSearch: event.target.checked })}
            />
            <span className="s2-field-label">{t('agent.editor.field.enableSearch')}</span>
          </label>
          <label className="s2-field-check">
            <input
              type="checkbox"
              checked={form.simpleMode}
              disabled={!editable || saving}
              aria-label={t('agent.editor.field.simpleMode')}
              onChange={(event) => patchForm({ simpleMode: event.target.checked })}
            />
            <span className="s2-field-label">{t('agent.editor.field.simpleMode')}</span>
          </label>
          {!form.simpleMode && (
            <label className="s2-field-check">
              <input
                type="checkbox"
                checked={form.debugMode}
                disabled={!editable || saving}
                aria-label={t('agent.editor.field.debugMode')}
                onChange={(event) => patchForm({ debugMode: event.target.checked })}
              />
              <span className="s2-field-label">{t('agent.editor.field.debugMode')}</span>
            </label>
          )}
          <div className="s2-field">
            <span className="s2-field-label">{t('agent.editor.field.examples')}</span>
            {form.examples.map((question, index) => (
              <div className="s2-field-row" key={index}>
                <span className="s2-example-index">{index + 1}.</span>
                <input
                  className="s2-input"
                  value={question}
                  placeholder={t('agent.editor.example.placeholder')}
                  aria-label={t('agent.editor.example.aria', { n: index + 1 })}
                  disabled={!editable || saving}
                  onChange={(event) => {
                    const next = [...form.examples];
                    next[index] = event.target.value;
                    patchForm({ examples: next });
                  }}
                />
                <button
                  type="button"
                  className="s2-link s2-link-danger"
                  disabled={!editable || saving}
                  onClick={() =>
                    patchForm({ examples: form.examples.filter((_, i) => i !== index) })
                  }
                >
                  {t('agent.editor.example.remove')}
                </button>
              </div>
            ))}
            <div>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                disabled={!editable || saving}
                onClick={() => patchForm({ examples: [...form.examples, ''] })}
              >
                {t('agent.editor.example.add')}
              </button>
            </div>
          </div>
          {qaReady && qaDraft && (
            <div className="s2-field">
              <span className="s2-field-label">
                {t('agent.editor.field.promptProfile')}
                {qaDirty?.promptProfileDirty && (
                  <span className="s2-badge s2-badge-warn">{t('agent.qa.dirty.tag')}</span>
                )}
              </span>
              <select
                className="s2-input"
                aria-label={t('agent.editor.field.promptProfile')}
                data-testid="agent-prompt-profile"
                value={qaDraft.promptProfile}
                disabled={!editable || qaSavingInFlight}
                onChange={(event) =>
                  setQaDraft((prev) => (prev ? { ...prev, promptProfile: event.target.value } : prev))
                }
              >
                {PROMPT_PROFILE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.labelKey)}
                  </option>
                ))}
              </select>
              <p className="s2-hint">{t('agent.editor.promptProfile.hint')}</p>
            </div>
          )}
          <div className="s2-editor-foot">
            <button
              type="button"
              className="s2-btn"
              data-testid="agent-basic-save"
              disabled={!editable || saving || (isCreate ? !form.name.trim() : !dirty)}
              onClick={() => void onSave()}
            >
              {saving ? t('agent.editor.saving') : t('agent.editor.save')}
            </button>
          </div>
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

      {conflictActive !== null && (
        <div
          className="s2-modal-mask"
          role="dialog"
          aria-modal="true"
          aria-label={t('agent.qa.conflict.title')}
        >
          <div className="s2-modal" data-testid="agent-qa-conflict-modal">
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
          </div>
        </div>
      )}

      {leaveOpen && (
        <div
          className="s2-modal-mask"
          role="dialog"
          aria-modal="true"
          aria-label={t('agent.leave.title')}
        >
          <div className="s2-modal" data-testid="agent-leave-modal">
            <header className="s2-sql-head">
              <h2 className="s2-sql-title">{t('agent.leave.title')}</h2>
              <button
                type="button"
                className="s2-link"
                onClick={() => setLeaveOpen(false)}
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
                  setLeaveOpen(false);
                  navigate('/agent');
                }}
              >
                {t('agent.leave.discard')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                onClick={() => setLeaveOpen(false)}
              >
                {t('agent.leave.stay')}
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出(router.tsx);测试用具名导出。
export default AgentDetailPage;
