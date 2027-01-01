// 数源连接列表页(切片 p2-1;Mockup §2.8 ⓻⓼,旧版证据 DatabaseTable.tsx)。
// 组件选型注记:刻意不引入 antd Table/Input/Select——manualChunks 把 antd 全量归入
// vendor-antd(首屏),懒加载页新增组件会顶爆已签字的 155KB 预算(size 门禁实测拦截过)。
// 表格/过滤控件按 Mockup 的原生元素 + token 样式实现;message 走已入包的 App.useApp。
// p2-2:行点击 → 编辑台联动(懒加载独立 chunk);无编辑权限行不进编辑台(§5 口径)。
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { PageHeader } from '../../shared/ui/page-header';
import { MoreMenu } from '../../shared/ui/more-menu';
import { useUrlParam } from '../../shared/ui/use-url-state';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../shared/i18n';
import { reportAction } from '../telemetry/telemetry';
import { deleteDatabase, getDatabaseList } from './api';
import type { DatabaseResp } from './api';
import type { EditorTarget } from './database-editor-panel';

const DatabaseEditorPanel = lazy(() => import('./database-editor-panel'));
const DatabaseSqlDrawer = lazy(() => import('./database-sql-drawer'));

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 与旧版 dayjs(value).format('YYYY-MM-DD HH:mm:ss') 对齐（DatabaseTable.tsx:74）。 */
export function formatUpdatedAt(value: string | number | null | undefined): string {
  if (value === undefined || value === null || value === '') {
    return '-';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

export function DatabaseListPage() {
  const message = useMessage();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useUrlParam('q', '');
  const [typeFilter, setTypeFilter] = useUrlParam('type', '');
  /** 两步删除确认（P2-1 以行内确认替代旧版 Popconfirm，语义同 GWT 用例 4）。 */
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  /** p2-2 编辑台目标:null=空闲;create=新建;edit=行点击进编辑。 */
  const [editorTarget, setEditorTarget] = useState<EditorTarget | null>(null);
  const [sqlDrawerId, setSqlDrawerId] = useState<number | null>(null);

  const listQuery = useQuery({ queryKey: ['database', 'list'], queryFn: getDatabaseList });
  // useMemo 稳定引用:避免下方两个 useMemo 因每次渲染新数组而失效(exhaustive-deps)
  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const editableRows = useMemo(
    () => rows.filter((row): row is DatabaseResp & { id: number } => Boolean(row.hasEditPermission && row.id !== undefined)),
    [rows],
  );

  useEffect(() => {
    // 加载失败埋点（telemetry-plan §2 action；DoD「错误上报检查」）
    if (listQuery.isError) {
      reportAction('database.load', 'fail');
    }
  }, [listQuery.isError]);

  const autoSelectedRef = useRef(false);
  useEffect(() => {
    if (!autoSelectedRef.current && window.innerWidth > 1024 && !editorTarget && editableRows[0]?.id !== undefined) {
      autoSelectedRef.current = true;
      setEditorTarget({ mode: 'edit', id: editableRows[0].id });
    }
  }, [editorTarget, editableRows]);

  const types = useMemo(
    () => [...new Set(rows.map((row) => row.type).filter((x): x is string => Boolean(x)))],
    [rows],
  );
  const visibleRows = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return rows.filter((row) => {
      const matchKeyword =
        !kw ||
        row.name?.toLowerCase().includes(kw) ||
        row.description?.toLowerCase().includes(kw);
      const matchType = !typeFilter || row.type === typeFilter;
      return Boolean(matchKeyword) && matchType;
    });
  }, [rows, keyword, typeFilter]);

  const onDelete = async (row: DatabaseResp) => {
    if (row.id === undefined || deletingId !== null) {
      return;
    }
    setDeletingId(row.id);
    const start = Date.now();
    try {
      const ok = await deleteDatabase(row.id);
      if (!ok) {
        throw new Error(t('database.delete.fail'));
      }
      reportAction('database.delete', 'success', Date.now() - start);
      void message.success(t('database.delete.success'));
      setConfirmId(null);
      if (editorTarget?.mode === 'edit' && editorTarget.id === row.id) {
        setEditorTarget(null);
      }
      if (sqlDrawerId === row.id) {
        setSqlDrawerId(null);
      }
      await queryClient.refetchQueries({ queryKey: ['database', 'list'] });
    } catch (error) {
      reportAction('database.delete', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('database.delete.fail'));
    } finally {
      setDeletingId(null);
    }
  };

  const openTopSqlDrawer = () => {
    if (editorTarget?.mode === 'edit') {
      setSqlDrawerId(editorTarget.id);
      return;
    }
    if (editableRows[0]?.id !== undefined) {
      setSqlDrawerId(editableRows[0].id);
    }
  };

  return (
    <div className="s2-db-page">
      <PageHeader
        title={t('database.title')}
        badge={
          listQuery.isSuccess ? (
            <span className="s2-badge s2-badge-primary">{t('database.count', { n: rows.length })}</span>
          ) : undefined
        }
        subtitle={t('database.subtitle')}
        actions={
          <div className="s2-db-filters">
            <input
              className="s2-input"
              placeholder={t('database.search.placeholder')}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              aria-label={t('database.search.placeholder')}
            />
            <select
              className="s2-input"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
              aria-label={t('database.col.type')}
            >
              <option value="">{t('database.filter.all')}</option>
              {types.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              disabled={editableRows.length === 0}
              onClick={openTopSqlDrawer}
            >
              {t('database.sql.open')}
            </button>
            <button
              type="button"
              className="s2-btn"
              onClick={() => setEditorTarget({ mode: 'create' })}
            >
              {t('database.action.create')}
            </button>
          </div>
        }
      />

      {listQuery.isPending && (
        <div className="s2-card s2-skeleton" role="status" aria-label={t('common.loading')}>
          {[1, 2, 3].map((n) => (
            <div key={n} className="s2-skeleton-row" />
          ))}
        </div>
      )}

      {listQuery.isError && (
        <div className="s2-card s2-error-state" role="alert">
          <p>{t('database.load.error')}</p>
          <button type="button" className="s2-btn" onClick={() => void listQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {listQuery.isSuccess && (
        <div className="s2-db-body">
          <div className="s2-card s2-table-wrap s2-db-main">
            {visibleRows.length === 0 ? (
              <div className="s2-empty">{t('database.empty')}</div>
            ) : (
              <table className="s2-table">
                <thead>
                  <tr>
                    <th className="s2-col-id">{t('database.col.id')}</th>
                    <th>{t('database.col.name')}</th>
                    <th>{t('database.col.type')}</th>
                    <th>{t('database.col.description')}</th>
                    <th>{t('database.col.createdBy')}</th>
                    <th>{t('database.col.updatedAt')}</th>
                    <th className="s2-col-action">{t('database.col.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const active = editorTarget?.mode === 'edit' && editorTarget.id === row.id;
                    const rowClass = [
                      row.hasEditPermission ? 's2-row-clickable' : '',
                      active ? 's2-row-active' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                    <tr
                      key={row.id}
                      className={rowClass || undefined}
                      onClick={() => {
                        // p2-2:行点击进编辑台;无编辑权限行不响应(§5 口径)
                        if (row.hasEditPermission && row.id !== undefined) {
                          setEditorTarget({ mode: 'edit', id: row.id });
                        }
                      }}
                    >
                      <td className="s2-col-id">{row.id}</td>
                      <td>{row.name}</td>
                      <td>
                        <span className="s2-badge s2-badge-neutral">{row.type?.toUpperCase()}</span>
                      </td>
                      <td className="s2-col-desc">{row.description}</td>
                      <td>{row.createdBy}</td>
                      <td>{formatUpdatedAt(row.updatedAt).slice(0, 16)}</td>
                      <td className="s2-col-action">
                        {row.hasEditPermission ? (
                          confirmId === row.id ? (
                            <>
                              <button
                                type="button"
                                className="s2-btn"
                                disabled={deletingId === row.id}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void onDelete(row);
                                }}
                              >
                                {deletingId === row.id ? t('database.action.deleting') : t('database.action.confirm')}
                              </button>
                              <button
                                type="button"
                                className="s2-link"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setConfirmId(null);
                                }}
                              >
                                {t('database.action.cancel')}
                              </button>
                            </>
                          ) : (
                            <MoreMenu
                              label={t('common.more')}
                              testId={`database-more-${row.id}`}
                              items={[
                                {
                                  label: t('database.action.delete'),
                                  danger: true,
                                  testId: `database-delete-${row.id}`,
                                  onClick: () => setConfirmId(row.id ?? null),
                                },
                              ]}
                            />
                          )
                        ) : null}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {editorTarget && (
            <Suspense
              fallback={
                <div className="s2-editor" aria-label={t('common.loading')}>
                  <div className="s2-skeleton">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="s2-skeleton-row" />
                    ))}
                  </div>
                </div>
              }
            >
              <DatabaseEditorPanel
                target={editorTarget}
                connections={editableRows}
                onSaved={() => setEditorTarget(null)}
                onClose={() => setEditorTarget(null)}
              />
            </Suspense>
          )}
        </div>
      )}

      {sqlDrawerId !== null && (
        <Suspense fallback={null}>
          <DatabaseSqlDrawer
            id={sqlDrawerId}
            connections={editableRows}
            onClose={() => setSqlDrawerId(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出（router.tsx）；测试用具名导出。
export default DatabaseListPage;
