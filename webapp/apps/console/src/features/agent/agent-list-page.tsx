// 助理列表页(切片 p3-1/p3-2;Mockup §1.5 Ⓧ 表格 + Ⓥ 卡片视图,旧版证据 AgentsSection.tsx)。
// 组件选型:延续 P2 决策——不引入新 antd 组件(保 vendor-antd 155KB 预算),原生元素+token 样式。
// 行为修正(任务包 §0.b-6):行内启停走 updateNonVersionedFields 仅 {id,status},
// 不走旧 saveAgent(PUT 整体会触发版本同步+示例 LLM 执行副作用)。
// 卡片视图:名称/描述/状态/更新时间,点击进详情;「对话测试」入口不渲染(P6 前)。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { PageHeader } from '../../shared/ui/page-header';
import { Segmented } from '../../shared/ui/segmented';
import { useUrlParam } from '../../shared/ui/use-url-state';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { reportAction } from '../telemetry/telemetry';
import { AGENT_STATUS_DISABLED, AGENT_STATUS_ENABLED } from './constants';
import { canEditAgent } from './permission';
import { deleteAgent, getCurrentUser, getAgentList, updateAgentNonVersionedFields } from './api';
import type { Agent } from './api';
import { formatUpdatedAt } from './format';

function countTools(toolConfig?: string): number {
  if (!toolConfig) {
    return 0;
  }
  try {
    const parsed = JSON.parse(toolConfig) as { tools?: unknown[] };
    return Array.isArray(parsed.tools) ? parsed.tools.length : 0;
  } catch {
    return 0;
  }
}

