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
import { MoreMenu } from '../../shared/ui/more-menu';
import { reportAction } from '../telemetry/telemetry';
import { AGENT_STATUS_DISABLED, AGENT_STATUS_ENABLED } from './constants';
import { canEditAgent } from './permission';
import { deleteAgent, getCurrentUser, getAgentList, updateAgentNonVersionedFields } from './api';
import type { Agent } from './api';
import { formatUpdatedAt, formatUpdatedAtShort } from './format';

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
  /** VA-F28 决策 2:默认卡片；显式 view=table 仍可分享表格状态。 */
  const [view, setView] = useUrlParam<'table' | 'cards'>('view', 'cards', ['table', 'cards']);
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
    <div className="s2-db-page s2-agent-list-page">
      <PageHeader
        title={t('agent.title')}
        badge={
          listQuery.isSuccess ? (
            <span className="s2-badge s2-badge-primary s2-agent-summary">
              {t('agent.countSummary', { n: rows.length, enabled: enabledCount })}
            </span>
          ) : undefined
        }
        subtitle={t('agent.subtitle')}
        actions={
          <div className="s2-db-filters">
            <input
              className="s2-input s2-agent-search"
              placeholder={t('agent.search.placeholder')}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              aria-label={t('agent.search.placeholder')}
            />
            <Segmented
              value={statusFilter}
              onChange={setStatusFilter}
              ariaLabel={t('agent.filter.status')}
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
              options={[
                {
                  value: 'cards',
                  label: `⊞ ${t('agent.view.cards')}`,
                  title: t('agent.view.cards'),
                  testId: 'agent-view-cards',
                },
                {
                  value: 'table',
                  label: `☰ ${t('agent.view.table')}`,
                  title: t('agent.view.table'),
                  testId: 'agent-view-table',
                },
              ]}
            />
            <button type="button" className="s2-btn s2-agent-create" onClick={() => navigate('/agent/new')}>
              <span aria-hidden="true">＋</span>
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
                            {(row.name ?? '').slice(0, 2)}
                          </span>
                          <span className="s2-agent-card-title-text">
                            <strong className="s2-agent-name">{row.name}</strong>
                            <span className="s2-agent-category">{row.visualConfig?.categoryLabel ?? ''}</span>
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          className="s2-toggle s2-toggle-lg"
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
                        {row.configVersion != null ? (
                          <span className="s2-status-dot s2-status-dot-success">
                            {t('agent.version.active', { version: row.configVersion })}
                          </span>
                        ) : (
                          <span className="s2-badge s2-badge-muted">{t('agent.version.unpublished')}</span>
                        )}
                        <span className="s2-badge s2-badge-muted">
                          {t('agent.toolsCount', { n: toolCount })}
                        </span>
                        <span className="s2-badge s2-badge-muted">
                          {t('agent.memoryCount', { n: row.memoryCount ?? 0 })}
                        </span>
                        <span className="s2-badge s2-badge-neutral">
                          {isPublic ? t('agent.scope.public') : t('agent.scope.restricted')}
                        </span>
                      </div>
                      <div className="s2-agent-card-foot">
                        <span className="s2-agent-updated">
                          {row.updatedBy ?? '-'} · {formatUpdatedAtShort(row.updatedAt)}
                        </span>
                        <div className="s2-agent-card-actions">
                          <button
                            type="button"
                            className="s2-btn s2-btn-secondary s2-agent-card-action"
                            disabled={!enabled}
                            title={enabled ? undefined : t('agent.action.dialogueDisabled')}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (row.id !== undefined && enabled) {
                                navigate(`/chat?agentId=${row.id}`);
                              }
                            }}
                          >
                            {t('agent.action.dialogue')}
                          </button>
                          <button
                            type="button"
                            className="s2-btn s2-agent-card-action s2-agent-card-configure"
                            onClick={(event) => {
                              event.stopPropagation();
                              if (row.id !== undefined) {
                                navigate(`/agent/${row.id}`);
                              }
                            }}
                          >
                            {t('agent.action.configure')}
                          </button>
                          {editable && (
                            <MoreMenu
                              label={t('common.more')}
                              testId={`agent-more-${row.id}`}
                              items={[
                                {
                                  label: t('agent.delete.label'),
                                  danger: true,
                                  testId: `agent-delete-${row.id}`,
                                  disabled: deletingId === row.id,
                                  onClick: () => setDeleteTarget(row),
                                },
                              ]}
                            />
                          )}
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
                <table className="s2-table s2-agent-table">
                <thead>
                  <tr>
                    <th className="s2-agent-col-name">{t('agent.col.nameDescription')}</th>
                    <th className="s2-agent-col-capability">{t('agent.col.capabilities')}</th>
                    <th className="s2-agent-col-scope">{t('agent.col.scope')}</th>
                    <th className="s2-agent-col-status">{t('agent.col.status')}</th>
                    <th className="s2-agent-col-updated">{t('agent.col.updatedInfo')}</th>
                    <th className="s2-agent-col-action">{t('agent.col.action')}</th>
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
                        <td className="s2-agent-col-name">
                          <div className="s2-agent-table-name">{row.name}</div>
                          <div className="s2-agent-table-desc">{row.description}</div>
                        </td>
                        <td className="s2-agent-col-capability">
                          <div className="s2-agent-card-chips">
                            {row.configVersion != null ? (
                              <span className="s2-status-dot s2-status-dot-success">v{row.configVersion}</span>
                            ) : (
                              <span className="s2-badge s2-badge-muted">{t('agent.version.unpublished')}</span>
                            )}
                            <span className="s2-badge s2-badge-muted">
                              {t('agent.capabilityCount', {
                                tools: toolCount,
                                memories: row.memoryCount ?? 0,
                              })}
                            </span>
                          </div>
                        </td>
                        <td className="s2-agent-col-scope">
                          <span className="s2-badge s2-badge-neutral">
                            {isPublic ? t('agent.scope.public') : t('agent.scope.restricted')}
                          </span>
                        </td>
                        <td className="s2-agent-col-status">
                          <input
                            type="checkbox"
                            className="s2-toggle s2-toggle-lg"
                            role="switch"
                            aria-label={t('agent.toggle.aria', { name: row.name ?? '' })}
                            title={editable ? undefined : t('agent.toggle.noPerm')}
                            checked={enabled}
                            disabled={togglingId === row.id || !editable}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => void onToggle(row, event.target.checked)}
                          />
                        </td>
                        <td className="s2-agent-col-updated">
                          {row.updatedBy ?? '-'} · {formatUpdatedAt(row.updatedAt)}
                        </td>
                        <td className="s2-agent-col-action">
                          <div className="s2-agent-table-actions">
                            <button
                              type="button"
                              className="s2-link s2-agent-table-dialogue"
                              disabled={!enabled}
                              title={enabled ? undefined : t('agent.action.dialogueDisabled')}
                              onClick={(event) => {
                                event.stopPropagation();
                                if (row.id !== undefined && enabled) {
                                  navigate(`/chat?agentId=${row.id}`);
                                }
                              }}
                            >
                              {t('agent.action.dialogue')}
                            </button>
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
                            {editable && (
                              <MoreMenu
                                label={t('common.more')}
                                testId={`agent-more-${row.id}`}
                                items={[
                                  {
                                    label: t('agent.delete.label'),
                                    danger: true,
                                    testId: `agent-delete-${row.id}`,
                                    disabled: deletingId === row.id,
                                    onClick: () => setDeleteTarget(row),
                                  },
                                ]}
                              />
                            )}
                          </div>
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
