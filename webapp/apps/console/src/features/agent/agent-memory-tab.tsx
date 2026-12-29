// 记忆管理页签(切片 p3-3,任务包 §1):服务端分页表格 + 四筛选 + 行编辑模态(ENABLED 行锁定)
// + 新增模态 + 批量删除两步;无版本条(旧版同款,记忆非版本化);非 admin 只读降级(UI 统一,
// 后端接口无 agent 级鉴权=现状挂账,任务包 §0.b-4/§8)。
// 红线:question/dbSchema/s2sql 内容只进 DOM 与保存请求体,不进遥测(只上报固定事件名)。
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMessage } from '../../shared/ui/toast';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNAgent } from '../../shared/i18n/zh-CN-agent';
import { Modal } from '../../shared/ui/modal';
import { Segmented } from '../../shared/ui/segmented';
import { reportAction } from '../telemetry/telemetry';
import {
  MEMORY_REVIEW_NEGATIVE,
  MEMORY_REVIEW_POSITIVE,
  MEMORY_STATUS_DISABLED,
  MEMORY_STATUS_ENABLED,
  MEMORY_STATUS_LABEL_KEYS,
  MEMORY_STATUS_PENDING,
  type MemoryReviewResult,
  type MemoryStatus,
} from './constants';
import {
  batchDeleteMemory,
  batchUpdateMemoryStatus,
  createMemory,
  getMemoryStatusCounts,
  pageMemories,
  updateMemory,
} from './api';
import type { ChatMemory } from './api';

// p3-3:本页签文案随懒加载 chunk 懒注册,不进首屏 bundle(总账 270KB 红线)。
registerMessages(zhCNAgent);

export type AgentMemoryTabProps = {
  agentId: number;
  editable: boolean;
};

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50, 100];
const REVIEW_VALUES: MemoryReviewResult[] = [MEMORY_REVIEW_POSITIVE, MEMORY_REVIEW_NEGATIVE];
const STATUS_VALUES: MemoryStatus[] = [MEMORY_STATUS_PENDING, MEMORY_STATUS_ENABLED, MEMORY_STATUS_DISABLED];

/** 行编辑保存体:恰可编字段 {id,status,humanReviewRet,humanReviewCmt,dbSchema,s2sql}(签字点 5)。 */
function buildUpdateBody(row: ChatMemory, form: EditFormState): Record<string, unknown> {
  return {
    id: row.id,
    status: form.status,
    humanReviewRet: form.humanReviewRet,
    humanReviewCmt: form.humanReviewCmt,
    dbSchema: form.dbSchema,
    s2sql: form.s2sql,
  };
}

type EditFormState = {
  status: MemoryStatus;
  humanReviewRet: MemoryReviewResult | null;
  humanReviewCmt: string;
  dbSchema: string;
  s2sql: string;
};

type CreateFormState = {
  question: string;
  dbSchema: string;
  s2sql: string;
  status: MemoryStatus;
};

