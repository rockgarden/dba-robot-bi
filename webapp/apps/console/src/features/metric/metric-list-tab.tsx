// 语义建模·模型详情·指标页签(切片 p4b-2;mockup smModelDetail 指标页签锚点)。
// 列表=legacy ClassMetricTable 服务端分页(queryMetric POST {current,pageSize,key,sensitiveLevel,
// modelIds:[modelId]})+行多选批量组(启停/发布/敏感度/下载);标签组 SHOW_TAG=false 不迁;
// 批量下载简化固定近 30 天 DAY 窗口(legacy 页面日期选择器不迁,§9 注记)。
// 提交态手写(禁 useMutation);删除两步模态;invalidate 替代 legacy 硬刷。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNMetric } from '../../shared/i18n/zh-CN-metric';
import { Modal } from '../../shared/ui/modal';
import { Switch } from '../../shared/ui/switch';
import { reportAction } from '../telemetry/telemetry';
import {
  batchDownloadMetric,
  batchMetricPublish,
  batchUpdateMetricSensitiveLevel,
  batchUpdateMetricStatus,
  deleteMetric,
  queryMetricPage,
} from './api';
import type { MetricRow } from './api';
import { SENSITIVE_LEVELS, formatUpdatedAt } from './metric-form-logic';

// 指标域字典懒注册(i18n 第六刀;registerMessages 合并语义幂等)。
registerMessages(zhCNMetric);

const PAGE_SIZE = 10;
/** StatusEnum(与 P4a-1/domain、P4b-1/model 勘误一致:1 在线/2 停用/3 删除)。 */
const STATUS_ONLINE = 1;
const STATUS_OFFLINE = 2;

export type MetricListTabProps = {
  domainId: number;
  modelId: number;
  /** 模型 hasEditPermission 门控(行级同门控,legacy 列表整页同权)。 */
  editable: boolean;
  onTotalChange?: (total: number) => void;
};

const todayIso = (): string => new Date().toISOString().slice(0, 10);
const daysAgoIso = (days: number): string =>
  new Date(Date.now() - days * 24 * 3600 * 1000).toISOString().slice(0, 10);

