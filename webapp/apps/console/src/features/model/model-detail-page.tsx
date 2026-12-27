// 模型详情深链骨架(切片 p4b-1;/model/model/:domainId/:modelId;router children 三段深链
// 不进 route-manifest(children 前缀由 ConsoleRouteFilter 覆盖——P4a-2 同款);
// 三页签壳 metric/dimension/permission 仅占位空态:指标页签随 P4b-2(features/metric/form
// 收口),维度+权限随 P4b-3——任务包签字点;页签态走 search params(P4a-1 同款)。
import { useEffect, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNModel } from '../../shared/i18n/zh-CN-model';
import { reportAction } from '../telemetry/telemetry';
import { getModel } from './api';
import { modelStatusKey } from './model-logic';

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
          <p className="s2-empty" data-testid={`model-detail-soon-${tab}`}>
            {t(`model.detail.tab.soon.${tab}` as 'model.detail.tab.soon.metric')}
          </p>
        </>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default ModelDetailPage;