export function AgentMemoryTab({ agentId, editable }: AgentMemoryTabProps) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [question, setQuestion] = useState('');
  const [status, setStatus] = useState('');
  const [llmReviewRet, setLlmReviewRet] = useState('');
  const [humanReviewRet, setHumanReviewRet] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [editing, setEditing] = useState<{ row: ChatMemory; form: EditFormState } | null>(null);
  const [creating, setCreating] = useState<CreateFormState | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const pageQuery = useQuery({
    queryKey: ['agent', 'memory', agentId, current, pageSize, question, status, llmReviewRet, humanReviewRet],
    queryFn: () =>
      pageMemories({
        current,
        pageSize,
        chatMemoryFilter: {
          agentId,
          question: question.trim() || undefined,
          status: status || undefined,
          llmReviewRet: llmReviewRet || undefined,
          humanReviewRet: humanReviewRet || undefined,
        },
      }),
  });
  const rows = useMemo(() => pageQuery.data?.list ?? [], [pageQuery.data]);
  const total = pageQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const statusCountsQuery = useQuery({
    queryKey: ['agent', 'memory', agentId, 'statusCounts'],
    queryFn: () => getMemoryStatusCounts(agentId),
    retry: false,
  });
  const counts = statusCountsQuery.data;

  const pageIds = useMemo(() => rows.map((row) => row.id).filter((id): id is number => id !== undefined), [rows]);
  const allChecked = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  const resetFilters = (patch: Partial<{ current: number; question: string; status: string; llmReviewRet: string; humanReviewRet: string }>) => {
    setCurrent(1);
    setSelectedIds([]);
    if (patch.question !== undefined) setQuestion(patch.question);
    if (patch.status !== undefined) setStatus(patch.status);
    if (patch.llmReviewRet !== undefined) setLlmReviewRet(patch.llmReviewRet);
    if (patch.humanReviewRet !== undefined) setHumanReviewRet(patch.humanReviewRet);
  };

  const refresh = () => queryClient.refetchQueries({ queryKey: ['agent', 'memory', agentId] });

  const openReview = (row: ChatMemory) => {
    setEditing({
      row,
      form: {
        status: (row.status as MemoryStatus) ?? MEMORY_STATUS_PENDING,
        humanReviewRet: (row.humanReviewRet as MemoryReviewResult | undefined) ?? null,
        humanReviewCmt: row.humanReviewCmt ?? '',
        dbSchema: row.dbSchema ?? '',
        s2sql: row.s2sql ?? '',
      },
    });
  };

  const onBatchStatus = async (nextStatus: 'ENABLED' | 'DISABLED') => {
    if (selectedIds.length === 0 || busy) {
      return;
    }
    setBusy(true);
    const start = Date.now();
    try {
      await batchUpdateMemoryStatus({ agentId, ids: selectedIds, status: nextStatus });
      reportAction('agent.memory_batch_status', 'success', Date.now() - start);
      void message.success(t('agent.memory.batchStatus.success', { n: selectedIds.length }));
      if (editing?.row.id !== undefined && selectedIds.includes(editing.row.id)) {
        setEditing(null);
      }
      setSelectedIds([]);
      await refresh();
    } catch (error) {
      reportAction('agent.memory_batch_status', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.memory.batchStatus.fail'));
    } finally {
      setBusy(false);
    }
  };

  const onSaveEdit = async () => {
    if (!editing || editing.row.id === undefined) {
      return;
    }
    setBusy(true);
    const start = Date.now();
    try {
      await updateMemory(buildUpdateBody(editing.row, editing.form));
      reportAction('agent.memory_edit', 'success', Date.now() - start);
      void message.success(t('agent.memory.edit.success'));
      setEditing(null);
      await refresh();
    } catch (error) {
      reportAction('agent.memory_edit', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.memory.edit.fail'));
    } finally {
      setBusy(false);
    }
  };

  const onCreate = async () => {
    if (!creating || !creating.question.trim()) {
      return;
    }
    setBusy(true);
    const start = Date.now();
    try {
      await createMemory({
        agentId,
        question: creating.question.trim(),
        dbSchema: creating.dbSchema,
        s2sql: creating.s2sql,
        status: creating.status,
      });
      reportAction('agent.memory_create', 'success', Date.now() - start);
      void message.success(t('agent.memory.create.success'));
      setCreating(null);
      await refresh();
    } catch (error) {
      reportAction('agent.memory_create', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.memory.create.fail'));
    } finally {
      setBusy(false);
    }
  };

  const onBatchDelete = async () => {
    setBusy(true);
    const start = Date.now();
    try {
      await batchDeleteMemory(selectedIds);
      reportAction('agent.memory_batch_delete', 'success', Date.now() - start);
      void message.success(t('agent.memory.delete.success', { n: selectedIds.length }));
      if (editing?.row.id !== undefined && selectedIds.includes(editing.row.id)) {
        setEditing(null);
      }
      if (current > 1 && pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id))) {
        setCurrent((prev) => Math.max(1, prev - 1));
      }
      setSelectedIds([]);
      setDeleteOpen(false);
      await refresh();
    } catch (error) {
      reportAction('agent.memory_batch_delete', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('agent.memory.delete.fail'));
    } finally {
      setBusy(false);
    }
  };

  const renderReview = (value: string | undefined) =>
    value ? (
      <span className={value === MEMORY_REVIEW_POSITIVE ? 's2-badge s2-badge-success' : 's2-badge s2-badge-warning'}>
        {value === MEMORY_REVIEW_POSITIVE ? t('agent.memory.review.positive') : t('agent.memory.review.negative')}
      </span>
    ) : (
      <span className="s2-hint">—</span>
    );

  const statusBadgeClass = (st?: string) =>
    st === MEMORY_STATUS_ENABLED
      ? 's2-badge s2-badge-success'
      : st === MEMORY_STATUS_DISABLED
        ? 's2-badge s2-badge-muted'
        : 's2-badge s2-badge-warning';

  const statusLabel = (st?: string) =>
    st === MEMORY_STATUS_ENABLED
      ? t('agent.memory.status.enabled')
      : st === MEMORY_STATUS_DISABLED
        ? t('agent.memory.status.disabled')
        : t('agent.memory.status.pending');

  return (
    <div className="s2-memory" data-testid="agent-memory-tab">
      {!editable && <p className="s2-hint">{t('agent.memory.readonly')}</p>}

      <div className="s2-card s2-memory-header" data-testid="agent-memory-filters">
        <div className="s2-memory-header-top">
          <div>
            <h2 className="s2-qa-title">{t('agent.memory.title')}</h2>
            <p className="s2-hint">{t('agent.memory.hint')}</p>
          </div>
          {editable && (
            <button
              type="button"
              className="s2-btn"
              data-testid="agent-memory-create"
              onClick={() =>
                setCreating({ question: '', dbSchema: '', s2sql: '', status: MEMORY_STATUS_PENDING })
              }
            >
              {t('agent.memory.create')}
            </button>
          )}
        </div>

        <div className="s2-memory-header-controls">
          <div className="s2-memory-status-group">
            <Segmented
              value={status}
              onChange={(next) => resetFilters({ status: next })}
              size="sm"
              options={[
                { value: '', label: t('agent.memory.filter.allStatus'), count: counts?.total },
                { value: MEMORY_STATUS_PENDING, label: t('agent.memory.status.pending'), count: counts?.pending },
                { value: MEMORY_STATUS_ENABLED, label: t('agent.memory.status.enabled'), count: counts?.enabled },
                { value: MEMORY_STATUS_DISABLED, label: t('agent.memory.status.disabled'), count: counts?.disabled },
              ]}
            />
            <select
              className="s2-sr-only"
              aria-label={t('agent.memory.filter.status')}
              value={status}
              onChange={(event) => resetFilters({ status: event.target.value })}
            >
              <option value="">{t('agent.memory.filter.allStatus')}</option>
              {STATUS_VALUES.map((value) => (
                <option key={value} value={value}>
                  {t(`agent.memory.status.${MEMORY_STATUS_LABEL_KEYS[value]}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="s2-memory-filter-inputs">
            <input
              className="s2-input s2-qa-search"
              type="search"
              placeholder={t('agent.memory.filter.question')}
              aria-label={t('agent.memory.filter.question')}
              value={question}
              onChange={(event) => resetFilters({ question: event.target.value })}
            />
            <select
              className="s2-input"
              aria-label={t('agent.memory.filter.llmReview')}
              value={llmReviewRet}
              onChange={(event) => resetFilters({ llmReviewRet: event.target.value })}
            >
              <option value="">{t('agent.memory.filter.allLlm')}</option>
              {REVIEW_VALUES.map((value) => (
                <option key={value} value={value}>
                  {value === MEMORY_REVIEW_POSITIVE ? t('agent.memory.review.positive') : t('agent.memory.review.negative')}
                </option>
              ))}
            </select>
            <select
              className="s2-input"
              aria-label={t('agent.memory.filter.humanReview')}
              value={humanReviewRet}
              onChange={(event) => resetFilters({ humanReviewRet: event.target.value })}
            >
              <option value="">{t('agent.memory.filter.allHuman')}</option>
              {REVIEW_VALUES.map((value) => (
                <option key={value} value={value}>
                  {value === MEMORY_REVIEW_POSITIVE ? t('agent.memory.review.positive') : t('agent.memory.review.negative')}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {editable && selectedIds.length > 0 && (
        <div className="s2-memory-batch-bar" data-testid="agent-memory-batch-bar">
          <span className="s2-badge s2-badge-primary">
            {t('agent.memory.selectedCount', { n: selectedIds.length })}
          </span>
          <div className="s2-memory-batch-actions">
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              data-testid="agent-memory-batch-enable"
              disabled={busy}
              onClick={() => void onBatchStatus(MEMORY_STATUS_ENABLED)}
            >
              {t('agent.memory.batchEnable')}
            </button>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              data-testid="agent-memory-batch-disable"
              disabled={busy}
              onClick={() => void onBatchStatus(MEMORY_STATUS_DISABLED)}
            >
              {t('agent.memory.batchDisable')}
            </button>
            <button
              type="button"
              className="s2-btn s2-btn-danger"
              data-testid="agent-memory-batch-delete"
              disabled={busy}
              onClick={() => setDeleteOpen(true)}
            >
              {t('agent.memory.batchDelete', { n: selectedIds.length })}
            </button>
          </div>
        </div>
      )}

      <div className="s2-memory-workbench">
        <div className="s2-memory-list-col">
          {pageQuery.isPending ? (
            <div className="s2-card s2-skeleton" role="status" aria-label={t('common.loading')}>
              {[1, 2, 3].map((n) => (
                <div key={n} className="s2-skeleton-row" />
              ))}
            </div>
          ) : pageQuery.isError ? (
            <div className="s2-card s2-error-state" role="alert">
              <p>{t('agent.memory.load.error')}</p>
              <button type="button" className="s2-btn" onClick={() => void pageQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : rows.length === 0 ? (
            <div className="s2-card s2-error-state">
              <p>{t('agent.memory.empty')}</p>
            </div>
          ) : (
            <div className="s2-card s2-table-wrap">
              <table className="s2-table" data-testid="agent-memory-table">
                <thead>
                  <tr>
                    {editable && (
                      <th scope="col">
                        <input
                          type="checkbox"
                          aria-label={t('agent.memory.select.all')}
                          checked={allChecked}
                          onChange={(event) =>
                            setSelectedIds(
                              event.target.checked
                                ? [...new Set([...selectedIds, ...pageIds])]
                                : selectedIds.filter((id) => !pageIds.includes(id)),
                            )
                          }
                        />
                      </th>
                    )}
                    <th scope="col">{t('agent.memory.col.question')}</th>
                    <th scope="col">{t('agent.memory.col.review')}</th>
                    <th scope="col">{t('agent.memory.col.status')}</th>
                    <th scope="col">{t('agent.memory.col.updatedAt')}</th>
                    {editable && <th scope="col">{t('agent.memory.col.action')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const active = editing?.row.id === row.id;
                    return (
                      <tr
                        key={row.id}
                        className={[
                          editable ? 's2-row-clickable' : '',
                          active ? 's2-row-active' : '',
                        ]
                          .filter(Boolean)
                          .join(' ') || undefined}
                        onClick={() => {
                          if (editable) {
                            openReview(row);
                          }
                        }}
                      >
                        {editable && (
                          <td onClick={(event) => event.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label={`${t('agent.memory.select.row')} ${row.id}`}
                              checked={row.id !== undefined && selectedIds.includes(row.id)}
                              onChange={(event) =>
                                setSelectedIds((prev) =>
                                  event.target.checked && row.id !== undefined
                                    ? [...prev, row.id]
                                    : prev.filter((id) => id !== row.id),
                                )
                              }
                            />
                          </td>
                        )}
                        <td>
                          <div className="s2-memory-q">{row.question}</div>
                          {row.s2sql && <div className="s2-mono s2-memory-sql-snippet">{row.s2sql}</div>}
                        </td>
                        <td>
                          <div className="s2-memory-review-pair">
                            {renderReview(row.llmReviewRet)}
                            {renderReview(row.humanReviewRet)}
                          </div>
                        </td>
                        <td>
                          <span className={statusBadgeClass(row.status)}>
                            {statusLabel(row.status)}
                          </span>
                        </td>
                        <td>
                          {row.updatedBy ? `${row.updatedBy} · ` : ''}
                          {row.updatedAt ?? '—'}
                        </td>
                        {editable && (
                          <td onClick={(event) => event.stopPropagation()}>
                            <button
                              type="button"
                              className="s2-link"
                              onClick={() => openReview(row)}
                            >
                              {t('agent.memory.edit')}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="s2-memory-pager" data-testid="agent-memory-pager">
            <select
              className="s2-input s2-memory-pagesize"
              aria-label={t('agent.memory.pagesize')}
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setCurrent(1);
                setSelectedIds([]);
              }}
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            <span>
              {t('agent.memory.page', { current, total: totalPages, count: total })}
            </span>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              disabled={current <= 1}
              onClick={() => {
                setSelectedIds([]);
                setCurrent((prev) => Math.max(1, prev - 1));
              }}
            >
              {t('agent.memory.prev')}
            </button>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              disabled={current >= totalPages}
              onClick={() => {
                setSelectedIds([]);
                setCurrent((prev) => Math.min(totalPages, prev + 1));
              }}
            >
              {t('agent.memory.next')}
            </button>
          </div>
        </div>

        <aside className="s2-memory-inspector">
          {editing ? (
            <div className="s2-card s2-memory-panel" data-testid="agent-memory-edit-modal">
              <header className="s2-sql-head">
                <div className="s2-memory-panel-title">
                  <h3 className="s2-sql-title">{t('agent.memory.editModal.title')}</h3>
                  <span className={statusBadgeClass(editing.row.status)}>
                    {statusLabel(editing.row.status)}
                  </span>
                </div>
                <button
                  type="button"
                  className="s2-link"
                  onClick={() => setEditing(null)}
                  aria-label={t('database.action.cancel')}
                >
                  ✕
                </button>
              </header>

              <p className="s2-memory-panel-question">{editing.row.question}</p>

              {editing.row.status === MEMORY_STATUS_ENABLED && (
                <p className="s2-alert-warn" role="note">{t('agent.memory.editModal.locked')}</p>
              )}

              <div className="s2-memory-llm-block">
                <span className="s2-field-label">{t('agent.memory.llmBlock')}</span>
                <div className="s2-memory-review-pair">
                  {renderReview(editing.row.llmReviewRet)}
                  {editing.row.llmReviewCmt && <span className="s2-hint">{editing.row.llmReviewCmt}</span>}
                </div>
              </div>

              <div className="s2-field-row">
                <label className="s2-field">
                  <span className="s2-field-label">{t('agent.memory.col.status')}</span>
                  <select
                    className="s2-input"
                    aria-label={t('agent.memory.col.status')}
                    value={editing.form.status}
                    disabled={!editable || busy || editing.row.status === MEMORY_STATUS_ENABLED}
                    onChange={(event) =>
                      setEditing((prev) => (prev ? { ...prev, form: { ...prev.form, status: event.target.value as MemoryStatus } } : prev))
                    }
                  >
                    {STATUS_VALUES.map((value) => (
                      <option key={value} value={value}>
                        {t(`agent.memory.status.${MEMORY_STATUS_LABEL_KEYS[value]}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="s2-field">
                  <span className="s2-field-label">{t('agent.memory.col.humanReview')}</span>
                  <select
                    className="s2-input"
                    aria-label={t('agent.memory.col.humanReview')}
                    value={editing.form.humanReviewRet ?? ''}
                    disabled={!editable || busy || editing.row.status === MEMORY_STATUS_ENABLED}
                    onChange={(event) =>
                      setEditing((prev) =>
                        prev
                          ? {
                              ...prev,
                              form: {
                                ...prev.form,
                                humanReviewRet: (event.target.value || null) as MemoryReviewResult | null,
                              },
                            }
                          : prev,
                      )
                    }
                  >
                    <option value="">{t('agent.memory.review.unset')}</option>
                    {REVIEW_VALUES.map((value) => (
                      <option key={value} value={value}>
                        {value === MEMORY_REVIEW_POSITIVE ? t('agent.memory.review.positive') : t('agent.memory.review.negative')}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="s2-field">
                <span className="s2-field-label">{t('agent.memory.field.humanReviewCmt')}</span>
                <input
                  className="s2-input"
                  aria-label={t('agent.memory.field.humanReviewCmt')}
                  value={editing.form.humanReviewCmt}
                  disabled={!editable || busy || editing.row.status === MEMORY_STATUS_ENABLED}
                  onChange={(event) =>
                    setEditing((prev) => (prev ? { ...prev, form: { ...prev.form, humanReviewCmt: event.target.value } } : prev))
                  }
                />
              </label>
              <label className="s2-field">
                <span className="s2-field-label">{t('agent.memory.field.dbSchema')}</span>
                <textarea
                  className="s2-input s2-textarea s2-mono"
                  rows={3}
                  aria-label={t('agent.memory.field.dbSchema')}
                  value={editing.form.dbSchema}
                  disabled={!editable || busy || editing.row.status === MEMORY_STATUS_ENABLED}
                  onChange={(event) =>
                    setEditing((prev) => (prev ? { ...prev, form: { ...prev.form, dbSchema: event.target.value } } : prev))
                  }
                />
              </label>
              <label className="s2-field">
                <span className="s2-field-label">{t('agent.memory.field.s2sql')}</span>
                <textarea
                  className="s2-input s2-textarea s2-mono"
                  rows={4}
                  aria-label={t('agent.memory.field.s2sql')}
                  value={editing.form.s2sql}
                  disabled={!editable || busy || editing.row.status === MEMORY_STATUS_ENABLED}
                  onChange={(event) =>
                    setEditing((prev) => (prev ? { ...prev, form: { ...prev.form, s2sql: event.target.value } } : prev))
                  }
                />
              </label>

              <footer className="s2-editor-foot">
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  disabled={busy}
                  onClick={() => setEditing(null)}
                >
                  {t('database.action.cancel')}
                </button>
                <button
                  type="button"
                  className="s2-btn"
                  data-testid="agent-memory-edit-save"
                  disabled={!editable || busy || editing.row.status === MEMORY_STATUS_ENABLED}
                  onClick={() => void onSaveEdit()}
                >
                  {busy ? t('agent.editor.saving') : t('agent.editor.save')}
                </button>
              </footer>
            </div>
          ) : (
            <div className="s2-card s2-memory-idle">
              <p className="s2-usermgmt-idle-title">{t('agent.memory.workbench.idle.title')}</p>
              <p className="s2-hint">
                {editable ? t('agent.memory.workbench.idle.desc') : t('agent.memory.workbench.idle.readonly')}
              </p>
            </div>
          )}
        </aside>
      </div>

      {creating && (
        <Modal
          open
          onClose={() => setCreating(null)}
          busy={busy}
          ariaLabel={t('agent.memory.createModal.title')}
          dialogTestId="agent-memory-create-modal"
        >
          <header className="s2-sql-head">
              <h2 className="s2-sql-title">{t('agent.memory.createModal.title')}</h2>
              <button
                type="button"
                className="s2-link"
                onClick={() => setCreating(null)}
                aria-label={t('database.action.cancel')}
              >
                ✕
              </button>
            </header>
            <div className="s2-modal-body">
              <label className="s2-field">
                <span className="s2-field-label">{t('agent.memory.col.question')} *</span>
                <input
                  className="s2-input"
                  aria-label={t('agent.memory.col.question')}
                  value={creating.question}
                  disabled={busy}
                  onChange={(event) => setCreating((prev) => (prev ? { ...prev, question: event.target.value } : prev))}
                />
              </label>
              <label className="s2-field">
                <span className="s2-field-label">{t('agent.memory.field.dbSchema')}</span>
                <textarea
                  className="s2-input s2-textarea"
                  rows={3}
                  aria-label={t('agent.memory.field.dbSchema')}
                  value={creating.dbSchema}
                  disabled={busy}
                  onChange={(event) => setCreating((prev) => (prev ? { ...prev, dbSchema: event.target.value } : prev))}
                />
              </label>
              <label className="s2-field">
                <span className="s2-field-label">{t('agent.memory.field.s2sql')}</span>
                <textarea
                  className="s2-input s2-textarea"
                  rows={4}
                  aria-label={t('agent.memory.field.s2sql')}
                  value={creating.s2sql}
                  disabled={busy}
                  onChange={(event) => setCreating((prev) => (prev ? { ...prev, s2sql: event.target.value } : prev))}
                />
              </label>
              <label className="s2-field">
                <span className="s2-field-label">{t('agent.memory.col.status')}</span>
                <select
                  className="s2-input"
                  aria-label={t('agent.memory.col.status')}
                  value={creating.status}
                  disabled={busy}
                  onChange={(event) =>
                    setCreating((prev) => (prev ? { ...prev, status: event.target.value as MemoryStatus } : prev))
                  }
                >
                  {STATUS_VALUES.map((value) => (
                    <option key={value} value={value}>
                      {t(`agent.memory.status.${MEMORY_STATUS_LABEL_KEYS[value]}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <footer className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn"
                data-testid="agent-memory-create-save"
                disabled={busy || !creating.question.trim()}
                onClick={() => void onCreate()}
              >
                {busy ? t('agent.editor.saving') : t('agent.editor.save')}
              </button>
              <button type="button" className="s2-btn s2-btn-secondary" disabled={busy} onClick={() => setCreating(null)}>
                {t('database.action.cancel')}
              </button>
            </footer>
        </Modal>
      )}

      {deleteOpen && (
        <Modal
          open
          onClose={() => setDeleteOpen(false)}
          busy={busy}
          ariaLabel={t('agent.memory.deleteModal.title')}
          dialogTestId="agent-memory-delete-modal"
        >
          <header className="s2-sql-head">
              <h2 className="s2-sql-title">{t('agent.memory.deleteModal.title')}</h2>
              <button
                type="button"
                className="s2-link"
                onClick={() => setDeleteOpen(false)}
                aria-label={t('database.action.cancel')}
              >
                ✕
              </button>
            </header>
            <div className="s2-modal-body">
              <p className="s2-json-hint">{t('agent.memory.deleteModal.body', { n: selectedIds.length })}</p>
            </div>
            <footer className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn"
                data-testid="agent-memory-delete-confirm"
                disabled={busy}
                onClick={() => void onBatchDelete()}
              >
                {t('database.action.delete')}
              </button>
              <button type="button" className="s2-btn s2-btn-secondary" disabled={busy} onClick={() => setDeleteOpen(false)}>
                {t('database.action.cancel')}
              </button>
            </footer>
        </Modal>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default AgentMemoryTab;
