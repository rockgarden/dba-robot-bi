// 语义建模·模型详情·维度页签(切片 p4b-3;mockup smModelDetail 维度页签锚点)。
// 列表=legacy ClassDimensionTable 服务端分页(queryDimension POST {current,pageSize,key,
// sensitiveLevel,modelId,modelIds 双键})+行多选批量组(启停/删除/敏感度;tag 导出 SHOW_TAG=false
// 不迁;创建按钮 legacy 注释死代码不迁,创建入口=无——任务包签字点 2)。
// 提交态手写(禁 useMutation);删除两步模态;invalidate 替代 legacy 硬刷。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNDimension } from '../../shared/i18n/zh-CN-dimension';
import { Modal } from '../../shared/ui/modal';
import { Switch } from '../../shared/ui/switch';
import { MoreMenu } from '../../shared/ui/more-menu';
import { reportAction } from '../telemetry/telemetry';
import {
  batchUpdateDimensionSensitiveLevel,
  batchUpdateDimensionStatus,
  deleteDimension,
  queryDimensionPage,
} from './api';
import type { DimensionRow } from './api';
import { SENSITIVE_LEVELS, formatUpdatedAt } from './dimension-logic';
import { DimensionValueModal } from './dimension-value-modal';

// 维度域字典懒注册(i18n 第七刀;registerMessages 合并语义幂等)。
registerMessages(zhCNDimension);

const PAGE_SIZE = 20;
/** StatusEnum(与 P4a-1/domain、P4b-1/model 勘误一致:1 在线/2 停用/3 删除)。 */
const STATUS_ONLINE = 1;
const STATUS_OFFLINE = 2;

export type DimensionListTabProps = {
  domainId: number;
  modelId: number;
  /** 模型 hasEditPermission 门控(行级同门控,legacy 列表整页同权)。 */
  editable: boolean;
  onTotalChange?: (total: number) => void;
};

