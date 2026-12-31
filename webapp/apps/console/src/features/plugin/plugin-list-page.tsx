// 插件管理列表页(切片 p3-4,功能对照表 #3;mockup §2.6 ⓵页头+⓶表格+⓷行内编辑台,
// 旧版证据 ChatPlugin/index.tsx+DetailModal.tsx)。组件选型延续 P2/P3 决策——不引入
// 新 antd 组件(保 vendor-antd 155KB 预算),原生元素+token 样式;message 走 App.useApp()。
// 筛选修正(签字点 2):搜索词发 pattern 字段(后端 pattern 筛选自带 name OR pattern
// 双搜语义);数据集筛选发 dataSet(旧版 model 死参从未生效);无权限降级(签字点 4)。
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { PageHeader } from '../../shared/ui/page-header';
import { Segmented } from '../../shared/ui/segmented';
import { useUrlParam } from '../../shared/ui/use-url-state';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNPlugin } from '../../shared/i18n/zh-CN-plugin';
import { getCurrentUser, type User } from '../../shared/api/auth-api';
import { Modal } from '../../shared/ui/modal';
import { reportAction } from '../telemetry/telemetry';
import { createPlugin, deletePlugin, getDomainDataSetTree, getPluginList, updatePlugin } from './api';
import type { PluginRow } from './api';
import {
  PARSE_MODE_EMBEDDING,
  PARSE_MODE_FUNCTION_CALL,
  PLUGIN_TYPE_LEGACY,
  PLUGIN_TYPE_WEB_PAGE,
  PLUGIN_TYPE_WEB_SERVICE,
  dataSetListLabels,
  emptyDraft,
  flattenDataSetTree,
  parsePluginConfig,
  rowToDraft,
  serializePluginBody,
  validateDraft,
} from './plugin-logic';
import type { PluginDraft, PluginEditorMode } from './plugin-logic';
import type { PluginQueryFilter } from './api';
import { PluginEditorPanel } from './plugin-editor-panel';

