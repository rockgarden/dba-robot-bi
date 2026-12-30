// 模型详情深链(切片 p4b-1 壳+p4b-2 指标页签转正+p4b-3 维度/权限页签转正+va-f20 统一圆角头卡;
// /model/model/:domainId/:modelId;页签态走 search params)。
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNModel } from '../../shared/i18n/zh-CN-model';
import { reportAction } from '../telemetry/telemetry';
import { getDomainList } from '../domain/api';
import { getModel } from './api';
import { modelStatusKey } from './model-logic';

// 指标页签列表独立 chunk(切片 p4b-2;size-limit metric-list-tab 条目)
const MetricListTab = lazy(() => import('../metric/metric-list-tab'));
// 维度页签列表独立 chunk(切片 p4b-3;含维度值设置模态)
const DimensionListTab = lazy(() => import('../dimension/dimension-list-tab'));
// 模型权限页签独立 chunk(切片 p4b-3;邀请成员+资源授权)
const ModelPermissionTab = lazy(() => import('./permission-tab'));

type DetailTab = 'metric' | 'dimension' | 'permission';
const DETAIL_TABS: DetailTab[] = ['metric', 'dimension', 'permission'];

// 深链骨架独立 chunk:模型域字典随本模块加载懒注册(i18n 第五刀)。
registerMessages(zhCNModel);

export function ModelDetailPage() {
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [metricTotal, setMetricTotal] = useState<number | null>(null);
  const [dimensionTotal, setDimensionTotal] = useState<number | null>(null);

  const domainId = Number(params.domainId);
  const modelId = Number(params.modelId);
  const valid =
    Number.isInteger(domainId) && domainId > 0 && Number.isInteger(modelId) && modelId > 0;

  const tabParam = searchParams.get('tab');
  const tab: DetailTab = DETAIL_TABS.includes(tabParam as DetailTab)
    ? (tabParam as DetailTab)
    : 'metric';

  const detailQuery = useQuery({
    queryKey: ['model', 'detail', modelId],
    queryFn: () => getModel(modelId),
    enabled: valid,
  });
  // 操作门控真源=域行 hasEditPermission(摸底勘误:getModel 顶层不返回该字段,
  // 与 P4b-1 列表同源走 getDomainList 缓存;模型行级权限后端不区分)
  const domainQuery = useQuery({
    queryKey: ['domain', 'list'],
    queryFn: getDomainList,
    enabled: valid,
    staleTime: 30_000,
  });
  const editable = useMemo(
    () => Boolean(domainQuery.data?.find((row) => row.id === domainId)?.hasEditPermission),
    [domainQuery.data, domainId],
  );

  useEffect(() => {
    reportAction('model.detail.page_view', 'success');
  }, []);

  useEffect(() => {
    setMetricTotal(null);
    setDimensionTotal(null);
  }, [modelId]);

  const row = detailQuery.data;
  const statusBadge = useMemo(() => {
    const key = modelStatusKey(row?.status);
    if (!key) {
      return <span className="s2-badge s2-badge-muted">{String(row?.status ?? '-')}</span>;
    }
    return (
      <span className={`s2-badge ${key === 'online' ? 's2-badge-success' : 's2-badge-warning'}`}>
        {t(`model.status.${key}` as 'model.status.online')}
      </span>
    );
  }, [row?.status]);

  const back = () => navigate(`/model?domainId=${domainId}&tab=modelManage`);

  const tabCountFor = (key: DetailTab): number | null => {
    if (key === 'metric') {
      return metricTotal;
    }
    if (key === 'dimension') {
      return dimensionTotal;
    }
    return null;
  };

  return (
    <div className="s2-db-page s2-dataset-tab" data-testid="model-detail-page">
      {detailQuery.isError ? (
        <div className="s2-card">
          <div className="s2-dse-head-left">
            <button
              type="button"
              className="s2-btn s2-btn-secondary s2-dse-back-btn"
              aria-label={t('model.detail.back')}
              data-testid="model-detail-back"
              onClick={back}
            >
              ←
            </button>
            <p className="s2-empty">{t('model.detail.load.error')}</p>
          </div>
        </div>
      ) : detailQuery.isSuccess && !row?.id ? (
        <div className="s2-card">
          <div className="s2-dse-head-left">
            <button
              type="button"
              className="s2-btn s2-btn-secondary s2-dse-back-btn"
              aria-label={t('model.detail.back')}
              data-testid="model-detail-back"
              onClick={back}
            >
              ←
            </button>
            <p className="s2-empty" data-testid="model-detail-notfound">{t('model.detail.notFound')}</p>
          </div>
        </div>
      ) : (
        <>
          <section className="s2-domain-header-card">
            <div className="s2-domain-head">
              <div className="s2-domain-head-main">
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary s2-dse-back-btn"
                  aria-label={t('model.detail.back')}
                  data-testid="model-detail-back"
                  onClick={back}
                >
                  ←
                </button>
                <div className="s2-domain-head-info">
                  <div className="s2-domain-head-title-row">
                    <h1 className="s2-domain-head-title">
                      {detailQuery.isLoading ? t('common.loading') : (row?.name ?? '-')}
                    </h1>
                    {row?.bizName && (
                      <code className="s2-mono s2-domain-bizname">{row.bizName}</code>
                    )}
                    {statusBadge}
                  </div>
                  {row?.description && (
                    <p className="s2-hint s2-domain-head-desc">{row.description}</p>
                  )}
                </div>
              </div>
              <div className="s2-model-detail-head">
                {tab === 'metric' && valid && editable && (
                  <button
                    type="button"
                    className="s2-btn"
                    data-testid="model-detail-metric-create"
                    onClick={() => navigate(`/model/metric/${domainId}/${modelId}/new`)}
                  >
                    {t('model.detail.metric.create')}
                  </button>
                )}
              </div>
            </div>

            <nav className="s2-tabs s2-domain-tabs" data-testid="model-detail-tabbar">
              {DETAIL_TABS.map((key) => {
                const cnt = tabCountFor(key);
                const active = tab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`s2-tab${active ? ' s2-tab-active' : ''}`}
                    data-testid={`model-detail-tab-${key}`}
                    onClick={() => {
                      const next = new URLSearchParams(searchParams);
                      next.set('tab', key);
                      setSearchParams(next, { replace: true });
                    }}
                  >
                    <span>{t(`model.detail.tab.${key}` as 'model.detail.tab.metric')}</span>
                    {cnt != null && (
                      <span className={`s2-badge ${active ? 's2-badge-primary' : 's2-badge-muted'}`}>
                        {cnt}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </section>

          {tab === 'metric' && (
            <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
              <MetricListTab
                key={modelId}
                domainId={domainId}
                modelId={modelId}
                editable={editable}
                onTotalChange={setMetricTotal}
              />
            </Suspense>
          )}
          {tab === 'dimension' && (
            <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
              <DimensionListTab
                key={modelId}
                domainId={domainId}
                modelId={modelId}
                editable={editable}
                onTotalChange={setDimensionTotal}
              />
            </Suspense>
          )}
          {tab === 'permission' && (
            <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
              <ModelPermissionTab key={modelId} modelId={modelId} editable={editable} />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default ModelDetailPage;
