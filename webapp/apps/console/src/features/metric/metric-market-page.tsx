// 指标市场页(切片 p5-1;/metric 顶级路由;legacy Metric/Market.tsx 463 行+MetricFilter.tsx)。
// 服务端分页列表+key/敏感度/主题域/展示类型筛选+行操作(编辑深链/发布下架/删除两步)
// +批量条(启停/删除/发布/取消发布/下载区间/批量分类)+卡片视图(URL search params 承载,
// 签字点 3;legacy localStorage 死形态不迁)。卡片点击→探索页;名称点击→编辑深链(legacy 同)。
// mockup 右侧详情台 metInspector 排除(签字点 3);提交态手写禁 useMutation。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNMarket } from '../../shared/i18n/zh-CN-market';
import { zhCNMetric } from '../../shared/i18n/zh-CN-metric';
import { Modal } from '../../shared/ui/modal';
import { PageHeader } from '../../shared/ui/page-header';
import { Segmented } from '../../shared/ui/segmented';
import { MoreMenu } from '../../shared/ui/more-menu';
import { useUrlParam } from '../../shared/ui/use-url-state';
import { reportAction } from '../telemetry/telemetry';
import { getDomainList } from '../domain/api';
import { getCurrentUser } from '../../shared/api/auth-api';
import {
  batchDownloadMetric,
  batchMetricPublish,
  batchUpdateClassifications,
  batchUpdateMetricStatus,
  deleteMetric,
  getMetricClassifications,
  queryMetricMarket,
} from './api';
import type { MetricRow } from './api';
import { SENSITIVE_LEVELS, formatUpdatedAt } from './metric-form-logic';
import {
  MARKET_CARD_PAGE_SIZE,
  MARKET_PAGE_SIZE,
  buildClassificationsBody,
  buildMarketDownloadBody,
  buildMarketQuery,
  hasAllPermissionOf,
  hasAdminResOf,
} from './market-logic';

// 指标市场/探索域字典懒注册(i18n 第八刀;registerMessages 合并语义幂等)。
// 行内复用 zh-CN-metric 的敏感度/状态/分页等键,两字典同注册(P4b-1 双字典并存先例)。
registerMessages(zhCNMarket);
registerMessages(zhCNMetric);

const STATUS_ONLINE = 1;
const STATUS_OFFLINE = 2;
const STATUS_DELETED = 3;

const todayIso = (): string => new Date().toISOString().slice(0, 10);
const daysAgoIso = (days: number): string =>
  new Date(Date.now() - days * 24 * 3600 * 1000).toISOString().slice(0, 10);

type DownloadDraft = { startDate: string; endDate: string; period: 'DAY' | 'MONTH' };

