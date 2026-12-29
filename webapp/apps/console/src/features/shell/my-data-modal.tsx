// 我的数据模态(切片 p5-2;legacy MyDataModal.tsx 231 行等价:搜索+授权态/身份双筛选+
// 主题域分组+授权计数;编辑=adminPermission 门控跳数据集编辑台深链)。只读+跳转,无提交态。
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { reportAction } from '../telemetry/telemetry';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { getMyDataList } from './api';
import { filterMyData, groupMyData, type MyDataAdminFilter, type MyDataAuthFilter } from './shell-logic';

type Props = { onClose: () => void };

export function MyDataModal({ onClose }: Props) {
  const navigate = useNavigate();
  const listQuery = useQuery({ queryKey: ['shell', 'myData'], queryFn: getMyDataList });
  const [keyword, setKeyword] = useState('');
  const [authFilter, setAuthFilter] = useState<MyDataAuthFilter>('all');
  const [adminFilter, setAdminFilter] = useState<MyDataAdminFilter>('all');

  const filtered = useMemo(
    () => filterMyData(listQuery.data ?? [], keyword, authFilter, adminFilter),
    [listQuery.data, keyword, authFilter, adminFilter],
  );
  const grouped = useMemo(() => groupMyData(filtered), [filtered]);
  // 汇总口径=当前筛选集(共 X 个,其中已授权 Y 个),与 legacy filteredList 计数语义一致
  const authorizedCount = useMemo(() => filtered.filter((item) => item.authorized).length, [filtered]);

  const gotoDataset = (domainId: number, datasetId: number) => {
    reportAction('shell.myData.goto', 'success');
    onClose();
    navigate(`/model/dataset/${domainId}/${datasetId}`);
  };

  return (
    <Modal
      open
      onClose={onClose}
      ariaLabel={t('myData.title')}
      testId="shell-mydata-modal"
      dialogClassName="s2-modal s2-acct-modal s2-acct-modal-mydata"
    >
      <div className="s2-acct-head">
        <div className="s2-acct-head-title">
          <h2 className="s2-acct-title">{t('myData.title')}</h2>
          <span className="s2-badge-primary" data-testid="shell-mydata-summary">
            {t('myData.summary')
              .replace('{total}', String(filtered.length))
              .replace('{authorized}', String(authorizedCount))}
          </span>
        </div>
        <button type="button" className="s2-acct-close" aria-label={t('shell.modal.close')} onClick={onClose}>
          ×
        </button>
      </div>
      <div className="s2-modal-body">
        <div className="s2-filter-row">
          <input
            className="s2-input s2-search-narrow"
            data-testid="shell-mydata-search"
            placeholder={t('myData.search')}
            aria-label={t('myData.search')}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
          <select
            className="s2-input s2-qa-select"
            data-testid="shell-mydata-auth-filter"
            aria-label={t('myData.col.authorized')}
            value={authFilter}
            onChange={(event) => setAuthFilter(event.target.value as MyDataAuthFilter)}
          >
            <option value="all">{t('myData.auth.all')}</option>
            <option value="authorized">{t('myData.auth.authorized')}</option>
            <option value="unauthorized">{t('myData.auth.unauthorized')}</option>
          </select>
          <select
            className="s2-input s2-qa-select"
            data-testid="shell-mydata-admin-filter"
            aria-label={t('myData.col.admin')}
            value={adminFilter}
            onChange={(event) => setAdminFilter(event.target.value as MyDataAdminFilter)}
          >
            <option value="all">{t('myData.admin.all')}</option>
            <option value="admin">{t('myData.admin.admin')}</option>
            <option value="viewer">{t('myData.admin.viewer')}</option>
          </select>
        </div>
        {grouped.length === 0 ? (
          <p className="s2-empty" data-testid="shell-mydata-empty">
            {t('myData.empty')}
          </p>
        ) : (
          grouped.map(([domainName, items]) => (
            <section key={domainName} className="s2-group-block" data-testid={`shell-mydata-group-${domainName}`}>
              <div className="s2-group-head">
                <span>{domainName}</span>
                <span className="s2-badge-muted">
                  {t('myData.group.count').replace('{count}', String(items.length))}
                </span>
              </div>
              <div className="s2-table-scroll">
                <table className="s2-table">
                  <thead>
                    <tr>
                      <th>{t('myData.col.name')}</th>
                      <th>{t('myData.col.bizName')}</th>
                      <th>{t('myData.col.authorized')}</th>
                      <th>{t('myData.col.admin')}</th>
                      <th>{t('myData.col.action')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id} title={item.description ?? undefined}>
                        <td>{item.name}</td>
                        <td className="s2-mono">{item.bizName}</td>
                        <td>
                          <span className={item.authorized ? 's2-badge-success' : 's2-badge-muted'}>
                            {item.authorized ? t('myData.authTag.yes') : t('myData.authTag.no')}
                          </span>
                        </td>
                        <td>
                          <span className={item.adminPermission ? 's2-badge-primary' : 's2-badge-muted'}>
                            {item.adminPermission ? t('myData.adminTag.admin') : t('myData.adminTag.viewer')}
                          </span>
                        </td>
                        <td>
                          {item.adminPermission ? (
                            <button
                              type="button"
                              className="s2-link"
                              data-testid={`shell-mydata-edit-${item.id}`}
                              onClick={() => gotoDataset(item.domainId, item.id)}
                            >
                              {t('myData.action.edit')}
                            </button>
                          ) : (
                            <span className="s2-hint">{t('myData.action.none')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))
        )}
      </div>
    </Modal>
  );
}