export function DimensionListTab({ domainId, modelId, editable, onTotalChange }: DimensionListTabProps) {
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [sensitiveLevel, setSensitiveLevel] = useState<number | ''>('');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<DimensionRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [valueTarget, setValueTarget] = useState<DimensionRow | null>(null);

  const listQuery = useQuery({
    queryKey: ['dimension', 'list', modelId, page, PAGE_SIZE, keyword, sensitiveLevel],
    queryFn: () =>
      queryDimensionPage({
        current: page,
        pageSize: PAGE_SIZE,
        key: keyword || undefined,
        sensitiveLevel: sensitiveLevel === '' ? undefined : sensitiveLevel,
        modelId,
        modelIds: [modelId],
      }),
  });

  useEffect(() => {
    if (listQuery.isError) {
      reportAction('dimension.load', 'fail');
    }
  }, [listQuery.isError]);

  const rows = useMemo(() => listQuery.data?.list ?? [], [listQuery.data]);
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    if (listQuery.isSuccess && !keyword && sensitiveLevel === '') {
      onTotalChange?.(total);
    }
  }, [listQuery.isSuccess, keyword, sensitiveLevel, total, onTotalChange]);

  // 筛选/翻页变化时清空勾选(跨页勾选语义不保留,legacy 全选仅当前页)
  useEffect(() => {
    setSelectedIds([]);
  }, [modelId, keyword, sensitiveLevel, page]);

  const toggleSelect = (id: number, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((item) => item !== id),
    );
  };
  const allSelected =
    rows.length > 0 && rows.every((row) => row.id != null && selectedIds.includes(row.id));
  const toggleSelectAll = () => {
    const rowIds = rows.map((row) => row.id).filter((id): id is number => id != null);
    setSelectedIds(allSelected ? [] : [...new Set([...selectedIds, ...rowIds])]);
  };

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['dimension', 'list'] });

  const onToggle = async (row: DimensionRow) => {
    if (row.id == null || busyId != null) {
      return;
    }
    setBusyId(row.id);
    try {
      const nextStatus = row.status === STATUS_ONLINE ? STATUS_OFFLINE : STATUS_ONLINE;
      await batchUpdateDimensionStatus([row.id], nextStatus);
      reportAction('dimension.toggle', 'success');
      message.success(t('dimension.toggle.success'));
      await invalidate();
    } catch {
      reportAction('dimension.toggle', 'fail');
      message.error(t('dimension.toggle.fail'));
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    if (!deleteTarget) {
      setDeleting(false);
    }
  }, [deleteTarget]);

  const doDelete = async () => {
    if (!deleteTarget?.id || deleting) {
      return;
    }
    setDeleting(true);
    try {
      await deleteDimension(deleteTarget.id);
      reportAction('dimension.delete', 'success');
      message.success(t('dimension.delete.success'));
      setDeleteTarget(null);
      await invalidate();
    } catch {
      reportAction('dimension.delete', 'fail');
      message.error(t('dimension.delete.fail'));
    } finally {
      setDeleting(false);
    }
  };

  /** 批量动作统一壳:手写提交态+reportAction+invalidate。 */
  const runBatch = async (action: string, run: () => Promise<unknown>, successTip: string) => {
    if (batchBusy || selectedIds.length === 0) {
      return;
    }
    setBatchBusy(true);
    try {
      await run();
      reportAction(`dimension.batch.${action}`, 'success');
      message.success(successTip);
      await invalidate();
    } catch {
      reportAction(`dimension.batch.${action}`, 'fail');
      message.error(t('dimension.batch.fail'));
    } finally {
      setBatchBusy(false);
    }
  };

  const statusBadge = (row: DimensionRow) => {
    if (row.status === STATUS_ONLINE) {
      return <span className="s2-status-dot s2-status-dot-success">{t('dimension.status.online')}</span>;
    }
    if (row.status === STATUS_OFFLINE) {
      return <span className="s2-status-dot s2-status-dot-warning">{t('dimension.status.offline')}</span>;
    }
    return <span className="s2-badge s2-badge-muted">{String(row.status ?? '-')}</span>;
  };

  const sensitiveBadge = (value: number | undefined) => {
    if (value == null || !(SENSITIVE_LEVELS as readonly number[]).includes(value)) {
      return <span className="s2-hint">-</span>;
    }
    return <span className="s2-badge s2-badge-neutral">{t(`dimension.sensitive.${value}` as 'dimension.sensitive.0')}</span>;
  };

  const actions = (row: DimensionRow) =>
    editable && (
      <span className="s2-ds-actions">
        <button
          type="button"
          className="s2-link"
          data-testid={`dimension-edit-${row.id}`}
          onClick={() =>
            row.id != null && navigate(`/model/dimension/${domainId}/${modelId}/${row.id}`)
          }
        >
          {t('dimension.action.edit')}
        </button>
        <button
          type="button"
          className="s2-link"
          data-testid={`dimension-value-${row.id}`}
          onClick={() => setValueTarget(row)}
        >
          {t('dimension.action.valueSetting')}
        </button>
        <MoreMenu
          label={t('common.more')}
          testId={`dimension-more-${row.id}`}
          items={[
            {
              label: row.status === STATUS_ONLINE ? t('dimension.action.disable') : t('dimension.action.enable'),
              testId: `dimension-toggle-${row.id}`,
              disabled: busyId != null,
              onClick: () => void onToggle(row),
            },
            {
              label: t('dimension.action.delete'),
              danger: true,
              testId: `dimension-delete-${row.id}`,
              onClick: () => setDeleteTarget(row),
            },
          ]}
        />
      </span>
    );

  return (
    <section className="s2-dataset-tab" data-testid="dimension-tab">
      <div className="s2-card s2-dataset-toolbar">
        <div className="s2-dataset-toolbar-left">
          <input
            className="s2-input s2-qa-search"
            type="search"
            placeholder={t('dimension.search')}
            aria-label={t('dimension.search')}
            data-testid="dimension-search"
            value={keywordInput}
            onChange={(event) => setKeywordInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                setKeyword(keywordInput.trim());
                setPage(1);
              }
            }}
          />
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="dimension-search-btn"
            onClick={() => {
              setKeyword(keywordInput.trim());
              setPage(1);
            }}
          >
            {t('dimension.search.btn')}
          </button>
          <select
            className="s2-input s2-qa-select"
            aria-label={t('dimension.filter.sensitive')}
            data-testid="dimension-sensitive-filter"
            value={sensitiveLevel}
            onChange={(event) => {
              const raw = event.target.value;
              setSensitiveLevel(raw === '' ? '' : Number(raw));
              setPage(1);
            }}
          >
            <option value="">{t('dimension.sensitive.all')}</option>
            {SENSITIVE_LEVELS.map((level) => (
              <option key={level} value={level}>
                {t(`dimension.sensitive.${level}` as 'dimension.sensitive.0')}
              </option>
            ))}
          </select>
        </div>
      </div>

      {editable && selectedIds.length > 0 && (
        <div className="s2-batch-bar s2-batch-bar-accent" data-testid="dimension-batch-bar">
          <span className="s2-hint">
            {t('dimension.batch.selected').replace('{count}', String(selectedIds.length))}
          </span>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="dimension-batch-enable"
            disabled={batchBusy}
            onClick={() =>
              void runBatch(
                'status',
                () => batchUpdateDimensionStatus(selectedIds, STATUS_ONLINE),
                t('dimension.toggle.success'),
              )
            }
          >
            {t('dimension.batch.enable')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="dimension-batch-disable"
            disabled={batchBusy}
            onClick={() =>
              void runBatch(
                'status',
                () => batchUpdateDimensionStatus(selectedIds, STATUS_OFFLINE),
                t('dimension.toggle.success'),
              )
            }
          >
            {t('dimension.batch.disable')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-danger"
            data-testid="dimension-batch-delete"
            disabled={batchBusy}
            onClick={() =>
              void runBatch(
                'delete',
                () => batchUpdateDimensionStatus(selectedIds, 3),
                t('dimension.batch.delete.success'),
              )
            }
          >
            {t('dimension.batch.delete')}
          </button>
          {SENSITIVE_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              className="s2-btn s2-btn-secondary"
              data-testid={`dimension-batch-sensitive-${level}`}
              disabled={batchBusy}
              onClick={() =>
                void runBatch(
                  'sensitive',
                  () => batchUpdateDimensionSensitiveLevel(selectedIds, level),
                  t('dimension.batch.sensitive.success'),
                )
              }
            >
              {t(`dimension.sensitive.${level}` as 'dimension.sensitive.0')}
            </button>
          ))}
        </div>
      )}

      {listQuery.isLoading ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : listQuery.isError ? (
        <p className="s2-empty">{t('dimension.load.error')}</p>
      ) : rows.length === 0 ? (
        <div className="s2-card">
          <p className="s2-empty" data-testid="dimension-empty">
            {keyword || sensitiveLevel !== '' ? t('dimension.filter.empty') : t('dimension.empty')}
          </p>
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
                      aria-label={t('dimension.select.all')}
                      data-testid="dimension-select-all"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                    />
                  </th>
                )}
                <th>{t('dimension.col.name')}</th>
                <th>{t('dimension.col.bizName')}</th>
                <th>{t('dimension.col.sensitive')}</th>
                <th>{t('dimension.col.status')}</th>
                <th>{t('dimension.col.description')}</th>
                <th>{t('dimension.col.updatedBy')}</th>
                <th>{t('dimension.col.updatedAt')}</th>
                <th className="s2-col-action">{t('dimension.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-testid={`dimension-row-${row.id}`}>
                  {editable && (
                    <td className="s2-col-check">
                      <input
                        type="checkbox"
                        aria-label={t('dimension.select.row').replace('{name}', row.name ?? '')}
                        data-testid={`dimension-select-${row.id}`}
                        checked={row.id != null && selectedIds.includes(row.id)}
                        onChange={(event) => row.id != null && toggleSelect(row.id, event.target.checked)}
                      />
                    </td>
                  )}
                  <td>{row.name || '-'}</td>
                  <td className="s2-col-desc s2-mono">{row.bizName || '-'}</td>
                  <td>{sensitiveBadge(row.sensitiveLevel)}</td>
                  <td>
                    <span className="s2-ds-card-status-wrap">
                      {statusBadge(row)}
                      {editable && (
                        <Switch
                          size="sm"
                          checked={row.status === STATUS_ONLINE}
                          disabled={busyId != null}
                          ariaLabel={`${row.name || ''} ${t('dimension.col.status')}`}
                          onChange={() => void onToggle(row)}
                        />
                      )}
                    </span>
                  </td>
                  <td className="s2-col-desc">{row.description || '-'}</td>
                  <td>{row.updatedBy || '-'}</td>
                  <td className="s2-col-desc">{formatUpdatedAt(row)}</td>
                  <td className="s2-col-action">{actions(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 && (
        <div className="s2-pager" data-testid="dimension-pager">
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="dimension-page-prev"
            disabled={page <= 1 || listQuery.isLoading}
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
          >
            {t('dimension.page.prev')}
          </button>
          <span className="s2-hint" data-testid="dimension-page-info">
            {t('dimension.page.info')
              .replace('{page}', String(page))
              .replace('{pages}', String(totalPages))
              .replace('{total}', String(total))}
          </span>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="dimension-page-next"
            disabled={page >= totalPages || listQuery.isLoading}
            onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          >
            {t('dimension.page.next')}
          </button>
        </div>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('dimension.delete.title')}
          testId="dimension-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('dimension.delete.title')}</p>
            <p className="s2-json-hint">
              {t('dimension.delete.body').replace('{name}', deleteTarget.name ?? '')}
            </p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dimension-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="dimension-delete-confirm"
                disabled={deleting}
                onClick={() => void doDelete()}
              >
                {deleting ? t('database.action.deleting') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {valueTarget && valueTarget.id != null && (
        <DimensionValueModal
          dimension={valueTarget}
          editable={editable}
          onClose={() => setValueTarget(null)}
        />
      )}
    </section>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default DimensionListTab;
