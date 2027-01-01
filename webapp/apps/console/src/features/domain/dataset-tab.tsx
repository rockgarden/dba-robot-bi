// 数据集管理页签(切片 p4a-1 / va-f18;mockup §3.2 ②:圆角工具白卡+分段状态/双视图+2 列富卡片+
// 高密度列表+启停胶囊+删除两步;启停=整对象回传+status 切换,legacy DataSetTable 同语义;
// 状态值契约 ONLINE=1/OFFLINE=2 见 domain-logic)。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { Segmented } from '../../shared/ui/segmented';
import { MoreMenu } from '../../shared/ui/more-menu';
import { Switch } from '../../shared/ui/switch';
import { reportAction } from '../telemetry/telemetry';
import { deleteDataSet, getAllModelByDomainId, getDataSetList, updateDataSet } from './api';
import type { DataSetRow } from './api';
import {
  DATA_SET_STATUS_OFFLINE,
  DATA_SET_STATUS_ONLINE,
  aggregateFromRow,
  configsFromRow,
  dataSetStatusKey,
  dataSetWithStatus,
  filterDataSets,
  formatUpdatedAt,
  isToggleable,
} from './domain-logic';

export type DataSetTabProps = {
  domainId: number;
  /** 域 hasEditPermission 门控(legacy Detail.tsx 同语义;只读域隐藏启停/删除)。 */
  editable: boolean;
};

function summarizeScale(row: DataSetRow): { models: number; metrics: number; dims: number } | null {
  const configs = configsFromRow(row);
  if (configs.length === 0) {
    return null;
  }
  let metrics = 0;
  let dims = 0;
  for (const cfg of configs) {
    metrics += cfg.metrics.length;
    dims += cfg.dimensions.length;
  }
  return { models: configs.length, metrics, dims };
}

