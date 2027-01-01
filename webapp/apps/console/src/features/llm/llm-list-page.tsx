// 大模型连接列表页(切片 p2-3;Mockup §2.9 ⓺⓵⓺⓶,旧版证据 LlmTable.tsx)。
// 组件选型:延续 P2-1/P2-2 决策——不引入新 antd 组件(保 vendor-antd 155KB 预算),
// 表格/过滤为原生元素 + token 样式;message 走 App.useApp()。
// p2-3:行点击 → 编辑台;删除走 usages 预检(有引用禁删并列 agents);调试/批量编辑入口。
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { PageHeader } from '../../shared/ui/page-header';
import { MoreMenu } from '../../shared/ui/more-menu';
import { useUrlParam } from '../../shared/ui/use-url-state';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../shared/i18n';
import { reportAction } from '../telemetry/telemetry';
import { deleteChatModel, getModelUsages, getChatModelJsonConfig, llmProviderLabel, testConnection } from './api';
import type { ChatModel } from './api';
import type { EditorTarget } from './llm-editor-panel';

const LlmEditorPanel = lazy(() => import('./llm-editor-panel'));
const LlmDebugDrawer = lazy(() => import('./llm-debug-drawer'));
const LlmJsonModal = lazy(() => import('./llm-json-modal'));

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 与旧版 dayjs 格式对齐(database-list-page.formatUpdatedAt 同实现,feature 内自治不跨引)。 */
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

