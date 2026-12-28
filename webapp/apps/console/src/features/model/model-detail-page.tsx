// 模型详情深链(切片 p4b-1 壳+p4b-2 指标页签转正+p4b-3 维度/权限页签转正;/model/model/:domainId/:modelId;
// router children 三段深链不进 route-manifest(P7 起 Spring 单入口 forward 覆盖全部 /webapp 导航——P4a-2 同款);
// metric 页签=features/metric MetricListTab(服务端分页+批量组)+头部创建主按钮(mockup smModelDetail
// 锚点);dimension 页签=features/dimension DimensionListTab(服务端分页+批量组+维度值设置);
// permission 页签=features/model ModelPermissionTab(邀请成员+资源授权);页签态走 search params(P4a-1 同款)。
import { Suspense, lazy, useEffect, useMemo } from 'react';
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

  const row = detailQuery.data;
  const statusBadge = useMemo(() => {
    const key = modelStatusKey(row?.status);
    if (!key) {
      return <span className="s2-badge">{String(row?.status ?? '-')}</span>;
    }
    return (
      <span className={`s2-badge${key === 'online' ? '' : ' s2-badge-warn'}`}>
        {t(`model.status.${key}` as 'model.status.online')}
      </span>
    );
  }, [row?.status]);

  const back = () => navigate(`/model?domainId=${domainId}&tab=modelManage`);

  return (
    <div className="s2-db-page" data-testid="model-detail-page">
      <header className="s2-db-toolbar">
        <div>
          <h1 className="s2-db-title">
            {detailQuery.isLoading ? t('common.loading') : (row?.name ?? '-')}
          </h1>
          <p className="s2-hint">
            {row?.bizName || '-'}
            {row?.description ? ` · ${row.description}` : ''}
          </p>
        </div>
        <div className="s2-model-detail-head">
          {statusBadge}
          {tab === 'metric' && valid && editable && (
            <button
              type="button"
              className="s2-btn"
              data-testid="model-detail-metric-create"
              onClick={() => navigate(`/model/metric/${domainId}/${modelId}/new`)}
            >
              {t('metric.action.create')}
            </button>
          )}
          <button type="button" className="s2-btn s2-btn-secondary" data-testid="model-detail-back" onClick={back}>
            {t('model.detail.back')}
          </button>
        </div>
      </header>

      {detailQuery.isError ? (
        <p className="s2-empty">{t('model.detail.load.error')}</p>
      ) : detailQuery.isSuccess && !row?.id ? (
        <p className="s2-empty" data-testid="model-detail-notfound">{t('model.detail.notFound')}</p>
      ) : (
        <>
          <div className="s2-tabs" data-testid="model-detail-tabbar">
            {DETAIL_TABS.map((key) => (
              <button
                key={key}
                type="button"
                className={`s2-tab${tab === key ? ' s2-tab-active' : ''}`}
                data-testid={`model-detail-tab-${key}`}
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.set('tab', key);
                  setSearchParams(next, { replace: true });
                }}
              >
                {t(`model.detail.tab.${key}` as 'model.detail.tab.metric')}
              </button>
            ))}
          </div>
          {tab === 'metric' && (
            <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
              <MetricListTab
                domainId={domainId}
                modelId={modelId}
                editable={editable}
              />
            </Suspense>
          )}
          {tab === 'dimension' && (
            <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
              <DimensionListTab
                domainId={domainId}
                modelId={modelId}
                editable={editable}
              />
            </Suspense>
          )}
          {tab === 'permission' && (
            <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
              <ModelPermissionTab modelId={modelId} editable={editable} />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default ModelDetailPage;
