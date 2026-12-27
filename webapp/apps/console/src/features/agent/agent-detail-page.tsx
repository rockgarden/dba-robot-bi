// 助理详情页(切片 p3-1):详情骨架(五页签壳)+ 基本信息页签(全部非版本化字段)。
// 新建态:/agent/new(签字点 4:旧 handleCreateNewAgent 等价语义,场景模板合并、prompt 置空)。
// 问答配置/工具/记忆/权限四页签为禁用占位(tooltip 说明迁移中)——五页签是 Mockup 信息架构
// 锚点,占位禁用而非不渲染,防用户以为缺失;「对话测试」「版本历史」不渲染(P6 前/P3-2)。
// promptProfile(版本化字段)渲染为禁用占位:updateNonVersionedFields 不持久化它,纳入会假保存。
// 未保存离开拦截沿用旧 AgentDetail.tsx:39-51 交互(返回时 Modal 确认)。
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
  getAgentList,
  getCurrentUser,
  getModelAppList,
  updateAgentNonVersionedFields,
} from './api';
import type { Agent } from './api';

const TAB_KEYS = ['basic', 'qa', 'tools', 'memory', 'perm'] as const;
type TabKey = (typeof TAB_KEYS)[number];
const TAB_LABEL: Record<TabKey, MessageKey> = {
  basic: 'agent.tab.basic',
  qa: 'agent.tab.qa',
  tools: 'agent.tab.tools',
  memory: 'agent.tab.memory',
  perm: 'agent.tab.perm',
};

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

  const listQuery = useQuery({
    queryKey: ['agent', 'list'],
    queryFn: getAgentList,
    enabled: !isCreate && !invalid,
  });
  const userQuery = useQuery({ queryKey: ['agent', 'currentUser'], queryFn: getCurrentUser });
  const agent = useMemo<Agent | undefined>(
    () => listQuery.data?.find((row) => row.id === agentId),
    [listQuery.data, agentId],
  );
  const editable = isCreate || (agent ? canEditAgent(agent, userQuery.data) : false);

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

  const dirty = Boolean(form && baseline && isBasicDirty(baseline, form));

  const patchForm = (patch: Partial<BasicFields>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const onBack = () => {
    if (dirty) {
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
        // 新建:先取场景模板(getModelAppList)合并再 POST;prompt 置空由 buildCreateAgentPayload 保证
        const modelAppList = await queryClient.fetchQuery({
          queryKey: ['agent', 'modelAppList'],
          queryFn: getModelAppList,
        });
        const created = await createAgent(buildCreateAgentPayload(form, modelAppList));
        if (created.id === undefined) {
          throw new Error(t('agent.create.fail'));
        }
        reportAction('agent.create', 'success', Date.now() - start);
        void message.success(t('agent.create.success', { version: created.configVersion ?? 1 }));
        await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
        navigate(`/agent/${created.id}`, { replace: true });
      } else if (agent?.id !== undefined && baseline) {
        const ok = await updateAgentNonVersionedFields(buildNonVersionedPayload(agent.id, agent, form));
        if (!ok) {
          throw new Error(t('agent.save.fail'));
        }
        reportAction('agent.save', 'success', Date.now() - start);
        void message.success(t('agent.save.success'));
        setBaseline(form);
        await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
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

  return (
    <div className="s2-db-page">
      <header className="s2-db-toolbar">
        <div className="s2-detail-head">
          <button type="button" className="s2-btn s2-btn-secondary" onClick={onBack}>
            {t('agent.detail.back')}
          </button>
          <h1 className="s2-db-title">{isCreate ? t('agent.create.title') : (agent?.name ?? '')}</h1>
          {dirty && <span className="s2-badge s2-badge-warn">{t('agent.detail.unsaved')}</span>}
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
          const disabled = key !== 'basic';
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

      {form && (isCreate || agent) && (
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
          {!isCreate && (
            <div className="s2-field">
              <span className="s2-field-label">{t('agent.editor.field.promptProfile')}</span>
              <input
                className="s2-input"
                value=""
                disabled
                aria-label={t('agent.editor.field.promptProfile')}
              />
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