export function LlmListPage() {
  const message = useMessage();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useUrlParam('q', '');
  /** 两步删除确认(P2-1 行内确认模式);预检结果阻断时置 blockedReason。 */
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [editorTarget, setEditorTarget] = useState<EditorTarget | null>(null);
  /** 调试目标:null 关闭;{modelId} 走后端已存配置。 */
  const [debugId, setDebugId] = useState<number | null>(null);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);

  const listQuery = useQuery({ queryKey: ['llm', 'list'], queryFn: getChatModelJsonConfig });
  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data]);


  useEffect(() => {
    if (listQuery.isError) {
      reportAction('llm.load', 'fail');
    }
  }, [listQuery.isError]);

  const visibleRows = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return rows.filter(
      (row) =>
        !kw ||
        row.name?.toLowerCase().includes(kw) ||
        row.description?.toLowerCase().includes(kw) ||
        row.config?.modelName?.toLowerCase().includes(kw) ||
        row.config?.provider?.toLowerCase().includes(kw) ||
        // 徽标展示的是协议友好名(OpenAI/通义千问…),按可见文本搜才搜得到
        llmProviderLabel(row.config?.provider).toLowerCase().includes(kw),
    );
  }, [rows, keyword]);

  /** 删除预检:有 agent 引用 → 禁删并列引用(任务包 §0.b-7/用例 6);返回 null=允许。 */
  const precheckDelete = async (row: ChatModel): Promise<string | null> => {
    if (row.id === undefined) {
      return null;
    }
    try {
      const usages = await queryClient.fetchQuery({
        queryKey: ['llm', 'usages'],
        queryFn: getModelUsages,
      });
      const usage = usages[String(row.id)];
      if (usage && (usage.agentCount ?? 0) > 0) {
        const names = (usage.agents ?? [])
          .map((agent) => agent.agentName ?? String(agent.agentId ?? ''))
          .filter(Boolean)
          .join('、');
        return t('llm.delete.blocked', { count: usage.agentCount ?? 0, names });
      }
    } catch {
      // 预检失败不阻断删除,仅埋点(删除本身有后端校验兜底)
      reportAction('llm.usages.load', 'fail');
    }
    return null;
  };

  /** 列表行测试连接:用已存配置(modelId 沿用后端 Key),结果 toast。 */
  const onTestRow = async (row: ChatModel) => {
    if (testingId !== null) {
      return;
    }
    setTestingId(row.id ?? null);
    const start = Date.now();
    try {
      const ok = await testConnection(row.config ?? {}, row.id);
      if (!ok) {
        throw new Error(t('llm.editor.test.fail'));
      }
      reportAction('llm.test', 'success', Date.now() - start);
      void message.success(t('llm.editor.test.success'));
    } catch (error) {
      reportAction('llm.test', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('llm.editor.test.fail'));
    } finally {
      setTestingId(null);
    }
  };

  const onDeleteClick = async (row: ChatModel) => {
    const blocked = await precheckDelete(row);
    if (blocked) {
      void message.warning(blocked);
      return;
    }
    setConfirmId(row.id ?? null);
  };

  const onDelete = async (row: ChatModel) => {
    if (row.id === undefined || deletingId !== null) {
      return;
    }
    setDeletingId(row.id);
    const start = Date.now();
    try {
      const ok = await deleteChatModel(row.id);
      if (!ok) {
        throw new Error(t('llm.delete.fail'));
      }
      reportAction('llm.delete', 'success', Date.now() - start);
      void message.success(t('llm.delete.success'));
      setConfirmId(null);
      if (editorTarget?.mode === 'edit' && editorTarget.model.id === row.id) {
        setEditorTarget(null);
      }
      if (debugId === row.id) {
        setDebugId(null);
      }
      await queryClient.refetchQueries({ queryKey: ['llm', 'list'] });
    } catch (error) {
      reportAction('llm.delete', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('llm.delete.fail'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="s2-db-page">
      <PageHeader
        title={t('llm.title')}
        badge={
          listQuery.isSuccess ? (
            <span className="s2-badge s2-badge-primary">{t('llm.count', { n: rows.length })}</span>
          ) : undefined
        }
        subtitle={t('llm.subtitle')}
        actions={
          <div className="s2-db-filters">
            <input
              className="s2-input"
              placeholder={t('llm.search.placeholder')}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              aria-label={t('llm.search.placeholder')}
            />
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              disabled={rows.length === 0}
              onClick={() => setJsonOpen(true)}
            >
              {t('llm.action.json')}
            </button>
            <button
              type="button"
              className="s2-btn"
              onClick={() => { setDebugId(null); setEditorTarget({ mode: 'create' }); }}
            >
              {t('llm.action.create')}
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
          <p>{t('llm.load.error')}</p>
          <button type="button" className="s2-btn" onClick={() => void listQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {listQuery.isSuccess && (
        <div className="s2-db-body">
          <div className="s2-card s2-table-wrap s2-db-main">
            {visibleRows.length === 0 ? (
              <div className="s2-empty">{t('llm.empty')}</div>
            ) : (
              <table className="s2-table">
                <thead>
                  <tr>
                    <th className="s2-col-id">ID</th>
                    <th>{t('llm.col.name')}</th>
                    <th>{t('llm.col.modelName')}</th>
                    <th>{t('llm.col.provider')}</th>
                    <th>{t('llm.col.description')}</th>
                    <th>{t('llm.col.createdBy')}</th>
                    <th>{t('llm.col.updatedAt')}</th>
                    <th className="s2-col-action">{t('llm.col.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const active = editorTarget?.mode === 'edit' && editorTarget.model.id === row.id;
                    return (
                    <tr
                      key={row.id}
                      className={active ? 's2-row-clickable s2-row-active' : 's2-row-clickable'}
                      onClick={() => {
                        if (row.id !== undefined) {
                          setDebugId(null); setEditorTarget({ mode: 'edit', model: row });
                        }
                      }}
                    >
                      <td className="s2-col-id">{row.id}</td>
                      <td className="s2-llm-name">{row.name}</td>
                      <td className="s2-mono">{row.config?.modelName || '—'}</td>
                      <td>
                        <span className="s2-badge s2-badge-muted">{llmProviderLabel(row.config?.provider) || '—'}</span>
                      </td>
                      <td className="s2-col-desc">{row.description}</td>
                      <td>{row.createdBy}</td>
                      <td>{formatUpdatedAt(row.updatedAt).slice(0, 16)}</td>
                      <td className="s2-col-action">
                        <button
                          type="button"
                          className="s2-link"
                          disabled={testingId === row.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            void onTestRow(row);
                          }}
                        >
                          {testingId === row.id ? t('llm.editor.testing') : t('llm.editor.test')}
                        </button>
                        {confirmId === row.id ? (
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
                              {deletingId === row.id ? t('llm.action.deleting') : t('database.action.confirm')}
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
                            testId={`llm-more-${row.id}`}
                            items={[
                              {
                                label: t('llm.debug.open'),
                                testId: `llm-debug-${row.id}`,
                                onClick: () => {
                                  setEditorTarget(null);
                                  setDebugId(row.id ?? null);
                                },
                              },
                              {
                                label: t('database.action.delete'),
                                danger: true,
                                testId: `llm-delete-${row.id}`,
                                onClick: () => void onDeleteClick(row),
                              },
                            ]}
                          />
                        )}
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
              <LlmEditorPanel
                target={editorTarget}
                onSaved={() => setEditorTarget(null)}
                onClose={() => setEditorTarget(null)}
              />
            </Suspense>
          )}
          {debugId !== null && (
            <Suspense fallback={null}>
              <LlmDebugDrawer request={{ modelId: debugId }} onClose={() => setDebugId(null)} />
            </Suspense>
          )}
        </div>
      )}

      {jsonOpen && (
        <Suspense fallback={null}>
          <LlmJsonModal models={rows} onSaved={() => setJsonOpen(false)} onClose={() => setJsonOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出(router.tsx);测试用具名导出。
export default LlmListPage;