export function DataSetTab({ domainId, editable }: DataSetTabProps) {
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState<'card' | 'table'>('card');
  const [deleteTarget, setDeleteTarget] = useState<DataSetRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** 启停提交中的行 id(防重复提交;P3-3/P3-4 手写提交态同款,不引 useMutation)。 */
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const listQuery = useQuery({
    queryKey: ['domain', 'datasets', domainId],
    queryFn: () => getDataSetList(domainId),
  });

  const modelsQuery = useQuery({
    queryKey: ['domain', 'models-lite', domainId],
    queryFn: () => getAllModelByDomainId(domainId),
  });
  const modelNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const m of modelsQuery.data ?? []) if (m.id != null && m.name) map.set(m.id, m.name);
    return map;
  }, [modelsQuery.data]);

  useEffect(() => {
    if (listQuery.isError) {
      reportAction('domain.dataset.load', 'fail');
    }
  }, [listQuery.isError]);

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const visible = useMemo(
    () => filterDataSets(rows, keyword, status),
    [rows, keyword, status],
  );

  const onToggle = async (row: DataSetRow) => {
    if (row.id == null || togglingId != null) {
      return;
    }
    setTogglingId(row.id);
    try {
      await updateDataSet(
        dataSetWithStatus(row, row.status === DATA_SET_STATUS_ONLINE ? DATA_SET_STATUS_OFFLINE : DATA_SET_STATUS_ONLINE),
      );
      reportAction('domain.dataset.toggle', 'success');
      message.success(t('domain.ds.toggle.success'));
      await queryClient.invalidateQueries({ queryKey: ['domain', 'datasets', domainId] });
    } catch {
      reportAction('domain.dataset.toggle', 'fail');
      message.error(t('domain.ds.toggle.fail'));
    } finally {
      setTogglingId(null);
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
      await deleteDataSet(deleteTarget.id);
      reportAction('domain.dataset.delete', 'success');
      message.success(t('domain.ds.delete.success'));
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['domain', 'datasets', domainId] });
    } catch {
      reportAction('domain.dataset.delete', 'fail');
      message.error(t('domain.ds.delete.fail'));
    } finally {
      setDeleting(false);
    }
  };

  const rangeLabel = (row: DataSetRow) => {
    const agg = aggregateFromRow(row);
    if (!agg.unit) return t('domain.ds.range.unlimited');
    if (agg.period === 'YEAR') return t('domain.ds.range.recentYears', { n: agg.unit });
    if (agg.period === 'MONTH') return t('domain.ds.range.recentMonths', { n: agg.unit });
    if (agg.period === 'WEEK') return t('domain.ds.range.recentWeeks', { n: agg.unit });
    return t('domain.ds.range.recentDays', { n: agg.unit });
  };
  const chips = (row: DataSetRow, compact = false) => {
    const scale = summarizeScale(row);
    return (
      <div className="s2-ds-card-chips">
        {configsFromRow(row).map((cfg) => (
          <span key={cfg.id} className="s2-badge s2-badge-neutral s2-ds-model-chip">
            {modelNameById.get(cfg.id) ?? `#${cfg.id}`}
          </span>
        ))}
        {scale && (
          <span className="s2-badge s2-badge-muted">
            {compact ? `${scale.metrics}指/${scale.dims}维` : t('domain.header.scale', { metrics: scale.metrics, dims: scale.dims })}
          </span>
        )}
        {!compact && <span className="s2-badge s2-badge-neutral">{rangeLabel(row)}</span>}
      </div>
    );
  };

  const statusBadge = (row: DataSetRow) => {
    const key = dataSetStatusKey(row.status);
    if (!key) {
      return <span className="s2-badge s2-badge-muted">{String(row.status ?? '-')}</span>;
    }
    return (
      <span className={`s2-status-dot ${key === 'online' ? 's2-status-dot-success' : 's2-status-dot-warning'}`}>
        {t(`domain.ds.status.${key}` as 'domain.ds.status.online')}
      </span>
    );
  };

  const emptyKey = keyword || status ? 'domain.ds.filter.empty' : 'domain.ds.empty';

  const actions = (row: DataSetRow, editLabel?: string) =>
    editable && (
      <span className="s2-ds-actions">
        <button
          type="button"
          className="s2-link"
          data-testid={`dataset-edit-${row.id}`}
          onClick={(e) => { e.stopPropagation(); if (row.id != null) navigate(`/model/dataset/${domainId}/${row.id}`); }}
        >
          {editLabel ?? t('domain.ds.settings')}
        </button>
        <MoreMenu
          label={t('common.more')}
          testId={`dataset-more-${row.id}`}
          items={[
            {
              label: t('domain.ds.action.delete'),
              danger: true,
              testId: `dataset-delete-${row.id}`,
              onClick: () => setDeleteTarget(row),
            },
          ]}
        />
      </span>
    );

  return (
    <section className="s2-dataset-tab" data-testid="dataset-tab">
      <div className="s2-card s2-dataset-toolbar">
        <div className="s2-dataset-toolbar-left">
          <input
            className="s2-input s2-ds-search"
            type="search"
            placeholder={t('domain.ds.search')}
            aria-label={t('domain.ds.search')}
            data-testid="dataset-search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { value: '', label: t('domain.ds.status.all') },
              { value: '1', label: t('domain.ds.status.online') },
              { value: '2', label: t('domain.ds.status.offline') },
            ]}
          />
          <select
            className="s2-sr-only"
            aria-label={t('domain.ds.status')}
            data-testid="dataset-status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">{t('domain.ds.statusAll')}</option>
            <option value="1">{t('domain.ds.status.online')}</option>
            <option value="2">{t('domain.ds.status.offline')}</option>
          </select>
        </div>
        <div className="s2-dataset-toolbar-right">
          <Segmented
            value={view}
            onChange={setView}
            ariaLabel={t('domain.ds.view.label')}
            options={[
              { value: 'card', label: t('domain.ds.view.card'), testId: 'dataset-view-card' },
              { value: 'table', label: t('domain.ds.view.table'), testId: 'dataset-view-table' },
            ]}
          />
        </div>
      </div>

      {listQuery.isLoading ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : listQuery.isError ? (
        <p className="s2-empty">{t('domain.ds.load.error')}</p>
      ) : visible.length === 0 ? (
        <div className="s2-card">
          <p className="s2-empty" data-testid="dataset-empty">{t(emptyKey as 'domain.ds.empty')}</p>
        </div>
      ) : view === 'card' ? (
        <div className="s2-ds-cards">
          {visible.map((row) => (
              <div key={row.id} className="s2-ds-card" data-testid={`dataset-card-${row.id}`}
                onClick={() => editable && row.id != null && navigate(`/model/dataset/${domainId}/${row.id}`)}>
                <div className="s2-ds-card-head">
                  <div className="s2-ds-card-title-wrap">
                    <span className="s2-ds-card-name">{row.name || '-'}</span>
                    <span className="s2-badge s2-badge-muted s2-ds-id">#{row.id}</span>
                  </div>
                  {editable && isToggleable(row) ? (
                    <span className="s2-switch-label" onClick={(e) => e.stopPropagation()}>
                      <Switch size="sm" checked={row.status === DATA_SET_STATUS_ONLINE}
                        disabled={togglingId != null}
                        ariaLabel={`${row.name || ''} ${t('domain.ds.status')}`}
                        onChange={() => void onToggle(row)} />
                      <span className="s2-hint">{t(row.status === DATA_SET_STATUS_ONLINE ? 'domain.ds.status.online' : 'domain.ds.status.offline')}</span>
                    </span>
                  ) : statusBadge(row)}
                </div>
                {row.bizName && <code className="s2-mono s2-ds-bizname">{row.bizName}</code>}
                <p className="s2-hint s2-ds-card-desc">{row.description || row.alias || '-'}</p>
                {chips(row)}
                <div className="s2-ds-card-foot">
                  <span className="s2-hint">
                    {row.createdBy ? `${row.createdBy} · ` : ''}{formatUpdatedAt(row.updatedAt)}
                  </span>
                  {actions(row)}
                </div>
              </div>
          ))}
        </div>
      ) : (
        <div className="s2-card s2-table-wrap s2-ds-table-wrap">
          <table className="s2-table s2-ds-table">
            <thead><tr>
                <th className="s2-col-id">{t('domain.ds.col.id')}</th>
                <th>{t('domain.ds.col.nameBiz')}</th>
                <th>{t('domain.ds.col.models')}</th>
                <th>{t('domain.ds.col.status')}</th>
                <th>{t('domain.ds.col.updatedInfo')}</th>
                <th className="s2-col-action">{t('domain.ds.col.action')}</th>
            </tr></thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} data-testid={`dataset-row-${row.id}`}
                  onClick={() => editable && row.id != null && navigate(`/model/dataset/${domainId}/${row.id}`)}>
                  <td className="s2-col-id">{row.id}</td>
                  <td><span className="s2-ds-table-name">{row.name || '-'}</span>
                    {row.bizName && <code className="s2-mono s2-ds-bizname">{row.bizName}</code>}</td>
                  <td>{chips(row, true)}</td>
                  <td>{editable && isToggleable(row) ? (
                    <span className="s2-switch-label" onClick={(e) => e.stopPropagation()}>
                      <Switch size="sm" checked={row.status === DATA_SET_STATUS_ONLINE}
                        disabled={togglingId != null}
                        ariaLabel={`${row.name || ''} ${t('domain.ds.status')}`}
                        onChange={() => void onToggle(row)} />
                      <span className="s2-hint">{t(row.status === DATA_SET_STATUS_ONLINE ? 'domain.ds.status.online' : 'domain.ds.status.offline')}</span>
                    </span>) : statusBadge(row)}</td>
                  <td className="s2-col-desc">{row.createdBy || '-'}<br />{formatUpdatedAt(row.updatedAt)}</td>
                  <td className="s2-col-action">{actions(row, t('domain.node.edit'))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('domain.ds.delete.title')}
          testId="dataset-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('domain.ds.delete.title')}</p>
            <p className="s2-json-hint">{t('domain.ds.delete.body').replace('{name}', deleteTarget.name ?? '')}</p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dataset-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="dataset-delete-confirm"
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
export default DataSetTab;