export function MetricMarketPage() {
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [view, setView] = useUrlParam<'table' | 'card'>('view', 'table', ['table', 'card']);
  const [keyword, setKeyword] = useUrlParam('q', '');
  const [sensitiveParam, setSensitiveParam] = useUrlParam('sensitive', '', ['', '0', '1', '2']);
  const [domainParam, setDomainParam] = useUrlParam('domain', '');
  const [showFilter, setShowFilter] = useUrlParam<'' | 'onlyShowMe' | 'hasCollect'>('show', '', [
    '',
    'onlyShowMe',
    'hasCollect',
  ]);
  const [keywordInput, setKeywordInput] = useState(keyword);
  const sensitiveLevel: number | '' = sensitiveParam === '' ? '' : Number(sensitiveParam);
  const setSensitiveLevel = (next: number | '') => {
    const s = next === '' ? '' : String(next);
    if (s === '' || s === '0' || s === '1' || s === '2') {
      setSensitiveParam(s);
    }
  };
  const domainId: number | '' =
    /^\d+$/.test(domainParam) && Number(domainParam) > 0 ? Number(domainParam) : '';
  const setDomainId = (next: number | '') => setDomainParam(next === '' ? '' : String(next));

  // 浏览器前进/后退或顶栏重新导航回 /metric 时同步输入框与 URL q 参数
  useEffect(() => {
    setKeywordInput(keyword);
  }, [keyword]);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<MetricRow | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadDraft, setDownloadDraft] = useState<DownloadDraft>({
    startDate: daysAgoIso(6),
    endDate: todayIso(),
    period: 'DAY',
  });
  const [classOpen, setClassOpen] = useState(false);
  const [classText, setClassText] = useState('');
  const [classSaving, setClassSaving] = useState(false);
  const [inspectedId, setInspectedId] = useState<number | null>(null);

  const pageSize = view === 'card' ? MARKET_CARD_PAGE_SIZE : MARKET_PAGE_SIZE;

  // 会话用户(onlyShowMe→createdBy 映射;复用 agent 域缓存键)。
  const userQuery = useQuery({ queryKey: ['agent', 'currentUser'], queryFn: getCurrentUser });
  const domainQuery = useQuery({
    queryKey: ['domain', 'list'],
    queryFn: getDomainList,
  });

  const listQuery = useQuery({
    queryKey: ['metric', 'market', page, pageSize, keyword, sensitiveLevel, domainId, showFilter],
    queryFn: () =>
      queryMetricMarket(
        buildMarketQuery({
          page,
          pageSize,
          filter: { keyword, sensitiveLevel, domainId, showFilter },
          currentUserName:
            typeof userQuery.data?.name === 'string' ? userQuery.data.name : undefined,
        }),
      ),
  });

  useEffect(() => {
    if (listQuery.isError) {
      reportAction('metricMarket.load', 'fail');
    }
  }, [listQuery.isError]);

  const rows = useMemo(() => listQuery.data?.list ?? [], [listQuery.data]);
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // URL 筛选或视图变化时清空勾选并归位第 1 页（防止高页码切视图/筛选落入超页空态）
  useEffect(() => {
    setPage(1);
  }, [keyword, sensitiveLevel, domainId, showFilter, view]);

  useEffect(() => {
    setSelectedIds([]);
  }, [keyword, sensitiveLevel, domainId, showFilter, page, view]);

  // 默认选中当前页第一条指标展示在右侧 400px 详情台
  useEffect(() => {
    if (rows.length === 0) {
      setInspectedId(null);
      return;
    }
    if (inspectedId == null || !rows.some((row) => row.id === inspectedId)) {
      const firstId = rows[0]?.id;
      setInspectedId(firstId != null ? firstId : null);
    }
  }, [rows, inspectedId]);

  const inspected = useMemo(
    () => rows.find((row) => row.id === inspectedId) ?? rows[0] ?? null,
    [rows, inspectedId],
  );

  const domainNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of domainQuery.data ?? []) {
      if (item.id != null) {
        map.set(item.id, item.name || `#${item.id}`);
      }
    }
    return map;
  }, [domainQuery.data]);

  const selectedRows = useMemo(
    () => rows.filter((row) => row.id != null && selectedIds.includes(row.id as number)),
    [rows, selectedIds],
  );
  const allPermission = hasAllPermissionOf(selectedRows);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['metric', 'market'] });

  const switchView = (next: 'table' | 'card') => {
    setView(next);
  };

  // ---- 行操作 ----
  const onTogglePublish = async (row: MetricRow, publish: boolean) => {
    if (row.id == null || busyId != null) {
      return;
    }
    setBusyId(row.id);
    try {
      await batchMetricPublish([row.id], publish);
      reportAction('metricMarket.publish', 'success');
      message.success(t('metricMarket.publish.success'));
      await invalidate();
    } catch {
      reportAction('metricMarket.publish', 'fail');
      message.error(t('metricMarket.publish.fail'));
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
      reportAction('metricMarket.delete', 'success');
      message.success(t('metricMarket.delete.success'));
      setDeleteTarget(null);
      await invalidate();
    } catch {
      reportAction('metricMarket.delete', 'fail');
      message.error(t('metricMarket.delete.fail'));
    } finally {
      setDeleting(false);
    }
  };

  const doBatchDelete = async () => {
    if (batchBusy || selectedIds.length === 0) {
      return;
    }
    setBatchBusy(true);
    try {
      await batchUpdateMetricStatus(selectedIds, STATUS_DELETED);
      reportAction('metricMarket.batch.delete', 'success');
      message.success(t('metricMarket.delete.success'));
      setBatchDeleteOpen(false);
      await invalidate();
    } catch {
      reportAction('metricMarket.batch.delete', 'fail');
      message.error(t('metricMarket.delete.fail'));
    } finally {
      setBatchBusy(false);
    }
  };

  // ---- 批量动作统一壳(手写提交态;runBatch 同 metric-list-tab 先例)----
  const runBatch = async (action: string, run: () => Promise<unknown>, successTip: string) => {
    if (batchBusy || selectedIds.length === 0) {
      return;
    }
    setBatchBusy(true);
    try {
      await run();
      reportAction(`metricMarket.batch.${action}`, 'success');
      message.success(successTip);
      await invalidate();
    } catch {
      reportAction(`metricMarket.batch.${action}`, 'fail');
      message.error(t('metric.batch.fail'));
    } finally {
      setBatchBusy(false);
    }
  };

  const onBatchDownload = () =>
    runBatch(
      'download',
      () =>
        batchDownloadMetric(
          buildMarketDownloadBody(
            selectedIds,
            downloadDraft.startDate,
            downloadDraft.endDate,
            downloadDraft.period,
          ),
        ),
      t('metricMarket.download.success'),
    );

  // ---- 批量分类模态 ----
  const classQuery = useQuery({
    queryKey: ['metric', 'classifications'],
    queryFn: getMetricClassifications,
    enabled: classOpen,
  });

  const doSaveClassifications = async () => {
    if (classSaving || selectedIds.length === 0) {
      return;
    }
    setClassSaving(true);
    try {
      const body = buildClassificationsBody(selectedIds, classText);
      await batchUpdateClassifications(body.ids, body.classifications);
      reportAction('metricMarket.batch.addClass', 'success');
      message.success(t('metricMarket.class.success'));
      setClassOpen(false);
      await invalidate();
    } catch {
      reportAction('metricMarket.batch.addClass', 'fail');
      message.error(t('metricMarket.class.fail'));
    } finally {
      setClassSaving(false);
    }
  };

  const statusBadge = (row: MetricRow) => {
    if (row.status === STATUS_ONLINE) {
      return (
        <span className="s2-status-dot s2-status-dot-success">{t('metric.status.online')}</span>
      );
    }
    if (row.status === STATUS_OFFLINE) {
      return (
        <span className="s2-status-dot s2-status-dot-warning">{t('metric.status.offline')}</span>
      );
    }
    return <span className="s2-status-dot">{String(row.status ?? '-')}</span>;
  };

  const publishBadge = (row: MetricRow) =>
    row.isPublish === 1 ? (
      <span className="s2-status-dot s2-status-dot-success">{t('metricMarket.published')}</span>
    ) : (
      <span className="s2-status-dot">{t('metricMarket.unpublished')}</span>
    );

  const sensitiveBadge = (value: number | undefined) => {
    if (value == null || !(SENSITIVE_LEVELS as readonly number[]).includes(value)) {
      return <span className="s2-hint">-</span>;
    }
    return (
      <span className="s2-badge s2-badge-neutral">
        {t(`metric.sensitive.${value}` as 'metric.sensitive.0')}
      </span>
    );
  };

  const defineTypeLabel = (type?: string) => {
    if (type === 'MEASURE') return t('metricExplore.define.measure');
    if (type === 'METRIC') return t('metricExplore.define.metric');
    if (type === 'FIELD') return t('metricExplore.define.field');
    return '-';
  };

  const inspectedExpr = useMemo(() => {
    if (!inspected) {
      return '';
    }
    return (
      inspected.metricDefineByMeasureParams?.expr ||
      inspected.metricDefineByMetricParams?.expr ||
      inspected.metricDefineByFieldParams?.expr ||
      (typeof inspected.expr === 'string' ? inspected.expr : '')
    );
  }, [inspected]);

  const editHref = (id: number) => `/model/metric/edit/${id}`;

  const actions = (row: MetricRow) => (
    <span className="s2-ds-actions s2-row-actions" onClick={(event) => event.stopPropagation()}>
      <button type="button" className="s2-link" data-testid={`metric-market-explore-${row.id}`}
        onClick={() => row.id != null && navigate(`/metric/detail/${row.id}`)}>
        {t('metricMarket.action.explore')}
      </button>
      {hasAdminResOf(row) && (
        <>
          <button type="button" className="s2-link" data-testid={`metric-market-edit-${row.id}`}
            onClick={() => row.id != null && navigate(editHref(row.id))}>
            {t('metric.action.edit')}
          </button>
          <MoreMenu
            label={t('common.more')}
            testId={`metric-market-more-${row.id}`}
            items={[
              {
                label: row.isPublish === 1 ? t('metricMarket.action.unpublish') : t('metricMarket.action.publish'),
                testId: `metric-market-publish-${row.id}`,
                disabled: busyId != null,
                onClick: () => void onTogglePublish(row, row.isPublish !== 1),
              },
              {
                label: t('metricMarket.action.delete'),
                danger: true,
                testId: `metric-market-delete-${row.id}`,
                onClick: () => setDeleteTarget(row),
              },
            ]}
          />
        </>
      )}
    </span>
  );

  return (
    <section className="s2-db-page s2-dataset-tab" data-testid="metric-market-page">
      <PageHeader
        title={t('metricMarket.title')}
        badge={
          <span className="s2-badge s2-badge-primary" data-testid="metric-market-total">
            {t('metricMarket.total').replace('{count}', String(total))}
          </span>
        }
        subtitle={t('metricMarket.subtitle')}
        actions={
          <Segmented
            value={view}
            onChange={switchView}
            testId="metric-market-view-toggle"
            ariaLabel={t('metricMarket.view.label')}
            options={[
              { value: 'table', label: t('metricMarket.view.table'), testId: 'metric-market-view-table' },
              { value: 'card', label: t('metricMarket.view.card'), testId: 'metric-market-view-card' },
            ]}
          />
        }
      />

      <div className="s2-card s2-market-filter-card">
        <div className="s2-market-filter-row">
          <input
            className="s2-input s2-qa-search"
            type="search"
            placeholder={t('metricMarket.search')}
            aria-label={t('metricMarket.search')}
            data-testid="metric-market-search"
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
            data-testid="metric-market-search-btn"
            onClick={() => {
              setKeyword(keywordInput.trim());
              setPage(1);
            }}
          >
            {t('metric.search.btn')}
          </button>
          <select
            className="s2-input s2-qa-select"
            aria-label={t('metricMarket.filter.domain')}
            data-testid="metric-market-domain-filter"
            value={domainId}
            onChange={(event) => {
              const raw = event.target.value;
              setDomainId(raw === '' ? '' : Number(raw));
              setPage(1);
            }}
          >
            <option value="">{t('metricMarket.filter.domain.all')}</option>
            {(domainQuery.data ?? []).map((domain) => (
              <option key={domain.id} value={domain.id}>
                {domain.name || domain.id}
              </option>
            ))}
          </select>

          <Segmented
            value={sensitiveLevel === '' ? '' : String(sensitiveLevel)}
            onChange={(next) => {
              setSensitiveLevel(next === '' ? '' : Number(next));
              setPage(1);
            }}
            ariaLabel={t('metric.filter.sensitive')}
            options={[
              { value: '', label: t('metric.sensitive.all') },
              ...SENSITIVE_LEVELS.map((level) => ({
                value: String(level),
                label: t(`metric.sensitive.${level}` as 'metric.sensitive.0'),
              })),
            ]}
          />
          <select
            className="s2-sr-only"
            tabIndex={-1}
            aria-label={t('metric.filter.sensitive')}
            data-testid="metric-market-sensitive-filter"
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

          <Segmented
            value={showFilter}
            onChange={(next) => {
              setShowFilter(next === 'onlyShowMe' || next === 'hasCollect' ? next : '');
              setPage(1);
            }}
            ariaLabel={t('metricMarket.filter.show')}
            options={[
              { value: '', label: t('metricMarket.filter.show.allShort') },
              { value: 'onlyShowMe', label: t('metricMarket.filter.show.onlyMine') },
              { value: 'hasCollect', label: t('metricMarket.filter.show.collected') },
            ]}
          />
          <select
            className="s2-sr-only"
            tabIndex={-1}
            aria-label={t('metricMarket.filter.show')}
            data-testid="metric-market-show-filter"
            value={showFilter}
            onChange={(event) => {
              const raw = event.target.value;
              setShowFilter(raw === 'onlyShowMe' || raw === 'hasCollect' ? raw : '');
              setPage(1);
            }}
          >
            <option value="">{t('metricMarket.filter.show.all')}</option>
            <option value="onlyShowMe">{t('metricMarket.filter.show.onlyMine')}</option>
            <option value="hasCollect">{t('metricMarket.filter.show.collected')}</option>
          </select>
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="s2-batch-bar s2-batch-bar-accent" data-testid="metric-market-batch-bar">
          <span className="s2-badge s2-badge-primary">
            {t('metricMarket.batch.selected').replace('{count}', String(selectedIds.length))}
          </span>
          {!allPermission && <span className="s2-hint">{t('metricMarket.batch.noPermission')}</span>}
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-market-batch-enable"
            disabled={batchBusy || !allPermission}
            onClick={() =>
              void runBatch('status', () => batchUpdateMetricStatus(selectedIds, STATUS_ONLINE), t('metric.toggle.success'))
            }
          >
            {t('metricMarket.batch.enable')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-market-batch-disable"
            disabled={batchBusy || !allPermission}
            onClick={() =>
              void runBatch('status', () => batchUpdateMetricStatus(selectedIds, STATUS_OFFLINE), t('metric.toggle.success'))
            }
          >
            {t('metricMarket.batch.disable')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-market-batch-publish"
            disabled={batchBusy}
            onClick={() => void runBatch('publish', () => batchMetricPublish(selectedIds, true), t('metricMarket.publish.success'))}
          >
            {t('metricMarket.batch.publish')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-market-batch-unpublish"
            disabled={batchBusy}
            onClick={() => void runBatch('unpublish', () => batchMetricPublish(selectedIds, false), t('metricMarket.publish.success'))}
          >
            {t('metricMarket.batch.unpublish')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-market-batch-delete"
            disabled={batchBusy || !allPermission}
            onClick={() => setBatchDeleteOpen(true)}
          >
            {t('metricMarket.batch.delete')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-market-batch-download"
            disabled={batchBusy}
            onClick={() => setDownloadOpen(true)}
          >
            {t('metricMarket.batch.download')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-market-batch-addClass"
            disabled={batchBusy}
            onClick={() => setClassOpen(true)}
          >
            {t('metricMarket.batch.addClass')}
          </button>
        </div>
      )}

      <div className="s2-market-layout">
        <div className="s2-market-main">
          {listQuery.isLoading ? (
            <p className="s2-empty">{t('common.loading')}</p>
          ) : listQuery.isError ? (
            <p className="s2-empty">{t('metricMarket.load.error')}</p>
          ) : view === 'card' ? (
            <div className="s2-market-cards" data-testid="metric-market-cards">
              {rows.length === 0 ? (
                <div className="s2-card">
                  <p className="s2-empty">{t('metricMarket.filter.empty')}</p>
                </div>
              ) : (
                rows.map((row) => (
                  <div
                    key={row.id}
                    className={`s2-ds-card s2-market-card${inspected?.id === row.id ? ' s2-selected' : ''}`}
                    data-testid={`metric-market-card-${row.id}`}
                    onClick={() => row.id != null && navigate(`/metric/detail/${row.id}`)}
                  >
                    <div className="s2-ds-card-head">
                      <span className="s2-ds-card-name">{row.name || '-'}</span>
                      {sensitiveBadge(row.sensitiveLevel)}
                    </div>
                    <code className="s2-mono s2-ds-bizname">{row.bizName || '-'}</code>
                    <p className="s2-hint s2-ds-card-desc">
                      {row.description || t('metricMarket.card.empty.desc')}
                    </p>
                    <div className="s2-ds-card-foot">
                      {statusBadge(row)}
                      <span className="s2-ds-actions" onClick={(event) => event.stopPropagation()}>
                        {row.id != null && (
                          <button
                            type="button"
                            className="s2-link"
                            onClick={() => setInspectedId(row.id as number)}
                          >
                            {t('metricMarket.inspector.preview')}
                          </button>
                        )}
                        {hasAdminResOf(row) && row.id != null && (
                          <button
                            type="button"
                            className="s2-link"
                            data-testid={`metric-market-card-edit-${row.id}`}
                            onClick={() => navigate(editHref(row.id as number))}
                          >
                            {t('metric.action.edit')}
                          </button>
                        )}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : rows.length === 0 ? (
            <div className="s2-card">
              <p className="s2-empty" data-testid="metric-market-empty">
                {keyword || sensitiveLevel !== '' || domainId !== '' || showFilter !== ''
                  ? t('metricMarket.filter.empty')
                  : t('metricMarket.empty')}
              </p>
            </div>
          ) : (
            <div className="s2-card s2-table-wrap s2-table-wrap-menu-open">
              <table className="s2-table">
                <thead>
                  <tr>
                    <th className="s2-col-check">
                      <input
                        type="checkbox"
                        aria-label={t('metric.select.all')}
                        data-testid="metric-market-select-all"
                        checked={
                          rows.length > 0 && rows.every((row) => row.id != null && selectedIds.includes(row.id))
                        }
                        onChange={() => {
                          const rowIds = rows.map((row) => row.id).filter((id): id is number => id != null);
                          const allSelected =
                            rows.length > 0 && rows.every((row) => row.id != null && selectedIds.includes(row.id));
                          setSelectedIds(allSelected ? [] : [...new Set([...selectedIds, ...rowIds])]);
                        }}
                      />
                    </th>
                    <th>{t('metricMarket.col.indicator')}</th>
                    <th>{t('metricMarket.col.sensitive')}</th>
                    <th>{t('metricMarket.col.descModel')}</th>
                    <th>{t('metricMarket.col.status')}</th>
                    <th>{t('metricMarket.col.createdBy')}</th>
                    <th>{t('metricMarket.col.updatedAt')}</th>
                    <th className="s2-col-action">{t('metricMarket.col.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      className={`s2-row-clickable${inspected?.id === row.id ? ' s2-row-active' : ''}`}
                      data-testid={`metric-market-row-${row.id}`}
                      onClick={() => row.id != null && setInspectedId(row.id)}
                    >
                      <td className="s2-col-check" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={t('metric.select.row').replace('{name}', row.name ?? '')}
                          data-testid={`metric-market-select-${row.id}`}
                          checked={row.id != null && selectedIds.includes(row.id)}
                          onChange={(event) => {
                            if (row.id == null) {
                              return;
                            }
                            const rowId = row.id;
                            setSelectedIds((prev) =>
                              event.target.checked
                                ? [...new Set([...prev, rowId])]
                                : prev.filter((item) => item !== rowId),
                            );
                          }}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="s2-link s2-model-name-link"
                          data-testid={`metric-market-name-${row.id}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (row.id != null) {
                              navigate(`/metric/detail/${row.id}`);
                            }
                          }}
                        >
                          {row.name || '-'}
                        </button>
                        <div className="s2-col-desc s2-mono">{row.bizName || '-'} · #{row.id}</div>
                      </td>
                      <td>{sensitiveBadge(row.sensitiveLevel)}</td>
                      <td className="s2-col-desc">{row.description || '-'}
                        {row.modelName != null && <div className="s2-hint">{t('metricMarket.model').replace('{name}', String(row.modelName))}</div>}
                      </td>
                      <td>{publishBadge(row)}</td>
                      <td>{row.createdBy || '-'}</td>
                      <td className="s2-col-desc">{formatUpdatedAt(row).slice(0, 16)}</td>
                      <td className="s2-col-action">{actions(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {total > 0 && (
            <div className="s2-pager" data-testid="metric-market-pager">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="metric-market-page-prev"
                disabled={page <= 1 || listQuery.isLoading}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              >
                {t('metric.page.prev')}
              </button>
              <span className="s2-hint" data-testid="metric-market-page-info">
                {t('metric.page.info')
                  .replace('{page}', String(page))
                  .replace('{pages}', String(totalPages))
                  .replace('{total}', String(total))}
              </span>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="metric-market-page-next"
                disabled={page >= totalPages || listQuery.isLoading}
                onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
              >
                {t('metric.page.next')}
              </button>
            </div>
          )}
        </div>

        <aside className="s2-market-inspector" data-testid="metric-market-inspector">
          <section className="s2-card s2-perm-panel">
            <div className="s2-perm-panel-head">
              <div className="s2-perm-panel-title-wrap s2-market-inspector-title-wrap">
                <span className="s2-badge s2-badge-primary">{t('metricMarket.inspector.badge')}</span>
                <h2 className="s2-perm-panel-title s2-market-inspector-name">
                  {inspected?.name || '-'}
                </h2>
              </div>
              {inspected?.id != null && (
                <code className="s2-mono s2-hint">#{inspected.id}</code>
              )}
            </div>

            {!inspected ? (
              <div className="s2-perm-panel-body">
                <p className="s2-hint">{t('metricMarket.inspector.empty')}</p>
              </div>
            ) : (
              <div className="s2-perm-panel-body">
                <div className="s2-ds-card-chips">
                  {sensitiveBadge(inspected.sensitiveLevel)}
                  {statusBadge(inspected)}
                  <span className={`s2-badge ${inspected.isPublish === 1 ? 's2-badge-primary' : 's2-badge-muted'}`}>
                    {inspected.isPublish === 1 ? t('metric.publish.yes') : t('metric.publish.no')}
                  </span>
                </div>

                <div className="s2-market-inspector-desc">
                  <div className="s2-market-meta-label">{t('metricMarket.inspector.desc')}</div>
                  <p className="s2-market-meta-value">
                    {inspected.description || t('metricMarket.inspector.noDesc')}
                  </p>
                </div>

                <div className="s2-market-inspector-grid">
                  <div>
                    <div className="s2-market-meta-label">{t('metricExplore.info.bizName')}</div>
                    <code className="s2-mono s2-market-meta-value">{inspected.bizName || '-'}</code>
                  </div>
                  <div>
                    <div className="s2-market-meta-label">{t('metricExplore.info.defineType')}</div>
                    <div className="s2-market-meta-value">{defineTypeLabel(inspected.metricDefineType)}</div>
                  </div>
                  <div>
                    <div className="s2-market-meta-label">{t('metricMarket.inspector.domainModel')}</div>
                    <div className="s2-market-meta-value">
                      {(inspected.domainId != null ? domainNameMap.get(inspected.domainId) : undefined) || '-'}
                      {inspected.modelName ? ` / ${String(inspected.modelName)}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="s2-market-meta-label">{t('metricExplore.info.classifications')}</div>
                    <div className="s2-ds-card-chips">
                      {Array.isArray(inspected.classifications) && inspected.classifications.length > 0 ? (
                        inspected.classifications.map((cls) => (
                          <span key={String(cls)} className="s2-badge s2-badge-muted">
                            {String(cls)}
                          </span>
                        ))
                      ) : (
                        <span className="s2-hint">-</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="s2-market-meta-label">{t('metricMarket.col.createdBy')}</div>
                    <div className="s2-market-meta-value">{inspected.createdBy || '-'}</div>
                  </div>
                  <div>
                    <div className="s2-market-meta-label">{t('metricMarket.col.updatedAt')}</div>
                    <div className="s2-market-meta-value">{formatUpdatedAt(inspected)}</div>
                  </div>
                </div>

                <div className="s2-market-inspector-expr">
                  <div className="s2-market-meta-label">{t('metricExplore.info.expr')}</div>
                  <pre className="s2-market-expr-code s2-mono">
                    {inspectedExpr || defineTypeLabel(inspected.metricDefineType)}
                  </pre>
                </div>

                <div className="s2-market-inspector-foot">
                  {inspected.id != null && (
                    <button
                      type="button"
                      className="s2-btn"
                      data-testid="metric-inspector-explore"
                      onClick={() => navigate(`/metric/detail/${inspected.id}`)}
                    >
                      {t('metricMarket.inspector.explore')} →
                    </button>
                  )}
                  {hasAdminResOf(inspected) && inspected.id != null && (
                    <button
                      type="button"
                      className="s2-btn s2-btn-secondary"
                      data-testid="metric-inspector-edit"
                      onClick={() => navigate(editHref(inspected.id as number))}
                    >
                      {t('metricMarket.inspector.edit')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('metricMarket.delete.title')}
          testId="metric-market-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('metricMarket.delete.title')}</p>
            <p className="s2-json-hint">
              {t('metricMarket.delete.body').replace('{name}', deleteTarget.name ?? '')}
            </p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="metric-market-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="metric-market-delete-confirm"
                disabled={deleting}
                onClick={() => void doDelete()}
              >
                {deleting ? t('database.action.deleting') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {batchDeleteOpen && (
        <Modal
          open
          onClose={() => setBatchDeleteOpen(false)}
          busy={batchBusy}
          ariaLabel={t('metricMarket.delete.title')}
          testId="metric-market-batch-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('metricMarket.delete.title')}</p>
            <p className="s2-json-hint">
              {t('metricMarket.batch.selected').replace('{count}', String(selectedIds.length))}
            </p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="metric-market-batch-delete-cancel"
                disabled={batchBusy}
                onClick={() => setBatchDeleteOpen(false)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="metric-market-batch-delete-confirm"
                disabled={batchBusy}
                onClick={() => void doBatchDelete()}
              >
                {batchBusy ? t('database.action.deleting') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {downloadOpen && (
        <Modal
          open
          onClose={() => setDownloadOpen(false)}
          busy={batchBusy}
          ariaLabel={t('metricMarket.download.title')}
          testId="metric-market-download-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('metricMarket.download.title')}</p>
            <div className="s2-field-row">
              <label className="s2-hint" htmlFor="metric-market-download-start">{t('metricMarket.download.start')}</label>
              <input
                id="metric-market-download-start"
                type="date"
                className="s2-input"
                data-testid="metric-market-download-start"
                value={downloadDraft.startDate}
                onChange={(event) =>
                  setDownloadDraft({ ...downloadDraft, startDate: event.target.value })
                }
              />
              <label className="s2-hint" htmlFor="metric-market-download-end">{t('metricMarket.download.end')}</label>
              <input
                id="metric-market-download-end"
                type="date"
                className="s2-input"
                data-testid="metric-market-download-end"
                value={downloadDraft.endDate}
                onChange={(event) =>
                  setDownloadDraft({ ...downloadDraft, endDate: event.target.value })
                }
              />
              <label className="s2-hint" htmlFor="metric-market-download-period">{t('metricMarket.download.period')}</label>
              <select
                id="metric-market-download-period"
                className="s2-input"
                data-testid="metric-market-download-period"
                value={downloadDraft.period}
                onChange={(event) =>
                  setDownloadDraft({
                    ...downloadDraft,
                    period: event.target.value === 'MONTH' ? 'MONTH' : 'DAY',
                  })
                }
              >
                <option value="DAY">{t('metricMarket.download.period.day')}</option>
                <option value="MONTH">{t('metricMarket.download.period.month')}</option>
              </select>
            </div>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="metric-market-download-cancel"
                disabled={batchBusy}
                onClick={() => setDownloadOpen(false)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn"
                data-testid="metric-market-download-confirm"
                disabled={batchBusy}
                onClick={() => {
                  setDownloadOpen(false);
                  void onBatchDownload();
                }}
              >
                {t('metricMarket.download.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {classOpen && (
        <Modal
          open
          onClose={() => setClassOpen(false)}
          busy={classSaving}
          ariaLabel={t('metricMarket.class.title')}
          testId="metric-market-class-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('metricMarket.class.title')}</p>
            <p className="s2-json-hint">
              {t('metricMarket.class.body').replace('{count}', String(selectedIds.length))}
            </p>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="metric-market-class-input">{t('metricMarket.class.input')}</label>
              <input
                id="metric-market-class-input"
                className="s2-input"
                data-testid="metric-market-class-input"
                placeholder={t('metric.editor.classifications.placeholder')}
                value={classText}
                onChange={(event) => setClassText(event.target.value)}
              />
            </div>
            {Array.isArray(classQuery.data) && classQuery.data.length > 0 && (
              <div className="s2-field">
                <span className="s2-field-label">{t('metricMarket.class.existing')}</span>
                <div className="s2-tag-row" data-testid="metric-market-class-existing">
                  {classQuery.data.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className="s2-btn s2-btn-secondary"
                      data-testid={`metric-market-class-chip-${name}`}
                      onClick={() =>
                        setClassText((prev) => (prev.trim() ? `${prev.replace(/,$/, '')},${name}` : name))
                      }
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="metric-market-class-cancel"
                disabled={classSaving}
                onClick={() => setClassOpen(false)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn"
                data-testid="metric-market-class-confirm"
                disabled={classSaving}
                onClick={() => void doSaveClassifications()}
              >
                {classSaving ? t('metric.editor.saving') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default MetricMarketPage;