export function MetricListTab({ domainId, modelId, editable, onTotalChange }: MetricListTabProps) {
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [sensitiveLevel, setSensitiveLevel] = useState<number | ''>('');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<MetricRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const listQuery = useQuery({
    queryKey: ['metric', 'list', modelId, page, PAGE_SIZE, keyword, sensitiveLevel],
    queryFn: () =>
      queryMetricPage({
        current: page,
        pageSize: PAGE_SIZE,
        key: keyword || undefined,
        sensitiveLevel: sensitiveLevel === '' ? undefined : sensitiveLevel,
        modelIds: [modelId],
      }),
  });

  useEffect(() => {
    if (listQuery.isError) {
      reportAction('metric.load', 'fail');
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
  const allSelected = rows.length > 0 && rows.every((row) => row.id != null && selectedIds.includes(row.id));
  const toggleSelectAll = () => {
    const rowIds = rows.map((row) => row.id).filter((id): id is number => id != null);
    setSelectedIds(allSelected ? [] : [...new Set([...selectedIds, ...rowIds])]);
  };

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['metric', 'list'] });

  const onToggle = async (row: MetricRow) => {
    if (row.id == null || busyId != null) {
      return;
    }
    setBusyId(row.id);
    try {
      const nextStatus = row.status === STATUS_ONLINE ? STATUS_OFFLINE : STATUS_ONLINE;
      await batchUpdateMetricStatus([row.id], nextStatus);
      reportAction('metric.toggle', 'success');
      message.success(t('metric.toggle.success'));
      await invalidate();
    } catch {
      reportAction('metric.toggle', 'fail');
      message.error(t('metric.toggle.fail'));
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
      await deleteMetric(deleteTarget.id);
      reportAction('metric.delete', 'success');
      message.success(t('metric.delete.success'));
      setDeleteTarget(null);
      await invalidate();
    } catch {
      reportAction('metric.delete', 'fail');
      message.error(t('metric.delete.fail'));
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
      reportAction(`metric.batch.${action}`, 'success');
      message.success(successTip);
      await invalidate();
    } catch {
      reportAction(`metric.batch.${action}`, 'fail');
      message.error(t('metric.batch.fail'));
    } finally {
      setBatchBusy(false);
    }
  };

  const onBatchDownload = () =>
    void runBatch(
      'download',
      () =>
        batchDownloadMetric({
          metricIds: selectedIds,
          dateInfo: {
            dateMode: 'BETWEEN',
            startDate: daysAgoIso(30),
            endDate: todayIso(),
            period: 'DAY',
          },
        }),
      t('metric.download.success'),
    );

  const statusBadge = (row: MetricRow) => {
    if (row.status === STATUS_ONLINE) {
      return <span className="s2-badge s2-badge-success">{t('metric.status.online')}</span>;
    }
    if (row.status === STATUS_OFFLINE) {
      return <span className="s2-badge s2-badge-warning">{t('metric.status.offline')}</span>;
    }
    return <span className="s2-badge s2-badge-muted">{String(row.status ?? '-')}</span>;
  };

  const sensitiveBadge = (value: number | undefined) => {
    if (value == null || !(SENSITIVE_LEVELS as readonly number[]).includes(value)) {
      return <span className="s2-hint">-</span>;
    }
    const cls =
      value === 2 ? 's2-badge s2-badge-error' : value === 1 ? 's2-badge s2-badge-warning' : 's2-badge s2-badge-muted';
    return <span className={cls}>{t(`metric.sensitive.${value}` as 'metric.sensitive.0')}</span>;
  };

  const actions = (row: MetricRow) =>
    editable && (
      <span className="s2-ds-actions">
        <button
          type="button"
          className="s2-link"
          data-testid={`metric-edit-${row.id}`}
          onClick={() =>
            row.id != null && navigate(`/model/metric/${domainId}/${modelId}/${row.id}`)
          }
        >
          {t('metric.action.edit')}
        </button>
        <button
          type="button"
          className="s2-link"
          data-testid={`metric-toggle-${row.id}`}
          disabled={busyId != null}
          onClick={() => void onToggle(row)}
        >
          {row.status === STATUS_ONLINE ? t('metric.action.disable') : t('metric.action.enable')}
        </button>
        <button
          type="button"
          className="s2-link s2-link-danger"
          data-testid={`metric-delete-${row.id}`}
          onClick={() => setDeleteTarget(row)}
        >
          {t('metric.action.delete')}
        </button>
      </span>
    );

  return (
    <section className="s2-dataset-tab" data-testid="metric-tab">
      <div className="s2-card s2-dataset-toolbar">
        <div className="s2-dataset-toolbar-left">
          <input
            className="s2-input s2-qa-search"
            type="search"
            placeholder={t('metric.search')}
            aria-label={t('metric.search')}
            data-testid="metric-search"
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
            data-testid="metric-search-btn"
            onClick={() => {
              setKeyword(keywordInput.trim());
              setPage(1);
            }}
          >
            {t('metric.search.btn')}
          </button>
          <select
            className="s2-input s2-qa-select"
            aria-label={t('metric.filter.sensitive')}
            data-testid="metric-sensitive-filter"
            value={sensitiveLevel}
            onChange={(event) => {
              const raw = event.target.value;
              setSensitiveLevel(raw === '' ? '' : Number(raw));
              setPage(1);
            }}
          >
            <option value="">{t('metric.sensitive.all')}</option>
            {SENSITIVE_LEVELS.map((level) => (
              <option key={level} value={level}>
                {t(`metric.sensitive.${level}` as 'metric.sensitive.0')}
              </option>
            ))}
          </select>
        </div>
        <div className="s2-dataset-toolbar-right">
          {editable && (
            <button
              type="button"
              className="s2-btn"
              data-testid="metric-create"
              onClick={() => navigate(`/model/metric/${domainId}/${modelId}/new`)}
            >
              {t('metric.action.create')}
            </button>
          )}
        </div>
      </div>

      {editable && selectedIds.length > 0 && (
        <div className="s2-batch-bar s2-batch-bar-accent" data-testid="metric-batch-bar">
          <span className="s2-hint">{t('metric.batch.selected').replace('{count}', String(selectedIds.length))}</span>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-batch-enable"
            disabled={batchBusy}
            onClick={() =>
              void runBatch('status', () => batchUpdateMetricStatus(selectedIds, STATUS_ONLINE), t('metric.toggle.success'))
            }
          >
            {t('metric.batch.enable')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-batch-disable"
            disabled={batchBusy}
            onClick={() =>
              void runBatch('status', () => batchUpdateMetricStatus(selectedIds, STATUS_OFFLINE), t('metric.toggle.success'))
            }
          >
            {t('metric.batch.disable')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-batch-publish"
            disabled={batchBusy}
            onClick={() => void runBatch('publish', () => batchMetricPublish(selectedIds, true), t('metric.batch.publish.success'))}
          >
            {t('metric.batch.publish')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-batch-unpublish"
            disabled={batchBusy}
            onClick={() => void runBatch('unpublish', () => batchMetricPublish(selectedIds, false), t('metric.batch.unpublish.success'))}
          >
            {t('metric.batch.unpublish')}
          </button>
          {SENSITIVE_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              className="s2-btn s2-btn-secondary"
              data-testid={`metric-batch-sensitive-${level}`}
              disabled={batchBusy}
              onClick={() =>
                void runBatch(
                  'sensitive',
                  () => batchUpdateMetricSensitiveLevel(selectedIds, level),
                  t('metric.batch.sensitive.success'),
                )
              }
            >
              {t(`metric.sensitive.${level}` as 'metric.sensitive.0')}
            </button>
          ))}
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-batch-download"
            disabled={batchBusy}
            onClick={onBatchDownload}
          >
            {t('metric.batch.download')}
          </button>
        </div>
      )}

      {listQuery.isLoading ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : listQuery.isError ? (
        <p className="s2-empty">{t('metric.load.error')}</p>
      ) : rows.length === 0 ? (
        <div className="s2-card">
          <p className="s2-empty" data-testid="metric-empty">
            {keyword || sensitiveLevel !== '' ? t('metric.filter.empty') : t('metric.empty')}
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
                      aria-label={t('metric.select.all')}
                      data-testid="metric-select-all"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                    />
                  </th>
                )}
                <th>{t('metric.col.name')}</th>
                <th>{t('metric.col.bizName')}</th>
                <th>{t('metric.col.sensitive')}</th>
                <th>{t('metric.col.status')}</th>
                <th>{t('metric.col.publish')}</th>
                <th>{t('metric.col.updatedBy')}</th>
                <th>{t('metric.col.updatedAt')}</th>
                <th className="s2-col-action">{t('metric.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-testid={`metric-row-${row.id}`}>
                  {editable && (
                    <td className="s2-col-check">
                      <input
                        type="checkbox"
                        aria-label={t('metric.select.row').replace('{name}', row.name ?? '')}
                        data-testid={`metric-select-${row.id}`}
                        checked={row.id != null && selectedIds.includes(row.id)}
                        onChange={(event) => row.id != null && toggleSelect(row.id, event.target.checked)}
                      />
                    </td>
                  )}
                  <td>
                    <span className="s2-metric-name-cell">
                      {row.name || '-'}
                      {row.metricDefineType === 'MEASURE' && (
                        <span className="s2-badge s2-badge-primary s2-metric-type-tag">
                          {t('metric.type.atomic')}
                        </span>
                      )}
                      {row.metricDefineType === 'METRIC' && (
                        <span className="s2-badge s2-badge-warning s2-metric-type-tag">
                          {t('metric.type.derived')}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="s2-col-desc s2-mono">
                    {[row.bizName, row.id != null ? `#${row.id}` : ''].filter(Boolean).join(' · ') || '-'}
                  </td>
                  <td>{sensitiveBadge(row.sensitiveLevel)}</td>
                  <td>
                    <span className="s2-ds-card-status-wrap">
                      {statusBadge(row)}
                      {editable && (
                        <Switch
                          size="sm"
                          checked={row.status === STATUS_ONLINE}
                          disabled={busyId != null}
                          ariaLabel={`${row.name || ''} ${t('metric.col.status')}`}
                          onChange={() => void onToggle(row)}
                        />
                      )}
                    </span>
                  </td>
                  <td>
                    <span className={`s2-badge ${row.isPublish === 1 ? 's2-badge-primary' : 's2-badge-muted'}`}>
                      {row.isPublish === 1 ? t('metric.publish.yes') : t('metric.publish.no')}
                    </span>
                  </td>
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
        <div className="s2-pager" data-testid="metric-pager">
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-page-prev"
            disabled={page <= 1 || listQuery.isLoading}
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
          >
            {t('metric.page.prev')}
          </button>
          <span className="s2-hint" data-testid="metric-page-info">
            {t('metric.page.info')
              .replace('{page}', String(page))
              .replace('{pages}', String(totalPages))
              .replace('{total}', String(total))}
          </span>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-page-next"
            disabled={page >= totalPages || listQuery.isLoading}
            onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          >
            {t('metric.page.next')}
          </button>
        </div>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('metric.delete.title')}
          testId="metric-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('metric.delete.title')}</p>
            <p className="s2-json-hint">
              {t('metric.delete.body').replace('{name}', deleteTarget.name ?? '')}
            </p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="metric-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="metric-delete-confirm"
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
export default MetricListTab;
