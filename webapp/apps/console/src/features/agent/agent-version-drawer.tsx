// 版本管理抽屉(切片 p3-2,任务包 §1/§3):版本列表(生效中/候选快照)+ 结构化 diff
// (基准/对比双选择器 + promptProfileDiff/toolConfigDiff/chatAppDiffs 三区,prompt 双栏)
// + 载入编辑 + 设为当前生效(Modal 确认)。Mockup「待发布草稿/发布新版本」不实现(签字点 1:
// 草稿概念不存在,后端只有不可变候选快照+激活);纯 s2-* 样式零 antd 组件。
import { useEffect, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { reportAction } from '../telemetry/telemetry';
import {
  activateAgentVersion,
  diffAgentVersions,
  getAgentVersionDetail,
  listAgentVersions,
} from './api';
import type { AgentLlmOption, AgentVersionDiff, AgentVersionSnapshot } from './api';
import { formatDiffValue, QA_FIELD_LABELS } from './version-logic';
import { formatUpdatedAt } from './format';
import type { FieldDiff } from './version-logic';

export type AgentVersionDrawerProps = {
  agentId: number;
  open: boolean;
  activeVersion?: number;
  llmOptions: AgentLlmOption[];
  onClose: () => void;
  /** 载入编辑:快照回填编辑器(loadedFromVersion 标记),基线同步重置。 */
  onLoadVersion: (snapshot: AgentVersionSnapshot, version: number) => void;
  /** 激活成功:快照回填 + 基线重置 + 生效版本号推进。 */
  onActivated: (snapshot: AgentVersionSnapshot, version: number) => void;
};

export function AgentVersionDrawer(props: AgentVersionDrawerProps) {
  const { agentId, open, activeVersion, llmOptions, onClose, onLoadVersion, onActivated } = props;
  const message = useMessage();
  const queryClient = useQueryClient();
  const [activating, setActivating] = useState<number | null>(null);
  const [confirmVersion, setConfirmVersion] = useState<number | null>(null);
  const [base, setBase] = useState<number | undefined>(undefined);
  const [target, setTarget] = useState<number | undefined>(undefined);
  const [loadingVersion, setLoadingVersion] = useState(false);

  const versionsQuery = useQuery({
    queryKey: ['agent', 'versions', agentId],
    queryFn: () => listAgentVersions(agentId),
    enabled: open,
  });
  const versions = versionsQuery.data ?? [];

  const diffQuery = useQuery({
    queryKey: ['agent', 'versionDiff', agentId, base, target],
    queryFn: () => diffAgentVersions(agentId, base!, target!),
    enabled: open && base !== undefined && target !== undefined && base !== target,
  });

  if (!open) {
    return null;
  }

  const llmNameOf = (id: number) => llmOptions.find((opt) => opt.id === id)?.name;
  const versionOptions = versions.map((row) => ({
    value: row.version ?? 0,
    label: `v${row.version}${row.status === 'active' ? ` (${t('agent.qa.drawer.tag.active')})` : ''}${row.remark ? ` · ${row.remark}` : ''}`,
  }));

  const presetDiff = (rowVersion: number) => {
    setBase(activeVersion);
    setTarget(rowVersion);
  };

  const onLoad = async (version: number) => {
    setLoadingVersion(true);
    const start = Date.now();
    try {
      const detail = await getAgentVersionDetail(agentId, version);
      reportAction('agent.version_load', 'success', Date.now() - start);
      void message.success(t('agent.qa.drawer.load.done', { version }));
      onLoadVersion(detail.snapshot, version);
      onClose();
    } catch (error) {
      reportAction('agent.version_load', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.qa.drawer.fail'));
    } finally {
      setLoadingVersion(false);
    }
  };

  const onActivate = async (version: number) => {
    setActivating(version);
    setConfirmVersion(null);
    const start = Date.now();
    try {
      await activateAgentVersion(agentId, version);
      const detail = await getAgentVersionDetail(agentId, version);
      reportAction('agent.version_activate', 'success', Date.now() - start);
      void message.success(t('agent.qa.drawer.activate.done', { version }));
      await queryClient.refetchQueries({ queryKey: ['agent', 'versions', agentId] });
      onActivated(detail.snapshot, version);
    } catch (error) {
      reportAction('agent.version_activate', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.qa.drawer.fail'));
    } finally {
      setActivating(null);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={activating !== null || loadingVersion}
      ariaLabel={t('agent.qa.drawer.title')}
      dialogTestId="agent-version-drawer"
      dialogClassName="s2-modal s2-qa-drawer s2-version-drawer"
    >
      <header className="s2-sql-head">
          <h2 className="s2-sql-title">{t('agent.qa.drawer.title')}</h2>
          <button type="button" className="s2-link" onClick={onClose} aria-label={t('database.action.cancel')}>
            ✕
          </button>
        </header>

        <div className="s2-modal-body s2-qa-drawer-body">
          <p className="s2-hint">
            {t('agent.qa.drawer.live', { version: activeVersion ?? '—' })}
            {' · '}
            {t('agent.qa.drawer.total', { count: versions.length })}
          </p>

          {versionsQuery.isPending && (
            <div className="s2-skeleton" role="status" aria-label={t('common.loading')}>
              {[1, 2, 3].map((n) => (
                <div key={n} className="s2-skeleton-row" />
              ))}
            </div>
          )}
          {versionsQuery.isError && (
            <div className="s2-error-state" role="alert">
              <p>{t('agent.qa.drawer.fail')}</p>
              <button type="button" className="s2-btn" onClick={() => void versionsQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          )}
          {!versionsQuery.isPending && versions.length === 0 && (
            <p className="s2-hint">{t('agent.qa.drawer.empty')}</p>
          )}

          <div className="s2-qa-version-list">
            {versions.map((row) => {
              const version = row.version ?? 0;
              const isActive = row.status === 'active';
              return (
                <div
                  key={version}
                  className={isActive ? 's2-qa-version-row s2-qa-version-row-active' : 's2-qa-version-row'}
                >
                  <div>
                    <div className="s2-qa-version-main">
                      <strong>v{version}</strong>
                      <span className={isActive ? 's2-badge s2-badge-success' : 's2-badge s2-badge-muted'}>
                        {isActive ? t('agent.qa.drawer.tag.active') : t('agent.qa.drawer.tag.snapshot')}
                      </span>
                      {row.remark && <span className="s2-hint">{row.remark}</span>}
                    </div>
                    <div className="s2-hint">
                      {row.createdBy ?? 'system'} · {formatUpdatedAt(row.createdAt)}
                    </div>
                  </div>
                  <div className="s2-qa-version-actions">
                    {!isActive && activeVersion !== undefined && (
                      <button type="button" className="s2-link" onClick={() => presetDiff(version)}>
                        {t('agent.qa.drawer.diffActive')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="s2-link"
                      disabled={loadingVersion}
                      onClick={() => void onLoad(version)}
                    >
                      {t('agent.qa.drawer.load')}
                    </button>
                    {!isActive && (
                      <button
                        type="button"
                        className="s2-btn s2-btn-secondary"
                        disabled={activating !== null}
                        onClick={() => setConfirmVersion(version)}
                      >
                        {activating === version ? t('agent.editor.saving') : t('agent.qa.drawer.activate')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {versions.length >= 2 && (
            <div className="s2-qa-diff" data-testid="agent-version-diff">
              <div className="s2-qa-diff-toolbar">
                <span>{t('agent.qa.drawer.diff.title')}</span>
                <label className="s2-qa-diff-pick">
                  <span className="s2-hint">{t('agent.qa.drawer.diff.base')}</span>
                  <select
                    className="s2-input"
                    aria-label={t('agent.qa.drawer.diff.base')}
                    value={base ?? ''}
                    onChange={(event) => setBase(event.target.value === '' ? undefined : Number(event.target.value))}
                  >
                    <option value="">{t('agent.qa.drawer.diff.none')}</option>
                    {versionOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="s2-qa-diff-pick">
                  <span className="s2-hint">{t('agent.qa.drawer.diff.target')}</span>
                  <select
                    className="s2-input"
                    aria-label={t('agent.qa.drawer.diff.target')}
                    value={target ?? ''}
                    onChange={(event) => setTarget(event.target.value === '' ? undefined : Number(event.target.value))}
                  >
                    <option value="">{t('agent.qa.drawer.diff.none')}</option>
                    {versionOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {diffQuery.isFetching && (
                <div className="s2-skeleton" role="status" aria-label={t('common.loading')}>
                  <div className="s2-skeleton-row" />
                </div>
              )}
              {!diffQuery.isFetching && diffQuery.data && (
                <DiffBody diff={diffQuery.data} llmNameOf={llmNameOf} />
              )}
            </div>
          )}
        </div>

      {confirmVersion !== null && (
        <Modal
          open
          onClose={() => setConfirmVersion(null)}
          busy={activating !== null}
          ariaLabel={t('agent.qa.drawer.activateConfirm.title', { version: confirmVersion })}
          dialogTestId="agent-activate-modal"
        >
          <header className="s2-sql-head">
            <h2 className="s2-sql-title">
              {t('agent.qa.drawer.activateConfirm.title', { version: confirmVersion })}
            </h2>
            <button
              type="button"
              className="s2-link"
              disabled={activating !== null}
              onClick={() => setConfirmVersion(null)}
              aria-label={t('database.action.cancel')}
            >
              ✕
            </button>
          </header>
          <div className="s2-modal-body">
            <p className="s2-json-hint">{t('agent.qa.drawer.activateConfirm.body')}</p>
          </div>
          <footer className="s2-editor-foot">
            <button
              type="button"
              className="s2-btn"
              disabled={activating !== null}
              onClick={() => void onActivate(confirmVersion)}
            >
              {t('agent.qa.drawer.activateConfirm.ok')}
            </button>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              disabled={activating !== null}
              onClick={() => setConfirmVersion(null)}
            >
              {t('database.action.cancel')}
            </button>
          </footer>
        </Modal>
      )}
    </Modal>
  );
}

/** diff 三区渲染(prompt 双栏 pre,其余 Tag→Tag;FIELD_LABELS 条目表定标签)。 */
function DiffBody(props: { diff: AgentVersionDiff; llmNameOf: (id: number) => string | undefined }) {
  const { diff, llmNameOf } = props;
  // diff_view 埋点:仅计结构化 diff 首次呈现(hooks 置于分支前)
  useEffect(() => {
    reportAction('agent.diff_view', 'success');
  }, []);
  if (!diff.hasChanges) {
    return <p className="s2-qa-alert-info">{t('agent.qa.drawer.diff.same')}</p>;
  }
  return (
    <div className="s2-qa-diff-body">
      {diff.promptProfileDiff && (
        <section className="s2-qa-diff-card">
          <h3>{t('agent.qa.drawer.diff.promptProfile')}</h3>
          <DiffPair diff={diff.promptProfileDiff} field="promptProfile" llmNameOf={llmNameOf} />
        </section>
      )}
      {diff.toolConfigDiff && (
        <section className="s2-qa-diff-card">
          <h3>{t('agent.qa.drawer.diff.toolConfig')}</h3>
          <div className="s2-qa-prompt-diff">
            <div>
              <div className="s2-hint">
                {t('agent.qa.diff.version', { version: diff.baseVersion ?? 0 })}
              </div>
              <pre className="s2-json-pre">{JSON.stringify(diff.toolConfigDiff.before, null, 2)}</pre>
            </div>
            <div>
              <div className="s2-hint">
                {t('agent.qa.diff.version', { version: diff.targetVersion ?? 0 })}
              </div>
              <pre className="s2-json-pre">{JSON.stringify(diff.toolConfigDiff.after, null, 2)}</pre>
            </div>
          </div>
        </section>
      )}
      {Object.entries(diff.chatAppDiffs ?? {}).map(([appKey, fields]) => (
        <section className="s2-qa-diff-card" key={appKey}>
          <h3>{appKey}</h3>
          {Object.entries(fields).map(([field, change]) => (
            <div className="s2-qa-diff-row" key={field}>
              <span className="s2-qa-diff-label">{QA_FIELD_LABELS[field] ?? field}</span>
              {field === 'prompt' ? (
                <div className="s2-qa-prompt-diff">
                  <div>
                    <div className="s2-hint">
                      {t('agent.qa.diff.version', { version: diff.baseVersion ?? 0 })}
                    </div>
                    <pre className="s2-json-pre">{formatDiffValue('prompt', change.before)}</pre>
                  </div>
                  <div>
                    <div className="s2-hint">
                      {t('agent.qa.diff.version', { version: diff.targetVersion ?? 0 })}
                    </div>
                    <pre className="s2-json-pre">{formatDiffValue('prompt', change.after)}</pre>
                  </div>
                </div>
              ) : (
                <DiffPair diff={change} field={field} llmNameOf={llmNameOf} />
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function DiffPair(props: { diff: FieldDiff; field: string; llmNameOf: (id: number) => string | undefined }) {
  const { diff, field, llmNameOf } = props;
  return (
    <span className="s2-qa-diff-pair">
      <span className="s2-qa-tag">{formatDiffValue(field, diff.before, llmNameOf)}</span>
      <span aria-hidden="true">→</span>
      <span className="s2-qa-tag-active">{formatDiffValue(field, diff.after, llmNameOf)}</span>
    </span>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default AgentVersionDrawer;