// 本页文案随懒加载 chunk 懒注册,不进首屏 bundle(总账 270KB 红线)。
registerMessages(zhCNPlugin);

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 与旧版 dayjs YYYY-MM-DD HH:mm 对齐(feature 内自治不跨引,P2 同款实现)。 */
export function formatUpdatedAt(value: string | number | null | undefined): string {
  if (value === undefined || value === null || value === '') {
    return '-';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function PluginListPage() {
  const message = useMessage();
  const queryClient = useQueryClient();
  const [search, setSearch] = useUrlParam('q', '');
  const [type, setType] = useUrlParam<string>('type', '', [
    '',
    PLUGIN_TYPE_WEB_PAGE,
    PLUGIN_TYPE_WEB_SERVICE,
  ]);
  const [parseMode, setParseMode] = useUrlParam<string>('parseMode', '', [
    '',
    PARSE_MODE_FUNCTION_CALL,
    PARSE_MODE_EMBEDDING,
  ]);
  const [dataSet, setDataSet] = useState('');
  /** 默认视图保持 table，兼容既有 E2E 首屏对 plugin-row-{id} 的断言。 */
  const [view, setView] = useUrlParam<'table' | 'card'>('view', 'table', ['table', 'card']);
  /** 编辑台草稿与形态(null=未选中;切行直接丢弃未保存修改——mockup 语义,签字点 4)。 */
  const [draft, setDraft] = useState<PluginDraft | null>(null);
  const [editorMode, setEditorMode] = useState<PluginEditorMode | null>(null);
  const autoSelectedRef = useRef(false);
  /** 两步删除确认(deleteTarget→确认弹层)。 */
  const [deleteTarget, setDeleteTarget] = useState<PluginRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);

  const filter = useMemo<PluginQueryFilter>(
    () => ({
      pattern: search.trim() || undefined,
      type: type || undefined,
      parseMode: parseMode || undefined,
      dataSet: dataSet || undefined,
    }),
    [search, type, parseMode, dataSet],
  );

  const listQuery = useQuery({
    queryKey: ['plugin', 'list', filter],
    queryFn: () => getPluginList(filter),
  });
  const treeQuery = useQuery({ queryKey: ['plugin', 'dataSetTree'], queryFn: getDomainDataSetTree });
  const userQuery = useQuery({ queryKey: ['agent', 'currentUser'], queryFn: getCurrentUser });

  const canManagePlugin = (row: PluginRow | undefined, user: User | undefined): boolean => {
    if (!row || !user || !row.createdBy) {
      return true;
    }
    return Boolean(user.superAdmin || user.isAdmin === 1 || row.createdBy === user.name);
  };

  const flat = useMemo(() => flattenDataSetTree(treeQuery.data ?? []), [treeQuery.data]);
  const namesById = useMemo(
    () => new Map(flat.filter((node) => node.type === 'DATASET').map((node) => [node.id, node.name])),
    [flat],
  );
  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  /** 筛选是否生效(空结果区分「暂无插件」与「无匹配插件」)。 */
  const filterActive = Boolean(filter.pattern || filter.type || filter.parseMode || filter.dataSet);

  useEffect(() => {
    reportAction('plugin.page_view', 'success');
  }, []);

  useEffect(() => {
    if (listQuery.isError) {
      reportAction('plugin.load', 'fail');
    }
  }, [listQuery.isError]);

  // 首载自动在右侧 440px 编辑台预览首条插件（对齐 Mockup）；保存后仍回到选择提示态兼容 E2E
  useEffect(() => {
    if (autoSelectedRef.current || rows.length === 0 || draft != null) {
      return;
    }
    const first = rows[0];
    if (first) {
      autoSelectedRef.current = true;
      setDraft(rowToDraft(first));
      setEditorMode(first.type === PLUGIN_TYPE_LEGACY ? 'legacy' : 'edit');
    }
  }, [rows, draft]);

  const openRow = (row: PluginRow) => {
    setDraft(rowToDraft(row));
    setEditorMode(row.type === PLUGIN_TYPE_LEGACY ? 'legacy' : 'edit');
  };

  const onCreate = () => {
    setDraft(emptyDraft());
    setEditorMode('create');
  };

  const patchDraft = (patch: Partial<PluginDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  /** 重置:编辑态回列表现值;新建态清空(准确来源始终为列表/契约)。 */
  const onReset = () => {
    if (editorMode === 'create' || draft?.id == null) {
      setDraft(emptyDraft());
      return;
    }
    const current = rows.find((row) => row.id === draft.id);
    if (current) {
      setDraft(rowToDraft(current));
    }
  };

  const onSave = async () => {
    if (!draft || editorMode === null || editorMode === 'legacy' || saving) {
      return;
    }
    if (Object.keys(validateDraft(draft)).length > 0) {
      return; // 行内错误由编辑台展示
    }
    setSaving(true);
    try {
      const body = serializePluginBody(draft);
      if (editorMode === 'create') {
        await createPlugin(body);
        message.success(t('plugin.create.success'));
        reportAction('plugin.create', 'success');
      } else {
        await updatePlugin(body);
        message.success(t('plugin.save.success'));
        reportAction('plugin.save', 'success');
      }
      await queryClient.invalidateQueries({ queryKey: ['plugin', 'list'] });
      // 保存后回选择态:列表刷新后为准确来源,避免旧草稿与列表漂移
      setDraft(null);
      setEditorMode(null);
    } catch {
      message.error(t(editorMode === 'create' ? 'plugin.create.fail' : 'plugin.save.fail'));
      reportAction(editorMode === 'create' ? 'plugin.create' : 'plugin.save', 'fail');
    } finally {
      setSaving(false);
    }
  };

  const onDeleteConfirm = async () => {
    const target = deleteTarget;
    if (!target || target.id === undefined || deleting) {
      return;
    }
    setDeleting(true);
    try {
      await deletePlugin(target.id);
      message.success(t('plugin.delete.success', { name: target.name ?? target.id }));
      reportAction('plugin.delete', 'success');
      if (draft?.id === target.id) {
        setDraft(null);
        setEditorMode(null);
      }
      await queryClient.invalidateQueries({ queryKey: ['plugin', 'list'] });
      setDeleteTarget(null);
    } catch {
      message.error(t('plugin.delete.fail'));
      reportAction('plugin.delete', 'fail');
    } finally {
      setDeleting(false);
    }
  };

  /** 类型/解析模式显示名:契约两枚举走 t();历史类型原样透传(P3-3 未知类型同语义)。 */
  const typeLabel = (value?: string) =>
    value === PLUGIN_TYPE_WEB_PAGE || value === PLUGIN_TYPE_WEB_SERVICE
      ? t(`plugin.type.${value}`)
      : (value ?? '-');
  const parseLabel = (value?: string) =>
    value === PARSE_MODE_FUNCTION_CALL || value === PARSE_MODE_EMBEDDING
      ? t(`plugin.parse.${value}`)
      : (value ?? '-');

  return (
    <div className="s2-db-page s2-plugin-page" data-testid="plugin-page">
      <PageHeader
        title={t('plugin.title')}
        badge={
          <span className="s2-badge s2-badge-primary" data-testid="plugin-count">
            {t('plugin.count', { n: rows.length })}
          </span>
        }
        subtitle={t('plugin.hint')}
        actions={
          <div className="s2-db-filters">
            <input
              className="s2-input s2-plugin-search"
              type="search"
              placeholder={t('plugin.filter.search')}
              aria-label={t('plugin.filter.search')}
              data-testid="plugin-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <select
              className="s2-input"
              aria-label={t('plugin.filter.type')}
              value={type}
              onChange={(event) => setType(event.target.value)}
            >
              <option value="">{t('plugin.filter.typeAll')}</option>
              <option value={PLUGIN_TYPE_WEB_PAGE}>{t('plugin.type.WEB_PAGE')}</option>
              <option value={PLUGIN_TYPE_WEB_SERVICE}>{t('plugin.type.WEB_SERVICE')}</option>
            </select>
            <select
              className="s2-input"
              aria-label={t('plugin.filter.parseMode')}
              value={parseMode}
              onChange={(event) => setParseMode(event.target.value)}
            >
              <option value="">{t('plugin.filter.parseAll')}</option>
              <option value={PARSE_MODE_FUNCTION_CALL}>{t('plugin.parse.FUNCTION_CALL')}</option>
              <option value={PARSE_MODE_EMBEDDING}>{t('plugin.parse.EMBEDDING_RECALL')}</option>
            </select>
            <select
              className="s2-input"
              aria-label={t('plugin.filter.dataSet')}
              value={dataSet}
              onChange={(event) => setDataSet(event.target.value)}
            >
              <option value="">{t('plugin.filter.dataSetAll')}</option>
              <option value="-1">{t('plugin.dataset.default')}</option>
              {flat
                .filter((node) => node.type === 'DATASET')
                .map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.name}
                  </option>
                ))}
            </select>
            <Segmented
              value={view}
              onChange={setView}
              ariaLabel={t('plugin.view.label')}
              size="sm"
              options={[
                { value: 'table', label: t('plugin.view.table'), testId: 'plugin-view-table' },
                { value: 'card', label: t('plugin.view.card'), testId: 'plugin-view-card' },
              ]}
            />
            <button type="button" className="s2-btn" data-testid="plugin-new" onClick={onCreate}>
              ＋ {t('plugin.create')}
            </button>
          </div>
        }
      />

      <div className="s2-plugin-layout">
        <div className="s2-plugin-main">
          {view === 'table' ? (
            <section className="s2-card s2-plugin-table-card">
              <div className="s2-table-wrap">
                <table className="s2-table s2-plugin-table" data-testid="plugin-table">
                  <thead>
                    <tr>
                      <th className="s2-plugin-th">{t('plugin.col.name')}</th>
                      <th className="s2-plugin-th">{t('plugin.col.type')}</th>
                      <th className="s2-plugin-th">{t('plugin.col.datasets')}</th>
                      <th className="s2-plugin-th">{t('plugin.col.pattern')}</th>
                      <th className="s2-plugin-th">{t('plugin.col.updated')}</th>
                      <th className="s2-plugin-th s2-col-action">{t('plugin.col.action')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          <p className="s2-empty" data-testid="plugin-empty">
                            {listQuery.isLoading
                              ? t('common.loading')
                              : filterActive
                                ? t('plugin.filter.empty')
                                : t('plugin.empty')}
                          </p>
                        </td>
                      </tr>
                    ) : (
                      rows.map((row) => {
                        const active = draft?.id === row.id;
                        const dsLabels = dataSetLabels(row, namesById);
                        return (
                          <tr
                            key={row.id}
                            className={active ? 's2-row-clickable s2-row-active' : 's2-row-clickable'}
                            data-testid={`plugin-row-${row.id}`}
                            onClick={() => openRow(row)}
                          >
                            <td className="s2-plugin-name-cell" data-testid={`plugin-row-name-${row.id}`}>
                              <span className={active ? 's2-plugin-name s2-plugin-name-active' : 's2-plugin-name'}>
                                {row.name}
                              </span>
                            </td>
                            <td>
                              <div className="s2-plugin-cell-badges">
                                <span className="s2-badge s2-badge-primary">{typeLabel(row.type)}</span>
                                <span className="s2-badge s2-badge-muted">{parseLabel(row.parseMode)}</span>
                                {row.type === PLUGIN_TYPE_LEGACY && (
                                  <span className="s2-badge s2-badge-warning">{t('plugin.legacy.tag')}</span>
                                )}
                              </div>
                            </td>
                            <td>
                              {dsLabels.length === 0 ? (
                                <span className="s2-hint">-</span>
                              ) : (
                                <div className="s2-plugin-cell-badges">
                                  {dsLabels.map((label, idx) => (
                                    <span key={`${label}-${idx}`} className="s2-badge s2-badge-muted">
                                      {label}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="s2-col-desc" title={row.pattern || undefined}>
                              {row.pattern || '-'}
                            </td>
                            <td className="s2-plugin-updated-cell">
                              <div>{row.updatedBy || '-'}</div>
                              <div className="s2-hint s2-plugin-time">{formatUpdatedAt(row.updatedAt)}</div>
                            </td>
                            <td className="s2-col-action" onClick={(event) => event.stopPropagation()}>
                              <div className="s2-plugin-row-actions">
                                <button type="button" className="s2-link" onClick={() => openRow(row)}>
                                  {canManagePlugin(row, userQuery.data) && row.type !== PLUGIN_TYPE_LEGACY
                                    ? t('plugin.row.edit')
                                    : t('plugin.row.view')}
                                </button>
                                {canManagePlugin(row, userQuery.data) && (
                                  <button
                                    type="button"
                                    className="s2-link s2-link-danger"
                                    onClick={() => setDeleteTarget(row)}
                                  >
                                    {t('plugin.editor.delete')}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          ) : rows.length === 0 ? (
            <div className="s2-card">
              <p className="s2-empty" data-testid="plugin-empty">
                {listQuery.isLoading
                  ? t('common.loading')
                  : filterActive
                    ? t('plugin.filter.empty')
                    : t('plugin.empty')}
              </p>
            </div>
          ) : (
            <div className="s2-plugin-cards">
              {rows.map((row) => {
                const active = draft?.id === row.id;
                const manageable = canManagePlugin(row, userQuery.data);
                const dsList = dataSetLabels(row, namesById);
                // url 存于 config JSON(契约 ChatPlugin 无顶层 url 字段),容错解析取出
                const cardUrl = parsePluginConfig(row.config).url;
                return (
                  <article
                    key={row.id}
                    data-testid={`plugin-card-${row.id}`}
                    className={`s2-plugin-card${active ? ' s2-selected' : ''}`}
                    onClick={() => openRow(row)}
                  >
                    <header className="s2-plugin-card-head">
                      <div className="s2-plugin-card-id">
                        <span className="s2-plugin-name">{row.name}</span>
                        {cardUrl && <div className="s2-plugin-card-url">{cardUrl}</div>}
                      </div>
                      {manageable && row.type !== PLUGIN_TYPE_LEGACY && (
                        <button
                          type="button"
                          className="s2-plugin-card-close"
                          title={t('plugin.editor.delete')}
                          aria-label={`${t('plugin.editor.delete')} ${row.name}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            setDeleteTarget(row);
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </header>
                    <div className="s2-plugin-card-badges">
                      <span className="s2-badge s2-badge-primary">{typeLabel(row.type)}</span>
                      <span className="s2-badge s2-badge-muted">{parseLabel(row.parseMode)}</span>
                      {row.type === PLUGIN_TYPE_LEGACY && (
                        <span className="s2-badge s2-badge-warning">{t('plugin.legacy.tag')}</span>
                      )}
                    </div>
                    <p className="s2-plugin-card-desc">{row.pattern || '-'}</p>
                    <div className="s2-plugin-card-chips">
                      {dsList.length === 0 ? (
                        <span className="s2-hint">{t('plugin.card.noDatasets')}</span>
                      ) : (
                        dsList.map((label, idx) => (
                          <span key={`${label}-${idx}`} className="s2-badge s2-badge-muted">
                            {label}
                          </span>
                        ))
                      )}
                    </div>
                    <footer
                      className="s2-plugin-card-foot"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <span className="s2-hint">
                        {row.updatedBy || '-'} · {formatUpdatedAt(row.updatedAt)}
                      </span>
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
          {listQuery.isError && <p className="s2-hint">{t('plugin.load.error')}</p>}
        </div>

        <aside className="s2-plugin-aside">
          {draft && editorMode ? (
            <PluginEditorPanel
              mode={editorMode}
              editable={
                editorMode === 'create' ||
                canManagePlugin(
                  rows.find((row) => row.id === draft.id),
                  userQuery.data,
                )
              }
              saving={saving}
              draft={draft}
              dataSetNodes={treeQuery.data ?? []}
              onPatch={patchDraft}
              onSave={() => void onSave()}
              onReset={onReset}
              onDelete={() => {
                const current = rows.find((row) => row.id === draft.id);
                if (current && canManagePlugin(current, userQuery.data)) {
                  setDeleteTarget(current);
                }
              }}
            />
          ) : (
            <section className="s2-card s2-plugin-editor-card" data-testid="plugin-editor">
              <div className="s2-plugin-ed-head">
                <div className="s2-plugin-ed-head-left">
                  <span className="s2-badge s2-badge-primary">{t('plugin.editor.edit')}</span>
                  <h3 className="s2-plugin-ed-title">{t('plugin.editor.unnamed')}</h3>
                </div>
              </div>
              <div className="s2-plugin-ed-idle">
                <p className="s2-hint">{t('plugin.editor.selectHint')}</p>
              </div>
            </section>
          )}
        </aside>
      </div>

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('plugin.delete.title')}
          dialogTestId="plugin-delete-modal"
        >
          <header className="s2-sql-head">
            <h2 className="s2-sql-title">{t('plugin.delete.title')}</h2>
            <button
              type="button"
              className="s2-link"
              aria-label={t('database.action.cancel')}
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              ✕
            </button>
          </header>
          <div className="s2-modal-body">
            <p className="s2-json-hint">{t('plugin.delete.body', { name: String(deleteTarget.name ?? deleteTarget.id ?? '') })}</p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="plugin-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="plugin-delete-confirm"
                disabled={deleting}
                onClick={() => void onDeleteConfirm()}
              >
                {deleting ? t('database.action.deleting') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 行绑定标签(纯逻辑 dataSetListLabels + 本页 t() 文案)。 */
function dataSetLabels(row: PluginRow, namesById: Map<number, string>): string[] {
  return dataSetListLabels(row.dataSetList ?? [], namesById, t('plugin.dataset.default'));
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default PluginListPage;
