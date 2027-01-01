// 术语管理页签(切片 p4a-1;mockup §3.2 ③:快速添加+搜索+勾选批量删除两步+行内编辑模态;
// 保存体恰五键{name,domainId,description,alias[,id]},搜索走后端 queryKey like;
// relatedMetrics/relateDimensions 旧版 UI 未暴露,不写)。
import { useEffect, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { reportAction } from '../telemetry/telemetry';
import { deleteTerms, getTermList, saveTerm } from './api';
import type { TermRow } from './api';
import {
  aliasToText,
  collectTermIds,
  formatUpdatedAt,
  termSaveBody,
  validateTermDraft,
} from './domain-logic';

export type TermTabProps = {
  domainId: number;
  /** 域 hasEditPermission 门控(legacy Detail.tsx 同语义)。 */
  editable: boolean;
};

type TermDraft = { name: string; aliasText: string; description: string };

const emptyDraft: TermDraft = { name: '', aliasText: '', description: '' };

export function TermTab({ domainId, editable }: TermTabProps) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const [queryKey, setQueryKey] = useState('');
  const [quick, setQuick] = useState<TermDraft>(emptyDraft);
  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent).detail === 'termManage') {
        document.querySelector<HTMLInputElement>('[data-testid="term-quick-name"]')?.focus();
      }
    };
    window.addEventListener('s2-domain-primary', handler);
    return () => window.removeEventListener('s2-domain-primary', handler);
  }, []);
  const [quickError, setQuickError] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<number[]>([]);
  const [editing, setEditing] = useState<{ row: TermRow; draft: TermDraft } | null>(null);
  const [modalError, setModalError] = useState<Record<string, string>>({});
  /** 两步删除(deleteTarget=单行,null+batch=true=勾选批量)。 */
  const [deleteTarget, setDeleteTarget] = useState<{ ids: number[]; count: number } | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** 保存提交态(快速添加/编辑模态共用;P3-3/P3-4 手写提交态同款,不引 useMutation)。 */
  const [saving, setSaving] = useState(false);

  const listQuery = useQuery({
    queryKey: ['domain', 'terms', domainId, queryKey],
    queryFn: () => getTermList(domainId, queryKey || undefined),
  });

  useEffect(() => {
    if (listQuery.isError) {
      reportAction('domain.term.load', 'fail');
    }
  }, [listQuery.isError]);

  const rows = listQuery.data ?? [];
  const allIds = collectTermIds(rows);
  const allChecked = allIds.length > 0 && allIds.every((id) => checked.includes(id));

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['domain', 'terms', domainId] });

  const doSave = async (row: TermRow | null, draft: TermDraft) => {
    if (saving) {
      return;
    }
    setSaving(true);
    try {
      await saveTerm(termSaveBody(row ?? { domainId }, draft));
      reportAction('domain.term.save', 'success');
      message.success(t('domain.term.save.success'));
      if (row) {
        setEditing(null);
      } else {
        setQuick(emptyDraft);
        setQuickError({});
      }
      await queryClient.invalidateQueries({ queryKey: ['domain', 'terms', domainId] });
      await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
    } catch {
      reportAction('domain.term.save', 'fail');
      message.error(t('domain.term.save.fail'));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!deleteTarget) {
      setDeleting(false);
    }
  }, [deleteTarget]);

  const doDelete = async () => {
    if (!deleteTarget || deleting) {
      return;
    }
    setDeleting(true);
    try {
      await deleteTerms(deleteTarget.ids);
      reportAction('domain.term.delete', 'success');
      message.success(t('domain.term.delete.success'));
      setChecked([]);
      setDeleteTarget(null);
      await invalidate();
      await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
    } catch {
      reportAction('domain.term.delete', 'fail');
      message.error(t('domain.term.delete.fail'));
    } finally {
      setDeleting(false);
    }
  };

  const submitQuick = () => {
    const errors = validateTermDraft(quick);
    setQuickError(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    void doSave(null, quick);
  };

  const submitModal = () => {
    if (!editing) {
      return;
    }
    const errors = validateTermDraft(editing.draft);
    setModalError(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    void doSave(editing.row, editing.draft);
  };

  return (
    <section className="s2-dataset-tab" data-testid="term-tab">
      <div className="s2-card s2-term-top-card">
        <div className="s2-term-top-head">
          <div>
            <h2 className="s2-qa-title">{t('domain.tab.termManage')}</h2>
            <p className="s2-hint">{t('domain.term.hint')}</p>
          </div>
          <input
            className="s2-input s2-qa-search"
            type="search"
            placeholder={t('domain.term.search')}
            aria-label={t('domain.term.search')}
            data-testid="term-search"
            value={queryKey}
            onChange={(event) => setQueryKey(event.target.value)}
          />
        </div>

        {editable && (
          <div className="s2-term-quick-sub">
            <span className="s2-field-label">{t('domain.term.quick.title')}</span>
            <input
              className="s2-input"
              type="text"
              placeholder={t('domain.term.quick.name')}
              aria-label={t('domain.term.quick.name')}
              data-testid="term-quick-name"
              value={quick.name}
              onChange={(event) => setQuick({ ...quick, name: event.target.value })}
            />
            <input
              className="s2-input"
              type="text"
              placeholder={t('domain.term.quick.alias')}
              aria-label={t('domain.term.quick.alias')}
              data-testid="term-quick-alias"
              value={quick.aliasText}
              onChange={(event) => setQuick({ ...quick, aliasText: event.target.value })}
            />
            <input
              className="s2-input"
              type="text"
              placeholder={t('domain.term.quick.desc')}
              aria-label={t('domain.term.quick.desc')}
              data-testid="term-quick-desc"
              value={quick.description}
              onChange={(event) => setQuick({ ...quick, description: event.target.value })}
            />
            <button
              type="button"
              className="s2-btn"
              data-testid="term-quick-add"
              disabled={saving}
              onClick={submitQuick}
            >
              {t('domain.term.quick.add')}
            </button>
          </div>
        )}
        {quickError.name && (
          <p className="s2-field-error" data-testid="term-quick-error">{t('domain.term.quick.name.required')}</p>
        )}

        {checked.length > 0 && (
          <div className="s2-batch-bar s2-batch-bar-accent" data-testid="term-batch-bar">
            <span className="s2-badge s2-badge-primary" data-testid="term-batch-count">
              {t('domain.term.batch.selected').replace('{n}', String(checked.length))}
            </span>
            <div className="s2-ds-actions">
              <button type="button" className="s2-btn s2-btn-secondary" data-testid="term-batch-clear" onClick={() => setChecked([])}>
                {t('domain.term.batch.clear')}
              </button>
              {editable && (
                <button
                  type="button"
                  className="s2-btn s2-btn-danger"
                  data-testid="term-batch-delete"
                  onClick={() => setDeleteTarget({ ids: [...checked], count: checked.length })}
                >
                  {t('domain.term.batch.delete')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {listQuery.isLoading ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : listQuery.isError ? (
        <p className="s2-empty">{t('domain.term.load.error')}</p>
      ) : rows.length === 0 ? (
        <div className="s2-card">
          <p className="s2-empty" data-testid="term-empty">{t('domain.term.empty')}</p>
        </div>
      ) : (
        <div className="s2-card s2-table-wrap">
          <table className="s2-table">
            <thead>
              <tr>
                {editable && (
                  <th className="s2-col-check">
                    <input
                      type="checkbox"
                      aria-label={t('domain.term.col.check')}
                      data-testid="term-check-all"
                      checked={allChecked}
                      onChange={(event) =>
                        setChecked(event.target.checked ? allIds : [])
                      }
                    />
                  </th>
                )}
                <th>{t('domain.term.col.name')}</th>
                <th>{t('domain.term.col.alias')}</th>
                <th>{t('domain.term.col.desc')}</th>
                <th>{t('domain.term.col.creator')}</th>
                <th>{t('domain.term.col.updated')}</th>
                <th className="s2-col-action">{t('domain.term.col.action')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const id = row.id;
                const aliases = (row.alias ?? []).filter((item) => item.trim().length > 0);
                return (
                  <tr key={id ?? row.name} data-testid={`term-row-${id}`}>
                    {editable && (
                      <td className="s2-col-check">
                        {id != null && (
                          <input
                            type="checkbox"
                            aria-label={row.name ?? ''}
                            data-testid={`term-check-${id}`}
                            checked={checked.includes(id)}
                            onChange={(event) =>
                              setChecked((prev) =>
                                event.target.checked ? [...prev, id] : prev.filter((item) => item !== id),
                              )
                            }
                          />
                        )}
                      </td>
                    )}
                    <td>{row.name || '-'}</td>
                    <td className="s2-col-desc">
                      {aliases.length > 0 ? (
                        <div className="s2-term-aliases">
                          {aliases.map((item, idx) => (
                            <span key={`${item}-${idx}`} className="s2-badge s2-badge-muted">
                              {item}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="s2-hint">-</span>
                      )}
                    </td>
                    <td className="s2-col-desc">{row.description || '-'}</td>
                    <td>{row.createdBy || '-'}</td>
                    <td className="s2-col-desc">{formatUpdatedAt(row.updatedAt)}</td>
                    <td className="s2-col-action">
                      {editable && id != null && (
                        <span className="s2-ds-actions">
                          <button
                            type="button"
                            className="s2-link"
                            data-testid={`term-edit-${id}`}
                            onClick={() => {
                              setModalError({});
                              setEditing({
                                row,
                                draft: {
                                  name: row.name ?? '',
                                  aliasText: aliasToText(row.alias),
                                  description: row.description ?? '',
                                },
                              });
                            }}
                          >
                            {t('domain.term.row.edit')}
                          </button>
                          <button
                            type="button"
                            className="s2-link s2-link-danger"
                            data-testid={`term-delete-${id}`}
                            onClick={() => setDeleteTarget({ ids: [id], count: 1 })}
                          >
                            {t('domain.term.row.delete')}
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal
          open
          onClose={() => setEditing(null)}
          busy={saving}
          ariaLabel={t('domain.term.modal.edit')}
          testId="term-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('domain.term.modal.edit')}</p>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="term-modal-name">{t('domain.term.field.name')}</label>
              <input
                id="term-modal-name"
                className="s2-input"
                type="text"
                data-testid="term-modal-name"
                value={editing.draft.name}
                onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, name: event.target.value } })}
              />
              {modalError.name && <p className="s2-field-error">{t('domain.term.field.name.required')}</p>}
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="term-modal-alias">{t('domain.term.field.alias')}</label>
              <input
                id="term-modal-alias"
                className="s2-input"
                type="text"
                data-testid="term-modal-alias"
                value={editing.draft.aliasText}
                onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, aliasText: event.target.value } })}
              />
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="term-modal-desc">{t('domain.term.field.desc')}</label>
              <input
                id="term-modal-desc"
                className="s2-input"
                type="text"
                data-testid="term-modal-desc"
                value={editing.draft.description}
                onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, description: event.target.value } })}
              />
            </div>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn"
                data-testid="term-modal-save"
                disabled={saving}
                onClick={submitModal}
              >
                {t('database.action.confirm')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="term-modal-cancel"
                disabled={saving}
                onClick={() => setEditing(null)}
              >
                {t('database.action.cancel')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('domain.term.delete.title')}
          testId="term-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('domain.term.delete.title')}</p>
            <p className="s2-json-hint">{t('domain.term.delete.body').replace('{n}', String(deleteTarget.count))}</p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="term-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="term-delete-confirm"
                disabled={deleting}
                onClick={() => void doDelete()}
              >
                {deleting ? t('database.action.deleting') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default TermTab;
