// 指标探索页(切片 p5-1;/metric/detail/:metricId;legacy Metric/Detail.tsx 164 行
// +MetricTrendSection/MetricTrend/MetricBasicInfo/MetricInfoSider)。
// 两页签=基础信息(定义信息等价移植)+指标探索(近 7/30/90 select+维度下钻+维度筛选 AND 组
// +手写 SVG 折线+明细表+下载);显式「查 询」按钮=legacy 真实语义,服务端 query 承载(§4.1)。
// 下钻关系模态=编辑态直落 updateMetric(P4b-2 同款,自写内联不动编辑台防回归);
// 收藏星=collect create/delete;定义信息三清单按 metricDefineType 切换。
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNMarket } from '../../shared/i18n/zh-CN-market';
import { zhCNMetric } from '../../shared/i18n/zh-CN-metric';
import { Modal } from '../../shared/ui/modal';
import { reportAction } from '../telemetry/telemetry';
import { queryDimensionList } from '../domain/api';
import {
  downloadMetricStruct,
  getDrillDownDimension,
  getMetric,
  queryDimValue,
  queryMetricStruct,
  setIndicatorStar,
  updateMetric,
} from './api';
import type {
  DrillDownDimensionItem,
  MetricRow,
  MetricStructQuery,
  StructFilter,
} from './api';
import {
  METRIC_DATE_FIELD,
  buildDetailColumns,
  buildDimValueQuery,
  buildRecentDateRange,
  buildStructQuery,
  buildTrendSeries,
  formatTrendValue,
  renderCellText,
  resolveColumnFormats,
  resolveDateColumn,
  sortRowsByDateColumn,
} from './explore-logic';
import { TrendChart } from './trend-chart';

registerMessages(zhCNMarket);
registerMessages(zhCNMetric);

const OPERATORS = ['=', 'IN', 'LIKE'] as const;
const TREND_ROW_NUMBER = 5;
type RangeDays = 7 | 30 | 90;

type FilterRowDraft = { dimensionBizName: string; operator: string; value: string };