export function AgentListPage() {
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useUrlParam('q', '');
  const [statusFilter, setStatusFilter] = useUrlParam<'all' | 'enabled' | 'disabled'>(
    'status',
    'all',
    ['all', 'enabled', 'disabled'],
  );
  /** 视图切换(Ⓥ):表格/卡片,默认表格。 */
  const [view, setView] = useUrlParam<'table' | 'cards'>('view', 'table', ['table', 'cards']);
  /** 两步删除确认:第一步点「删除」弹级联确认层(文案如实告知级联范围),第二步确认。 */
  const [deleteTarget, setDeleteTarget] = useState<Agent | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  /** 启停中的行(防重复提交)。 */
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const listQuery = useQuery({ queryKey: ['agent', 'list'], queryFn: getAgentList });
  const userQuery = useQuery({ queryKey: ['agent', 'currentUser'], queryFn: getCurrentUser });
  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data]);

  useEffect(() => {
    reportAction('agent.page_view', 'success');
  }, []);

  useEffect(() => {
    if (listQuery.isError) {
      reportAction('agent.load', 'fail');
    }
  }, [listQuery.isError]);

  const enabledCount = useMemo(
    () => rows.filter((row) => row.status === AGENT_STATUS_ENABLED).length,
    [rows],
  );

  const visibleRows = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter === 'enabled' && row.status !== AGENT_STATUS_ENABLED) {
        return false;
      }
      if (statusFilter === 'disabled' && row.status === AGENT_STATUS_ENABLED) {
        return false;
      }
      return (
        !kw ||
        row.name?.toLowerCase().includes(kw) ||
        row.description?.toLowerCase().includes(kw)
      );
    });
  }, [rows, keyword, statusFilter]);

  const onToggle = async (row: Agent, next: boolean) => {
    if (row.id === undefined || togglingId !== null) {
      return;
    }
    setTogglingId(row.id);
    const start = Date.now();
    try {
      const ok = await updateAgentNonVersionedFields({
        id: row.id,
        status: next ? AGENT_STATUS_ENABLED : AGENT_STATUS_DISABLED,
      });
      if (!ok) {
        throw new Error(t('agent.toggle.fail'));
      }
      reportAction('agent.toggle', 'success', Date.now() - start);
      await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
    } catch (error) {
      // 开关为受控渲染:失败不 refetch,DOM 回滚到服务端旧值
      reportAction('agent.toggle', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.toggle.fail'));
    } finally {
      setTogglingId(null);
    }
  };

  const onDelete = async () => {
    const target = deleteTarget;
    if (!target || target.id === undefined || deletingId !== null) {
      return;
    }
    setDeletingId(target.id);
    const start = Date.now();
    try {
      const ok = await deleteAgent(target.id);
      if (!ok) {
        throw new Error(t('agent.delete.fail'));
      }
      reportAction('agent.delete', 'success', Date.now() - start);
      void message.success(t('agent.delete.success'));
      setDeleteTarget(null);
      await queryClient.refetchQueries({ queryKey: ['agent', 'list'] });
    } catch (error) {
      reportAction('agent.delete', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.delete.fail'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="s2-db-page s2-wide-page">
      <PageHeader
        title={t('agent.title')}
        badge={
          listQuery.isSuccess ? (
            <span className="s2-badge s2-badge-primary">
              {t('agent.countSummary', { n: rows.length, enabled: enabledCount })}
            </span>
          ) : undefined
        }
        subtitle={t('agent.subtitle')}
        actions={
          <div className="s2-db-filters">
            <input
              className="s2-input"
              placeholder={t('agent.search.placeholder')}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              aria-label={t('agent.search.placeholder')}
            />
            <Segmented
              value={statusFilter}
              onChange={setStatusFilter}
              ariaLabel={t('agent.filter.status')}
              size="sm"
              options={[
                { value: 'all', label: t('agent.filter.all'), testId: 'agent-status-all' },
                { value: 'enabled', label: t('agent.status.enabled'), testId: 'agent-status-enabled' },
                { value: 'disabled', label: t('agent.status.disabled'), testId: 'agent-status-disabled' },
              ]}
            />
            <Segmented
              value={view}
              onChange={setView}
              ariaLabel={t('agent.view.toggle')}
              size="sm"
              options={[
                {
                  value: 'table',
                  label: (
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <rect x="3" y="4" width="18" height="16" rx="2" />
                      <path d="M3 10h18M9 10v10" />
                    </svg>
                  ),
                  title: t('agent.view.table'),
                  testId: 'agent-view-table',
                },
                {
                  value: 'cards',
                  label: (
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <rect x="3" y="4" width="8" height="7" rx="1.5" />
                      <rect x="13" y="4" width="8" height="7" rx="1.5" />
                      <rect x="3" y="13" width="8" height="7" rx="1.5" />
                      <rect x="13" y="13" width="8" height="7" rx="1.5" />
                    </svg>
                  ),
                  title: t('agent.view.cards'),
                  testId: 'agent-view-cards',
                },
              ]}
            />
            <button type="button" className="s2-btn" onClick={() => navigate('/agent/new')}>
              {t('agent.action.create')}
            </button>
          </div>
        }
      />

      {listQuery.isPending && (
        <div className="s2-card s2-skeleton" role="status" aria-label={t('common.loading')}>
          {[1, 2, 3].map((n) => (
            <div key={n} className="s2-skeleton-row" />
          ))}
        </div>
      )}

      {listQuery.isError && (
        <div className="s2-card s2-error-state" role="alert">
          <p>{t('agent.load.error')}</p>
          <button type="button" className="s2-btn" onClick={() => void listQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {listQuery.isSuccess && (
        <div className="s2-db-body">
          {view === 'cards' && visibleRows.length > 0 ? (
            <div className="s2-agent-cards" data-testid="agent-cards">
                {visibleRows.map((row) => {
                  const editable = canEditAgent(row, userQuery.data);
                  const enabled = row.status === AGENT_STATUS_ENABLED;
                  const toolCount = countTools(row.toolConfig);
                  const isPublic = row.isOpen === 1;
                  return (
                    <div
                      key={row.id}
                      className="s2-agent-card"
                      data-testid={`agent-card-${row.id}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (row.id !== undefined) {
                          navigate(`/agent/${row.id}`);
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) {
                          return;
                        }
                        if ((event.key === 'Enter' || event.key === ' ') && row.id !== undefined) {
                          if (event.key === ' ') {
                            event.preventDefault();
                          }
                          navigate(`/agent/${row.id}`);
                        }
                      }}
                    >
                      <div className="s2-agent-card-head">
                        <div className="s2-agent-card-title-wrap">
                          <span className="s2-agent-avatar" aria-hidden="true">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <rect x="4" y="8" width="16" height="11" rx="3" />
                              <path d="M12 4v4" />
                              <circle cx="9" cy="13.5" r="1" fill="currentColor" />
                              <circle cx="15" cy="13.5" r="1" fill="currentColor" />
                            </svg>
                          </span>
                          <strong className="s2-agent-name">{row.name}</strong>
                          {row.configVersion != null && (
                            <span className="s2-badge s2-badge-muted">v{row.configVersion}</span>
                          )}
                        </div>
                        <input
                          type="checkbox"
                          className="s2-toggle"
                          role="switch"
                          aria-label={t('agent.toggle.aria', { name: row.name ?? '' })}
                          title={editable ? undefined : t('agent.toggle.noPerm')}
                          checked={enabled}
                          disabled={togglingId === row.id || !editable}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => void onToggle(row, event.target.checked)}
                        />
                      </div>
                      <p className="s2-agent-card-desc">{row.description}</p>
                      <div className="s2-agent-card-chips">
                        <span className="s2-badge s2-badge-muted">
                          {t('agent.toolsCount', { n: toolCount })}
                        </span>
                        <span className={`s2-badge ${isPublic ? 's2-badge-success' : 's2-badge-primary'}`}>
                          {isPublic ? t('agent.scope.public') : t('agent.scope.restricted')}
                        </span>
                      </div>
                      <div className="s2-agent-card-foot">
                        <span className="s2-hint">
                          {row.updatedBy ?? '-'} · {formatUpdatedAt(row.updatedAt)}
                        </span>
                        <div className="s2-agent-card-actions">
                          <button
                            type="button"
                            className="s2-link"
                            onClick={(event) => {
                              event.stopPropagation();
                              if (row.id !== undefined) {
                                navigate(`/agent/${row.id}`);
                              }
                            }}
                          >
                            {t('agent.action.configure')}
                          </button>
                          <button
                            type="button"
                            className="s2-link s2-link-danger"
                            title={editable ? undefined : t('agent.toggle.noPerm')}
                            disabled={!editable || deletingId === row.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              setDeleteTarget(row);
                            }}
                          >
                            {t('agent.delete.label')}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : (
            <div className="s2-card s2-table-wrap">
              {visibleRows.length === 0 ? (
                <div className="s2-empty">
                  <p>{t('agent.empty')}</p>
                  <button type="button" className="s2-btn" onClick={() => navigate('/agent/new')}>
                    {t('agent.action.create')}
                  </button>
                </div>
              ) : (
                <table className="s2-table">
                <thead>
                  <tr>
                    <th className="s2-col-id">ID</th>
                    <th>{t('agent.col.name')}</th>
                    <th>{t('agent.col.description')}</th>
                    <th>{t('agent.col.capabilities')}</th>
                    <th>{t('agent.col.status')}</th>
                    <th>{t('agent.col.updatedBy')}</th>
                    <th>{t('agent.col.updatedAt')}</th>
                    <th className="s2-col-action">{t('agent.col.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const editable = canEditAgent(row, userQuery.data);
                    const enabled = row.status === AGENT_STATUS_ENABLED;
                    const toolCount = countTools(row.toolConfig);
                    const isPublic = row.isOpen === 1;
                    return (
                      <tr
                        key={row.id}
                        className="s2-row-clickable"
                        onClick={() => {
                          if (row.id !== undefined) {
                            navigate(`/agent/${row.id}`);
                          }
                        }}
                      >
                        <td className="s2-col-id">{row.id}</td>
                        <td className="s2-agent-name">{row.name}</td>
                        <td className="s2-col-desc">{row.description}</td>
                        <td>
                          <div className="s2-agent-card-chips">
                            {row.configVersion != null && (
                              <span className="s2-badge s2-badge-muted">v{row.configVersion}</span>
                            )}
                            <span className="s2-badge s2-badge-muted">
                              {t('agent.toolsCount', { n: toolCount })}
                            </span>
                            <span className={`s2-badge ${isPublic ? 's2-badge-success' : 's2-badge-primary'}`}>
                              {isPublic ? t('agent.scope.public') : t('agent.scope.restricted')}
                            </span>
                          </div>
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="s2-toggle"
                            role="switch"
                            aria-label={t('agent.toggle.aria', { name: row.name ?? '' })}
                            title={editable ? undefined : t('agent.toggle.noPerm')}
                            checked={enabled}
                            disabled={togglingId === row.id || !editable}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => void onToggle(row, event.target.checked)}
                          />
                          <span className="s2-status-text">
                            {enabled ? t('agent.status.enabled') : t('agent.status.disabled')}
                          </span>
                        </td>
                        <td>{row.updatedBy ?? '-'}</td>
                        <td>{formatUpdatedAt(row.updatedAt)}</td>
                        <td className="s2-col-action">
                          <button
                            type="button"
                            className="s2-link s2-link-danger"
                            title={editable ? undefined : t('agent.toggle.noPerm')}
                            disabled={!editable || deletingId === row.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              setDeleteTarget(row);
                            }}
                          >
                            {t('agent.delete.label')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              )}
            </div>
          )}
        </div>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deletingId !== null}
          ariaLabel={t('agent.delete.title')}
          dialogTestId="agent-delete-modal"
        >
          <header className="s2-sql-head">
            <h2 className="s2-sql-title">{t('agent.delete.title')}</h2>
            <button
              type="button"
              className="s2-link"
              disabled={deletingId !== null}
              onClick={() => setDeleteTarget(null)}
              aria-label={t('database.action.cancel')}
            >
              ✕
            </button>
          </header>
          <div className="s2-modal-body">
            <p className="s2-json-hint">
              {t('agent.delete.cascade', { name: deleteTarget.name ?? '' })}
            </p>
          </div>
          <footer className="s2-editor-foot">
            <button
              type="button"
              className="s2-btn s2-btn-danger"
              disabled={deletingId !== null}
              onClick={() => void onDelete()}
            >
              {deletingId !== null ? t('agent.delete.doing') : t('agent.delete.confirm')}
            </button>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              disabled={deletingId !== null}
              onClick={() => setDeleteTarget(null)}
            >
              {t('database.action.cancel')}
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出(router.tsx);测试用具名导出。
export default AgentListPage;