export function MetricExplorePage() {
  const params = useParams<'metricId'>();
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const metricId =
    params.metricId && Number.isFinite(Number(params.metricId)) ? Number(params.metricId) : undefined;

  // ---- hydrate 三查询链级联(detail+drill 并行→ids→queryDimension;P4b-2 settle 教训)----
  const detailQuery = useQuery({
    queryKey: ['metric', 'detail', metricId],
    queryFn: () => getMetric(metricId as number),
    enabled: metricId != null,
  });
  const drillQuery = useQuery({
    queryKey: ['metric', 'drillDown', metricId],
    queryFn: () => getDrillDownDimension(metricId as number),
    enabled: metricId != null,
  });
  const drillIds = useMemo(
    () => (drillQuery.data ?? []).map((item) => item.dimensionId).filter((id) => Number.isFinite(id)),
    [drillQuery.data],
  );
  const drillIdsKey = drillIds.join(',');
  const drillListQuery = useQuery({
    queryKey: ['dimension', 'drillOptions', metricId, drillIdsKey],
    queryFn: () => queryDimensionList(undefined, drillIds),
    enabled: drillIds.length > 0,
  });

  const row: MetricRow | undefined = detailQuery.data;
  const dimensionList = useMemo(() => drillListQuery.data?.list ?? [], [drillListQuery.data]);
  const relationOptions = useMemo(
    () =>
      dimensionList
        .filter((item) => item.bizName)
        .map((item) => ({ value: item.bizName as string, label: item.name || (item.bizName as string), modelId: item.modelId ?? 0 })),
    [dimensionList],
  );

  const hydrating =
    detailQuery.isLoading ||
    drillQuery.isLoading ||
    (drillIds.length > 0 && drillListQuery.isLoading);
  const ready = Boolean(row) && !hydrating;

  // 下钻模态候选项=模型全量维度(legacy DimensionAndMetricRelationModal 勾选源)。
  const rowModelId =
    row?.modelId != null && Number.isFinite(Number(row.modelId)) ? Number(row.modelId) : undefined;
  const modelDimsQuery = useQuery({
    queryKey: ['dimension', 'list', rowModelId],
    queryFn: () => queryDimensionList(rowModelId as number),
    enabled: rowModelId != null,
  });
  const modelDims = useMemo(() => modelDimsQuery.data?.list ?? [], [modelDimsQuery.data]);

  // ---- 收藏星(initState=isCollect;collect create/delete)----
  const [starState, setStarState] = useState<boolean | null>(null);
  useEffect(() => {
    setStarState(Boolean(row?.isCollect));
  }, [row?.id, row?.isCollect]);
  const [starBusy, setStarBusy] = useState(false);
  const onStar = async () => {
    if (!row?.id || starBusy) {
      return;
    }
    const next = !starState;
    setStarBusy(true);
    try {
      await setIndicatorStar(row.id, 'metric', next);
      reportAction('metricExplore.star', 'success');
      message.success(t('metricExplore.star.success'));
      setStarState(next);
    } catch {
      reportAction('metricExplore.star', 'fail');
      message.error(t('metricExplore.star.fail'));
    } finally {
      setStarBusy(false);
    }
  };

  // ---- 查询条件 state(改条件只写 state,点「查 询」才发请求=legacy 语义)----
  const [rangeDays, setRangeDays] = useState<RangeDays>(7);
  const [drillBizNames, setDrillBizNames] = useState<string[]>([]);
  const [filterRows, setFilterRows] = useState<FilterRowDraft[]>([]);
  const [transformState, setTransformState] = useState(false);
  const [queryNonce, setQueryNonce] = useState(0);
  const appliedRef = useRef<MetricStructQuery | null>(null);
  const autoRanIdRef = useRef<number | undefined>(undefined);

  // 路由切换至另一指标时重置探索状态与首查标记，避免沿用上一指标的筛选/下钻与查询结果
  useEffect(() => {
    autoRanIdRef.current = undefined;
    appliedRef.current = null;
    setQueryNonce(0);
    setRangeDays(7);
    setTransformState(false);
    setDrillBizNames([]);
    setFilterRows([]);
    setSuggestions({});
  }, [metricId]);

  const dateRange = useMemo(() => buildRecentDateRange(rangeDays), [rangeDays]);

  const runQuery = (overrides?: {
    drillBizNames?: string[];
    filterRows?: FilterRowDraft[];
    rangeDays?: RangeDays;
    isTransform?: boolean;
  }) => {
    if (!row?.id) {
      return;
    }
    const activeFilters = overrides?.filterRows ?? filterRows;
    const activeDrill = overrides?.drillBizNames ?? drillBizNames;
    const activeRange = overrides?.rangeDays != null ? buildRecentDateRange(overrides.rangeDays) : dateRange;
    const activeTransform = overrides?.isTransform ?? transformState;
    const filters: StructFilter[] = activeFilters
      .filter((item) => item.dimensionBizName && item.value.trim())
      .map((item) => ({
        bizName: item.dimensionBizName,
        operator: item.operator,
        value:
          item.operator === 'IN'
            ? item.value
                .split(',')
                .map((part) => part.trim())
                .filter(Boolean)
            : item.value.trim(),
      }));
    appliedRef.current = buildStructQuery({
      metric: { id: row.id, domainId: row.domainId as number },
      dimensionBizNames: activeDrill,
      dimensionList,
      filters,
      dateRange: activeRange,
      isTransform: activeTransform,
    });
    setQueryNonce((prev) => prev + 1);
  };

  // hydrate 完成自动首查(含路由切至已缓存指标时按 metricId 触发)。
  useEffect(() => {
    if (ready && row?.id != null && autoRanIdRef.current !== row.id) {
      autoRanIdRef.current = row.id;
      runQuery({ drillBizNames: [], filterRows: [], rangeDays: 7, isTransform: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, row?.id]);

  const structQuery = useQuery({
    queryKey: ['metric', 'struct', metricId, queryNonce],
    queryFn: () => {
      if (!appliedRef.current) {
        return Promise.reject(new Error(t('metricExplore.query.fail')));
      }
      return queryMetricStruct(appliedRef.current);
    },
    enabled: queryNonce > 0,
  });

  useEffect(() => {
    if (structQuery.isError) {
      reportAction('metricExplore.query', 'fail');
    }
  }, [structQuery.isError]);

  const resp = structQuery.data;
  const columns = useMemo(() => resp?.columns ?? [], [resp]);
  // 日期行键从响应列动态解析(H2 showType='DATE' 列名 imp_date;勘误 §10),无列退常量
  const dateColumnName = useMemo(
    () => resolveDateColumn(columns)?.nameEn ?? METRIC_DATE_FIELD,
    [columns],
  );
  const rows = useMemo(
    () => sortRowsByDateColumn(resp?.resultList ?? [], columns),
    [resp, columns],
  );
  const authMessage =
    resp?.queryAuthorization?.message || (structQuery.isError ? String(structQuery.error?.message ?? '') : '');
  const metricBizName = row?.bizName ?? '';
  const format = useMemo(() => resolveColumnFormats(columns, metricBizName), [columns, metricBizName]);
  const trend = useMemo(
    () =>
      buildTrendSeries({
        rows,
        metricColumn: metricBizName,
        metricName: row?.name || metricBizName,
        dateField: dateColumnName,
        groupField: drillBizNames[drillBizNames.length - 1],
        rowNumber: TREND_ROW_NUMBER,
      }),
    [rows, metricBizName, row?.name, dateColumnName, drillBizNames],
  );
  const detailCols = useMemo(
    () => buildDetailColumns(columns, dateColumnName, metricBizName),
    [columns, dateColumnName, metricBizName],
  );

  // ---- 维度筛选行操作与值候选 ----
  const [suggestions, setSuggestions] = useState<Record<number, string[]>>({});
  const [pickBusyRow, setPickBusyRow] = useState<number | null>(null);

  const pickSuggestions = async (index: number) => {
    const draft = filterRows[index];
    const option = relationOptions.find((item) => item.value === draft?.dimensionBizName);
    if (!draft?.dimensionBizName || !option || pickBusyRow != null) {
      return;
    }
    setPickBusyRow(index);
    try {
      const respData = await queryDimValue(
        buildDimValueQuery({
          dimensionBizName: draft.dimensionBizName,
          value: draft.value.trim(),
          modelId: option.modelId,
          dateRange,
        }),
      );
      const values = (respData.resultList ?? [])
        .map((item) => item[draft.dimensionBizName])
        .filter((value) => value != null)
        .map((value) => String(value))
        .slice(0, 50);
      setSuggestions((prev) => ({ ...prev, [index]: values }));
    } catch {
      setSuggestions((prev) => ({ ...prev, [index]: [] }));
    } finally {
      setPickBusyRow(null);
    }
  };

  const setFilterRow = (index: number, patch: Partial<FilterRowDraft>) => {
    setFilterRows((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  // ---- 下载(首个成功查询后可用,legacy downloadBtnDisabledState)----
  const [downloading, setDownloading] = useState(false);
  const onDownload = async () => {
    if (!appliedRef.current || downloading) {
      return;
    }
    setDownloading(true);
    try {
      await downloadMetricStruct(appliedRef.current);
      reportAction('metricExplore.download', 'success');
    } catch {
      reportAction('metricExplore.download', 'fail');
      message.error(t('metricMarket.download.fail'));
    } finally {
      setDownloading(false);
    }
  };

  // 转置=isTransform 服务端参数(legacy 切换仅写 state 下次查询生效,此处立即重查)。
  const onTransform = () => {
    const next = !transformState;
    setTransformState(next);
    appliedRef.current = appliedRef.current && { ...appliedRef.current, isTransform: next };
    setQueryNonce((n) => n + 1);
  };

  // ---- 下钻关系模态(编辑态直落 updateMetric)----
  const [drillModalOpen, setDrillModalOpen] = useState(false);
  const [drillDraft, setDrillDraft] = useState<DrillDownDimensionItem[]>([]);
  const [drillSaving, setDrillSaving] = useState(false);

  const drillCount = (row?.relateDimension?.drillDownDimensions as DrillDownDimensionItem[] | undefined)?.length ?? 0;

  const openDrillModal = () => {
    setDrillDraft(
      (row?.relateDimension?.drillDownDimensions as DrillDownDimensionItem[] | undefined) ?? [],
    );
    setDrillModalOpen(true);
  };

  const toggleDrill = (dimensionId: number, checked: boolean) => {
    setDrillDraft((prev) =>
      checked
        ? [...prev, { dimensionId }]
        : prev.filter((item) => item.dimensionId !== dimensionId),
    );
  };

  const confirmDrill = async () => {
    if (!row || drillSaving) {
      return;
    }
    setDrillSaving(true);
    try {
      await updateMetric({
        ...row,
        relateDimension: {
          ...((row.relateDimension as Record<string, unknown> | undefined) || {}),
          drillDownDimensions: drillDraft,
        },
      });
      reportAction('metricExplore.drill.save', 'success');
      message.success(t('metricExplore.drill.success'));
      setDrillModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['metric', 'detail', metricId] });
      await queryClient.invalidateQueries({ queryKey: ['metric', 'drillDown', metricId] });
    } catch {
      reportAction('metricExplore.drill.save', 'fail');
      message.error(t('metricExplore.drill.fail'));
    } finally {
      setDrillSaving(false);
    }
  };

  // ---- 定义信息三清单(MetricBasicInfo 等价)----
  const defineInfo = useMemo(() => {
    if (!row) {
      return null;
    }
    const type = row.metricDefineType;
    if (type === 'MEASURE') {
      const params = row.metricDefineByMeasureParams;
      return {
        name: t('metricExplore.define.measure'),
        listName: t('metricExplore.info.listName.measure'),
        expr: params?.expr ?? '',
        rows: (params?.measures ?? []) as Record<string, unknown>[],
        cols: [
          { key: 'bizName', title: t('metricExplore.col.measureName') },
          { key: 'constraint', title: t('metricExplore.col.constraint') },
          { key: 'agg', title: t('metricExplore.col.agg') },
        ],
      };
    }
    if (type === 'METRIC') {
      const params = row.metricDefineByMetricParams;
      return {
        name: t('metricExplore.define.metric'),
        listName: t('metricExplore.info.listName.metric'),
        expr: params?.expr ?? '',
        rows: (params?.metrics ?? []) as Record<string, unknown>[],
        cols: [
          { key: 'name', title: t('metricExplore.col.name') },
          { key: 'bizName', title: t('metricExplore.col.bizName') },
        ],
      };
    }
    if (type === 'FIELD') {
      const params = row.metricDefineByFieldParams;
      return {
        name: t('metricExplore.define.field'),
        listName: t('metricExplore.info.listName.field'),
        expr: params?.expr ?? '',
        rows: (params?.fields ?? []) as Record<string, unknown>[],
        cols: [
          { key: 'fieldName', title: t('metricExplore.col.fieldName') },
          { key: 'dataType', title: t('metricExplore.col.dataType') },
        ],
      };
    }
    return null;
  }, [row]);

  // ---- 渲染 ----
  if (metricId == null || detailQuery.isError) {
    return (
      <div className="s2-db-page" data-testid="metric-explore-page">
        <p className="s2-empty">{t('metricExplore.load.error')}</p>
      </div>
    );
  }
  if (hydrating || !row) {
    return (
      <div className="s2-db-page" data-testid="metric-explore-page">
        <p className="s2-empty">{t('common.loading')}</p>
      </div>
    );
  }

  const sensitiveLabel =
    row.sensitiveLevel != null
      ? t(`metric.sensitive.${row.sensitiveLevel}` as 'metric.sensitive.0')
      : '-';
  const sensitiveBadgeClass =
    row.sensitiveLevel === 2
      ? 's2-badge s2-badge-error'
      : row.sensitiveLevel === 1
        ? 's2-badge s2-badge-warning'
        : 's2-badge s2-badge-muted';
  const isPublished = row.isPublish === 1;
  const aliases = (row.alias ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const classifications = Array.isArray(row.classifications) ? row.classifications : [];
  const showTrend = row.containsPartitionDimensions !== false;
  const gotoModel =
    Boolean(row.hasAdminRes) &&
    row.domainId != null &&
    row.modelId != null;
  const dataFormatSummary =
    row.dataFormatType === 'percent'
      ? t('metricExplore.info.formatPercent')
      : row.dataFormatType === 'decimal'
        ? t('metricExplore.info.formatDecimal')
        : t('metricExplore.info.formatDefault');
  const creatorUpdated = [
    row.createdBy ? String(row.createdBy) : '-',
    row.updatedAt ? String(row.updatedAt).slice(0, 10) : '-',
  ].join(' · ');

  return (
    <section className="s2-db-page s2-wide-page s2-explore-page" data-testid="metric-explore-page">
      {/* 1. 顶栏圆角白卡 */}
      <header className="s2-explore-head-card">
        <div className="s2-explore-head-left">
          <button
            type="button"
            className="s2-btn s2-btn-secondary s2-explore-back-btn"
            data-testid="metric-explore-back"
            aria-label={t('metricExplore.back')}
            title={t('metricExplore.back')}
            onClick={() => navigate('/metric')}
          >
            ←
          </button>
          <div className="s2-explore-head-info">
            <div className="s2-explore-title-row">
              <h1 className="s2-explore-title" data-testid="metric-explore-title">
                {row.name || '-'}
              </h1>
              <span className="s2-explore-biz s2-mono">{row.bizName || '-'}</span>
              <span className={sensitiveBadgeClass}>{sensitiveLabel}</span>
              <span className={`s2-badge ${isPublished ? 's2-badge-success' : 's2-badge-muted'}`}>
                {isPublished ? t('metric.publish.yes') : t('metric.publish.no')}
              </span>
              <button
                type="button"
                className={`s2-btn s2-btn-secondary s2-explore-star-btn${starState ? ' s2-star-on' : ''}`}
                data-testid="metric-explore-star"
                aria-label={starState ? t('metricExplore.star.remove') : t('metricExplore.star.add')}
                disabled={starBusy}
                onClick={() => void onStar()}
              >
                {starState ? '★' : '☆'}
              </button>
            </div>
            <p className="s2-explore-desc">
              {row.description || t('metricMarket.inspector.noDesc')}
            </p>
          </div>
        </div>
        <div className="s2-explore-head-actions">
          <span className="s2-hint" data-testid="metric-explore-drill-count">
            {t('metricExplore.sider.drill')}{' '}
            {t('metricExplore.sider.drill.count').replace('{count}', String(drillCount))}
          </span>
          {Boolean(row.hasAdminRes) && (
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              data-testid="metric-explore-drill-open"
              onClick={openDrillModal}
            >
              {t('metricExplore.sider.drill.open')}
            </button>
          )}
          {Boolean(row.hasAdminRes) && row.id != null && (
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              data-testid="metric-explore-edit"
              onClick={() => navigate(`/metric/detail/edit/${row.id}`)}
            >
              {t('metricMarket.inspector.edit')}
            </button>
          )}
          {gotoModel && (
            <button
              type="button"
              className="s2-link"
              data-testid="metric-explore-goto-model"
              onClick={() => navigate(`/model/model/${row.domainId}/${row.modelId}`)}
            >
              {t('metricExplore.sider.goto')}
            </button>
          )}
          {showTrend && (
            <button
              type="button"
              className="s2-btn"
              data-testid="metric-explore-query"
              onClick={() => runQuery()}
            >
              {t('metricExplore.query')}
            </button>
          )}
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-explore-download"
            disabled={downloading || !structQuery.isSuccess}
            title={structQuery.isSuccess ? undefined : t('metricExplore.table.download.disabled')}
            onClick={() => void onDownload()}
          >
            {t('metricExplore.table.download')}
          </button>
        </div>
      </header>

      {/* 2. 4 列紧凑口径定义圆角卡 */}
      <div className="s2-explore-card" data-testid="metric-explore-basic">
        <div className="s2-explore-card-head">
          <h2 className="s2-explore-card-title">{t('metricExplore.info.define')}</h2>
          <span className="s2-badge s2-badge-muted s2-mono">#{row.id ?? '-'}</span>
        </div>
        <div className="s2-explore-def-grid">
          <div className="s2-explore-def-item">
            <span className="s2-explore-def-label">{t('metricExplore.info.name')}</span>
            <span className="s2-explore-def-val">{row.name || '-'}</span>
          </div>
          <div className="s2-explore-def-item">
            <span className="s2-explore-def-label">{t('metricExplore.info.bizName')}</span>
            <span className="s2-explore-def-val s2-mono">{row.bizName || '-'}</span>
          </div>
          <div className="s2-explore-def-item">
            <span className="s2-explore-def-label">{t('metricExplore.info.alias')}</span>
            <span className="s2-explore-def-val s2-tag-row">
              {aliases.length > 0
                ? aliases.map((alias) => (
                    <span key={alias} className="s2-badge">
                      {alias}
                    </span>
                  ))
                : '-'}
            </span>
          </div>
          <div className="s2-explore-def-item">
            <span className="s2-explore-def-label">{t('metricExplore.info.classifications')}</span>
            <span className="s2-explore-def-val s2-tag-row">
              {classifications.length > 0
                ? classifications.map((name) => (
                    <span key={String(name)} className="s2-badge s2-badge-primary">
                      {String(name)}
                    </span>
                  ))
                : '-'}
            </span>
          </div>
          <div className="s2-explore-def-item">
            <span className="s2-explore-def-label">{t('metricExplore.info.modelName')}</span>
            <span className="s2-explore-def-val" data-testid="metric-explore-model-name">
              {row.modelName ? String(row.modelName) : t('metricExplore.sider.model.empty')}
            </span>
          </div>
          <div className="s2-explore-def-item">
            <span className="s2-explore-def-label">{t('metricExplore.info.defineType')}</span>
            <span className="s2-explore-def-val" data-testid="metric-explore-define-type">
              {defineInfo ? defineInfo.name : t('metricExplore.info.define.empty')}
            </span>
          </div>
          <div className="s2-explore-def-item">
            <span className="s2-explore-def-label">{t('metricExplore.info.dataFormat')}</span>
            <span className="s2-explore-def-val">{dataFormatSummary}</span>
          </div>
          <div className="s2-explore-def-item">
            <span className="s2-explore-def-label">{t('metricExplore.info.creatorUpdated')}</span>
            <span className="s2-explore-def-val">{creatorUpdated}</span>
          </div>
        </div>

        {defineInfo ? (
          <div className="s2-explore-define-detail">
            <div className="s2-explore-expr-wrap">
              <span className="s2-explore-def-label">{t('metricExplore.info.expr')}</span>
              <pre className="s2-explore-expr-code s2-mono">{defineInfo.expr || '-'}</pre>
            </div>
            <div className="s2-explore-define-list">
              <p className="s2-explore-def-label">{defineInfo.listName}</p>
              <div className="s2-table-scroll">
                <table className="s2-table" data-testid="metric-explore-define-table">
                  <thead>
                    <tr>
                      {defineInfo.cols.map((col) => (
                        <th key={col.key}>{col.title}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {defineInfo.rows.map((item, index) => (
                      <tr key={index}>
                        {defineInfo.cols.map((col) => (
                          <td
                            key={col.key}
                            className={col.key === 'constraint' ? 's2-col-desc' : ''}
                          >
                            {renderCellText(item[col.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <p className="s2-empty">{t('metricExplore.info.define.empty')}</p>
        )}
      </div>

      {/* 3. 查询与下钻条件圆角卡 + 4. 左趋势图 / 右 400px 明细表双栏 */}
      <div className="s2-explore-section" data-testid="metric-explore-section">
        {showTrend && (
          <div className="s2-explore-card s2-explore-query-card">
            <div className="s2-explore-query-row">
              <div className="s2-explore-control-group">
                <label className="s2-explore-def-label" htmlFor="metric-explore-range">
                  {t('metricExplore.range')}
                </label>
                <select
                  id="metric-explore-range"
                  className="s2-input s2-qa-select"
                  data-testid="metric-explore-range"
                  value={rangeDays}
                  onChange={(event) => setRangeDays(Number(event.target.value) as RangeDays)}
                >
                  <option value={7}>{t('metricExplore.range.7')}</option>
                  <option value={30}>{t('metricExplore.range.30')}</option>
                  <option value={90}>{t('metricExplore.range.90')}</option>
                </select>
              </div>

              <div className="s2-explore-control-group s2-explore-drill-wrap">
                <span className="s2-explore-def-label">{t('metricExplore.drillGroup')}</span>
                <div
                  className="s2-explore-pill-group"
                  data-testid="metric-explore-drill-group"
                >
                  {relationOptions.length === 0 && <span className="s2-hint">-</span>}
                  {relationOptions.map((option) => {
                    const active = drillBizNames.includes(option.value);
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={`s2-explore-pill${active ? ' s2-selected' : ''}`}
                        data-testid={`metric-explore-drill-opt-${option.value}`}
                        aria-pressed={active}
                        onClick={() =>
                          setDrillBizNames((prev) =>
                            prev.includes(option.value)
                              ? prev.filter((item) => item !== option.value)
                              : [...prev, option.value],
                          )
                        }
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                className={`s2-btn s2-btn-secondary s2-explore-transform-btn${transformState ? ' s2-selected' : ''}`}
                data-testid="metric-explore-transform"
                aria-pressed={transformState}
                title={t('metricExplore.table.transform')}
                onClick={onTransform}
              >
                ⇄ {t('metricExplore.table.transform')}
              </button>
            </div>

            <div className="s2-explore-filter-row" data-testid="metric-explore-filters">
              <span className="s2-explore-def-label">{t('metricExplore.dimFilter')}</span>
              <div className="s2-explore-filter-list">
                {filterRows.map((draft, index) => (
                  <div key={index} className="s2-filter-row">
                    <select
                      className="s2-input s2-qa-select"
                      aria-label={t('metricExplore.dimFilter.dim')}
                      data-testid={`metric-explore-filter-dim-${index}`}
                      value={draft.dimensionBizName}
                      onChange={(event) =>
                        setFilterRow(index, { dimensionBizName: event.target.value })
                      }
                    >
                      <option value="">{t('metricExplore.dimFilter.dim')}</option>
                      {relationOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <select
                      className="s2-input s2-qa-select s2-qa-select-narrow"
                      aria-label="operator"
                      data-testid={`metric-explore-filter-op-${index}`}
                      value={draft.operator}
                      onChange={(event) => setFilterRow(index, { operator: event.target.value })}
                    >
                      {OPERATORS.map((operator) => (
                        <option key={operator} value={operator}>
                          {operator}
                        </option>
                      ))}
                    </select>
                    <input
                      className="s2-input s2-qa-search"
                      list={`metric-explore-dimvalues-${index}`}
                      placeholder={
                        draft.dimensionBizName
                          ? t('metricExplore.dimFilter.value')
                          : t('metricExplore.dimFilter.value.first')
                      }
                      aria-label={t('metricExplore.dimFilter.value')}
                      data-testid={`metric-explore-filter-value-${index}`}
                      value={draft.value}
                      onChange={(event) => setFilterRow(index, { value: event.target.value })}
                    />
                    <datalist id={`metric-explore-dimvalues-${index}`}>
                      {(suggestions[index] ?? []).map((value) => (
                        <option key={value} value={value} />
                      ))}
                    </datalist>
                    <button
                      type="button"
                      className="s2-btn s2-btn-secondary"
                      data-testid={`metric-explore-filter-pick-${index}`}
                      disabled={!draft.dimensionBizName || pickBusyRow != null}
                      onClick={() => void pickSuggestions(index)}
                    >
                      {t('metricExplore.dimFilter.pickValues')}
                    </button>
                    <button
                      type="button"
                      className="s2-btn s2-btn-secondary"
                      aria-label={t('metricExplore.dimFilter.remove')}
                      data-testid={`metric-explore-filter-remove-${index}`}
                      onClick={() => {
                        setFilterRows((prev) => prev.filter((_, i) => i !== index));
                        setSuggestions((prev) => {
                          const next: Record<number, string[]> = {};
                          Object.entries(prev).forEach(([k, v]) => {
                            const num = Number(k);
                            if (num < index) {
                              next[num] = v;
                            } else if (num > index) {
                              next[num - 1] = v;
                            }
                          });
                          return next;
                        });
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="metric-explore-filter-add"
                  onClick={() =>
                    setFilterRows((prev) => [
                      ...prev,
                      { dimensionBizName: '', operator: 'IN', value: '' },
                    ])
                  }
                >
                  ＋ {t('metricExplore.dimFilter.add')}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className={showTrend ? 's2-explore-split' : 's2-explore-single'}>
          {showTrend && (
            <div className="s2-explore-card s2-explore-chart-card">
              <div className="s2-explore-card-head">
                <h2 className="s2-explore-card-title">{t('metricExplore.chart.title')}</h2>
                <span className="s2-badge s2-badge-muted">
                  {t(`metricExplore.range.${rangeDays}` as 'metricExplore.range.7')}
                </span>
              </div>
              {authMessage && (
                <p className="s2-field-error" data-testid="metric-explore-auth">
                  {authMessage}
                </p>
              )}
              {structQuery.isLoading ? (
                <p className="s2-empty">{t('common.loading')}</p>
              ) : (
                <TrendChart
                  dates={trend.dates}
                  series={trend.series}
                  format={format}
                  testIdPrefix="metric-explore"
                />
              )}
            </div>
          )}

          <div className="s2-explore-card s2-explore-table-card">
            <div className="s2-explore-card-head">
              <h2 className="s2-explore-card-title">{t('metricExplore.table.title')}</h2>
              <span className="s2-badge s2-badge-primary">
                {t('metricExplore.table.rows').replace('{count}', String(rows.length))}
              </span>
              {!showTrend && (
                <button
                  type="button"
                  className={`s2-btn s2-btn-secondary${transformState ? ' s2-selected' : ''}`}
                  data-testid="metric-explore-transform"
                  aria-pressed={transformState}
                  title={t('metricExplore.table.transform')}
                  onClick={onTransform}
                >
                  ⇄
                </button>
              )}
            </div>
            {!showTrend && authMessage && (
              <p className="s2-field-error" data-testid="metric-explore-auth">
                {authMessage}
              </p>
            )}
            {detailCols.length === 0 ? (
              <p className="s2-empty">{t('metricExplore.chart.empty')}</p>
            ) : (
              <div className="s2-explore-table-scroll">
                <table className="s2-table" data-testid="metric-explore-table">
                  <thead>
                    <tr>
                      {detailCols.map((col) => (
                        <th key={col.key} className={col.isDate ? 's2-col-date' : ''}>
                          {col.title}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((item, index) => (
                      <tr key={index}>
                        {detailCols.map((col) => (
                          <td
                            key={col.key}
                            className={col.key === metricBizName ? 's2-col-num' : ''}
                          >
                            {col.key === metricBizName
                              ? item[col.key] != null && item[col.key] !== ''
                                ? formatTrendValue(Number(item[col.key]), format)
                                : '-'
                              : renderCellText(item[col.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {drillModalOpen && (
        <Modal
          open
          onClose={() => setDrillModalOpen(false)}
          busy={drillSaving}
          ariaLabel={t('metric.drill.title')}
          testId="metric-explore-drill-modal"
          dialogClassName="s2-modal s2-modal-wide"
        >
          <div className="s2-modal-body">
              <p className="s2-sql-title">{t('metric.drill.title')}</p>
              {modelDimsQuery.isLoading ? (
                <p className="s2-empty">{t('common.loading')}</p>
              ) : modelDims.length === 0 ? (
                <p className="s2-empty">{t('metric.drill.empty')}</p>
              ) : (
                <div className="s2-check-list">
                  {modelDims.map((item) => (
                    <label key={item.id} className="s2-check-row">
                      <input
                        type="checkbox"
                        data-testid={`metric-explore-drill-dim-${item.id}`}
                        checked={drillDraft.some((drill) => drill.dimensionId === item.id)}
                        disabled={item.id == null}
                        onChange={(event) =>
                          item.id != null && toggleDrill(item.id, event.target.checked)
                        }
                      />
                      <span>{item.name || item.bizName || item.id}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="s2-editor-foot">
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="metric-explore-drill-cancel"
                  disabled={drillSaving}
                  onClick={() => setDrillModalOpen(false)}
                >
                  {t('database.action.cancel')}
                </button>
                <button
                  type="button"
                  className="s2-btn"
                  data-testid="metric-explore-drill-confirm"
                  disabled={drillSaving}
                  onClick={() => void confirmDrill()}
                >
                  {drillSaving ? t('metric.editor.saving') : t('database.action.confirm')}
                </button>
              </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default MetricExplorePage;
