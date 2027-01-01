// 语义建模·主题域目录工作台(切片 p4a-1;mockup §3.2:/model 单路由,左侧目录树+右侧
// 三页签工作台;路由态走 search params(domainId/tab)——签字点 2;子域工作台为空态说明
// (模型管理页签随 P4b),数据集新建/编辑入口随 P4a-2——签字点 1/3;
// 权限页签显式保存+dirty 离开守卫——签字点 4,守卫为页内拦截,P3-3 agent 同款无 router blocker)。
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNDomain } from '../../shared/i18n/zh-CN-domain';
import { Modal } from '../../shared/ui/modal';
import { useUnsavedGuard } from '../../shared/ui/use-unsaved-guard';
import { reportAction } from '../telemetry/telemetry';
import {
  createDomain,
  deleteDomain,
  getDataSetList,
  getDomainList,
  getOrganizationTree,
  getUserList,
  updateDomain,
} from './api';
import type { DomainRow } from './api';
import { DataSetTab } from './dataset-tab';
import { TermTab } from './term-tab';
import { DomainPermissionTab } from './permission-tab';
import { DomainTree } from './domain-tree';
// p4b-1 模型管理页签:独立懒 chunk(列表+只读画布+关系抽屉,size-limit model-manage-tab 条目);
// 文案 zh-CN-model 随该模块加载时懒注册。
const ModelManageTab = lazy(() => import('../model/model-manage-tab'));
import {
  buildDomainTree,
  domainSaveBody,
  permissionBody,
  permDraftFromRow,
  permissionDiffers,
  validateDomainDraft,
} from './domain-logic';
import type { DomainPermDraft } from './domain-logic';

// p4a-1:本页文案随懒加载 chunk 懒注册,不进首屏 bundle(总账 270KB 红线)。
registerMessages(zhCNDomain);

type TabKey = 'overview' | 'modelManage' | 'termManage' | 'permissonSetting';
// p4b-1:增 modelManage 页签(legacy DomainManagerTab.tsx:47 同序)。
const TAB_KEYS: TabKey[] = ['overview', 'modelManage', 'termManage', 'permissonSetting'];

type DomainModalState =
  | { mode: 'create' }
  | { mode: 'edit'; row: DomainRow };

type DomainDraft = { name: string; bizName: string; description: string; icon: string };

const emptyDraft: DomainDraft = { name: '', bizName: '', description: '', icon: '' };

const DOMAIN_ICONS = ['📊', '📈', '💰', '🛒', '👥', '🏭', '🌐', '🧩', '📦', '🏦', '🛡️', '⚡'] as const;

/** 构建当前域祖先链（从顶层到当前域，防环路最多 8 层）。 */
function buildDomainPath(rows: DomainRow[], current: DomainRow | undefined): DomainRow[] {
  if (!current) {
    return [];
  }
  const byId = new Map<number, DomainRow>();
  for (const row of rows) {
    if (row.id != null) {
      byId.set(row.id, row);
    }
  }
  const chain: DomainRow[] = [];
  const seen = new Set<number>();
  let cursor: DomainRow | undefined = current;
  while (cursor && chain.length < 8) {
    chain.unshift(cursor);
    if (cursor.id != null) {
      seen.add(cursor.id);
    }
    const parentId = cursor.parentId;
    if (parentId == null || parentId === 0 || seen.has(parentId)) {
      break;
    }
    cursor = byId.get(parentId);
  }
  return chain;
}

export function DomainListPage() {
  const navigate = useNavigate();
  const message = useMessage();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // ---- 路由态(domainId/tab;签字点 2:单路由+search params)----
  const rawDomainId = searchParams.get('domainId');
  const selectedId =
    rawDomainId && Number.isInteger(Number(rawDomainId)) && Number(rawDomainId) > 0
      ? Number(rawDomainId)
      : undefined;
  const tabParam = searchParams.get('tab');
  const tab: TabKey = TAB_KEYS.includes(tabParam as TabKey) ? (tabParam as TabKey) : 'overview';

  const updateParams = (next: { domainId?: number; tab?: TabKey }) => {
    const params = new URLSearchParams(searchParams);
    if (next.domainId !== undefined) {
      params.set('domainId', String(next.domainId));
    }
    if (next.tab) {
      params.set('tab', next.tab);
    }
    setSearchParams(params, { replace: true });
  };

  const clearParams = () => setSearchParams(new URLSearchParams(), { replace: true });

  // ---- 数据(域列表/数据集计数/权限选择器数据源——users/orgTree 复用 agent 缓存键)----
  const listQuery = useQuery({ queryKey: ['domain', 'list'], queryFn: getDomainList });
  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const tree = useMemo(() => buildDomainTree(rows), [rows]);
  const selected = useMemo(
    () => rows.find((row) => row.id === selectedId),
    [rows, selectedId],
  );
  const isChild = selected != null && selected.parentId != null && selected.parentId !== 0;
  const editable = selected?.hasEditPermission === true;

  const datasetsQuery = useQuery({
    queryKey: ['domain', 'datasets', selectedId],
    queryFn: () => getDataSetList(selectedId as number),
    enabled: selectedId != null,
  });

  const usersQuery = useQuery({ queryKey: ['agent', 'users'], queryFn: getUserList });
  const orgTreeQuery = useQuery({ queryKey: ['agent', 'orgTree'], queryFn: getOrganizationTree });

  useEffect(() => {
    reportAction('domain.page_view', 'success');
  }, []);
  useEffect(() => {
    if (listQuery.isError) {
      reportAction('domain.load', 'fail');
    }
  }, [listQuery.isError]);

  // 默认选中:无有效 domainId 时选第一棵顶层树节点;失效 id(已删)同样回退。
  useEffect(() => {
    if (!listQuery.isSuccess) {
      return;
    }
    if (rows.length === 0 || rows.some((row) => row.id === selectedId)) {
      return;
    }
    const firstTop = tree[0]?.row;
    if (firstTop?.id != null) {
      updateParams({ domainId: firstTop.id, tab: 'overview' });
    } else if (selectedId != null) {
      clearParams();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 路由态回填只在列表/选中态变化时执行
  }, [listQuery.isSuccess, rows, tree, selectedId]);

  // ---- 权限页签草稿(页面持有;选中行变化时以行基线重置——
  // TanStack structural sharing 保证未变更列表引用稳定,不打断未保存草稿)----
  const [permDraft, setPermDraft] = useState<DomainPermDraft | null>(null);
  const [permSaving, setPermSaving] = useState(false);
  useEffect(() => {
    setPermDraft(selected ? permDraftFromRow(selected) : null);
  }, [selected]);
  const permDirty = Boolean(selected && permDraft && permissionDiffers(selected, permDraft));
  const unsaved = useUnsavedGuard(permDirty);

  // ---- 域新建/编辑模态与删除两步 ----
  const [modal, setModal] = useState<DomainModalState | null>(null);
  const [draft, setDraft] = useState<DomainDraft>(emptyDraft);
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [modalSaving, setModalSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DomainRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [treeDrawerOpen, setTreeDrawerOpen] = useState(false);
  /** dirty 离开守卫的挂起动作(切域/切页签)。 */
  const [pendingNav, setPendingNav] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!treeDrawerOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTreeDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [treeDrawerOpen]);

  const guarded = (next: () => void) => {
    if (permDirty) {
      setPendingNav(() => next);
      return;
    }
    next();
  };

  useEffect(() => {
    if (!modal && !deleteTarget) {
      setDeleting(false);
      setModalSaving(false);
    }
  }, [modal, deleteTarget]);

  const submitDomainModal = async () => {
    if (!modal || modalSaving) {
      return;
    }
    const errors = validateDomainDraft(draft);
    setDraftErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    setModalSaving(true);
    try {
      if (modal.mode === 'create') {
        const base = domainSaveBody({ ...draft, parentId: 0 });
        const created = await createDomain(draft.icon ? { ...base, icon: draft.icon } : base);
        reportAction('domain.create', 'success');
        message.success(t('domain.create.success'));
        setModal(null);
        await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
        if (created.id != null) {
          updateParams({ domainId: created.id, tab: 'overview' });
        }
      } else {
        const row = modal.row;
        // 编辑保存体=权限十键基线+基础三键:防 updateDomain 整对象覆盖把权限字段清空
        // (契约 DomainUpdateReq=DomainReq+id;权限草稿不在编辑模态里动)。
        const body = {
          ...permissionBody(row, permDraftFromRow(row)),
          name: draft.name.trim(),
          bizName: draft.bizName.trim(),
          description: draft.description.trim(),
          ...(draft.icon || row.icon ? { icon: draft.icon } : {}),
        };
        await updateDomain(body);
        reportAction('domain.update', 'success');
        message.success(t('domain.update.success'));
        setModal(null);
        await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
      }
    } catch (error) {
      reportAction(modal.mode === 'create' ? 'domain.create' : 'domain.update', 'fail');
      message.error(error instanceof Error ? error.message : t('domain.update.fail'));
    } finally {
      setModalSaving(false);
    }
  };

  const onDeleteDomainConfirm = async () => {
    if (!deleteTarget?.id || deleting) {
      return;
    }
    setDeleting(true);
    try {
      await deleteDomain(deleteTarget.id);
      reportAction('domain.delete', 'success');
      message.success(t('domain.delete.success'));
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
      if (deleteTarget.id === selectedId) {
        clearParams();
      }
    } catch (error) {
      reportAction('domain.delete', 'fail');
      message.error(error instanceof Error ? error.message : t('domain.delete.fail'));
    } finally {
      setDeleting(false);
    }
  };

  const onPermSave = async () => {
    if (!selected || !permDraft || permSaving) {
      return;
    }
    setPermSaving(true);
    try {
      const base = permissionBody(selected, permDraft);
      await updateDomain(selected.icon ? { ...base, icon: selected.icon } : base);
      reportAction('domain.perm.save', 'success');
      message.success(t('domain.perm.save.success'));
      await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
    } catch (error) {
      reportAction('domain.perm.save', 'fail');
      message.error(error instanceof Error ? error.message : t('domain.perm.save.fail'));
    } finally {
      setPermSaving(false);
    }
  };

  // 页签可见性:子域仅渲染 modelManage(legacy DomainManagerTab 的 modelManage 页签无
  // parentId hidden 条件,其余页签 hidden——摸底结论,p4b-1 同语义);
  // 只读域隐藏权限页签(legacy 需 hasEditPermission)。
  const visibleTabs: TabKey[] = isChild
    ? ['modelManage']
    : editable
      ? TAB_KEYS
      : TAB_KEYS.filter((key) => key !== 'permissonSetting');
  // 子域选中时 search params 仍是 tab=overview(树选择固定回填),此时强制按 modelManage 渲染。
  const effectiveTab: TabKey = isChild && !visibleTabs.includes(tab) ? 'modelManage' : tab;
  const domainPath = useMemo(() => buildDomainPath(rows, selected), [rows, selected]);

  const datasetCount = datasetsQuery.data?.length ?? selected?.datasetCount;
  const hasMultiCounts =
    selected != null &&
    (selected.modelCount != null ||
      selected.metricCount != null ||
      selected.dimensionCount != null);
  const headStatsText = useMemo(() => {
    if (!selected) {
      return null;
    }
    if (hasMultiCounts) {
      const parts: string[] = [];
      if (datasetCount != null) {
        parts.push(t('domain.header.datasets').replace('{n}', String(datasetCount)));
      }
      if (selected.modelCount != null) {
        parts.push(t('domain.header.models').replace('{n}', String(selected.modelCount)));
      }
      if (selected.metricCount != null) {
        parts.push(t('domain.header.metrics').replace('{n}', String(selected.metricCount)));
      }
      if (selected.dimensionCount != null) {
        parts.push(t('domain.header.dimensions').replace('{n}', String(selected.dimensionCount)));
      }
      return parts.join(' · ');
    }
    if (tab === 'overview' && !isChild && datasetsQuery.data) {
      return t('domain.header.datasets').replace('{n}', String(datasetsQuery.data.length));
    }
    return null;
  }, [selected, hasMultiCounts, datasetCount, tab, isChild, datasetsQuery.data]);

  const tabCountFor = (key: TabKey): number | undefined => {
    if (key === 'overview') {
      return datasetCount;
    }
    if (key === 'modelManage') {
      return selected?.modelCount;
    }
    if (key === 'termManage') {
      return selected?.termCount;
    }
    return undefined;
  };

  return (
    <div className="s2-db-page s2-domain-page" data-testid="domain-page">
      <nav className="s2-domain-crumbs" aria-label={t('domain.crumbs.aria')} data-testid="domain-breadcrumbs">
        <button type="button" className="s2-link" onClick={() => guarded(() => updateParams({ tab: 'overview' }))}>
          {t('domain.crumbs.home')}
        </button>
        <span className="s2-domain-crumb-sep" aria-hidden="true">/</span>
        <button
          type="button"
          className="s2-link"
          onClick={() => {
            const firstTop = tree[0]?.row;
            if (firstTop?.id != null && firstTop.id !== selectedId) {
              guarded(() => updateParams({ domainId: firstTop.id, tab: 'overview' }));
            }
          }}
        >
          {t('domain.title')}
        </button>
        {domainPath.map((node, idx) => {
          const isLast = idx === domainPath.length - 1;
          return (
            <span key={node.id ?? node.name} className="s2-domain-crumb-seg">
              <span className="s2-domain-crumb-sep" aria-hidden="true">/</span>
              {isLast ? (
                <span className="s2-domain-crumb-current">{node.name || '-'}</span>
              ) : (
                <button
                  type="button"
                  className="s2-link"
                  onClick={() =>
                    node.id != null &&
                    guarded(() => updateParams({ domainId: node.id, tab: 'overview' }))
                  }
                >
                  {node.name || '-'}
                </button>
              )}
            </span>
          );
        })}
        {selected && (
          <span className="s2-domain-crumb-seg">
            <span className="s2-domain-crumb-sep" aria-hidden="true">/</span>
            <span className="s2-domain-crumb-current">
              {t(`domain.tab.${effectiveTab}` as 'domain.tab.overview')}
            </span>
          </span>
        )}
      </nav>

      {listQuery.isLoading ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : listQuery.isError ? (
        <p className="s2-empty">{t('domain.load.error')}</p>
      ) : (
        <div className="s2-domain-layout">
          {treeDrawerOpen && (
            <div
              className="s2-domain-tree-backdrop"
              aria-hidden="true"
              onClick={() => setTreeDrawerOpen(false)}
            />
          )}
          <DomainTree
            tree={tree}
            totalCount={rows.length}
            selectedId={selectedId}
            loading={listQuery.isLoading}
            drawerOpen={treeDrawerOpen}
            onCloseDrawer={() => setTreeDrawerOpen(false)}
            onSelect={(row) =>
              row.id != null &&
              guarded(() => updateParams({ domainId: row.id, tab: 'overview' }))
            }
            onCreate={() => {
              setDraftErrors({});
              setDraft(emptyDraft);
              setModal({ mode: 'create' });
            }}
            onEdit={(row) => {
              setDraftErrors({});
              setDraft({
                name: row.name ?? '',
                bizName: row.bizName ?? '',
                description: row.description ?? '',
                icon: row.icon ?? '',
              });
              setModal({ mode: 'edit', row });
            }}
            onDelete={(row) => setDeleteTarget(row)}
          />

          <section className="s2-domain-workspace">
            {!selected ? (
              <div className="s2-card s2-domain-empty-card">
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary s2-domain-tree-toggle"
                  onClick={() => setTreeDrawerOpen(true)}
                >
                  {t('domain.tree.toggle')}
                </button>
                <p className="s2-empty" data-testid="domain-workspace-empty">{t('domain.header.noDomain')}</p>
              </div>
            ) : (
              <>
                <div className="s2-domain-header-card">
                  <div className="s2-domain-head" data-testid="domain-head">
                    <div className="s2-domain-head-main">
                      <button
                        type="button"
                        className="s2-btn s2-btn-secondary s2-domain-tree-toggle"
                        onClick={() => setTreeDrawerOpen(true)}
                      >
                        {t('domain.tree.toggle')}
                      </button>
                      <div className="s2-domain-head-info">
                        <div className="s2-domain-head-title-row">
                          <h1 className="s2-domain-head-title">
                            {t('domain.title')} / {selected.icon ? `${selected.icon} ` : ''}{selected.name || '-'}
                          </h1>
                          {headStatsText && (
                            <span className="s2-badge s2-badge-primary" data-testid="domain-head-count">
                              {headStatsText}
                            </span>
                          )}
                        </div>
                        {selected.description && (
                          <p className="s2-hint s2-domain-head-desc">{selected.description}</p>
                        )}
                      </div>
                    </div>
                    {editable && effectiveTab === 'permissonSetting' && permDirty && (
                      <span className="s2-badge s2-badge-warning" data-testid="domain-perm-dirty">
                        {t('domain.perm.dirty.tag')}
                      </span>
                    )}
                    {editable && (
                      <button
                        type="button"
                        className="s2-btn s2-domain-primary"
                        data-testid={effectiveTab === 'overview' ? 'dataset-create' : effectiveTab === 'modelManage' ? 'model-create' : effectiveTab === 'permissonSetting' ? 'domain-perm-save' : 'domain-primary'}
                        disabled={effectiveTab === 'permissonSetting' && (permSaving || !permDirty)}
                        onClick={() => {
                          if (effectiveTab === 'overview') navigate(`/model/dataset/${selectedId}/new`);
                          else if (effectiveTab === 'permissonSetting') void onPermSave();
                          else window.dispatchEvent(new CustomEvent('s2-domain-primary', { detail: effectiveTab }));
                        }}
                      >
                        {t(`domain.primary.${effectiveTab === 'overview' ? 'dataset' : effectiveTab === 'modelManage' ? 'model' : effectiveTab === 'termManage' ? 'term' : 'perm'}` as 'domain.primary.dataset')}
                      </button>
                    )}
                  </div>

                  {visibleTabs.length > 0 && (
                    <nav className="s2-tabs s2-domain-tabs" data-testid="domain-tabbar">
                      {visibleTabs.map((key) => {
                        const cnt = tabCountFor(key);
                        const isActive = effectiveTab === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            className={`s2-tab${isActive ? ' s2-tab-active' : ''}`}
                            data-testid={`domain-tab-${key}`}
                            onClick={() => guarded(() => updateParams({ tab: key }))}
                          >
                            <span>{t(`domain.tab.${key}` as 'domain.tab.overview')}</span>
                            {cnt != null && (
                              <span
                                className={`s2-badge ${key === 'overview' ? 's2-badge-primary' : 's2-badge-muted'} s2-domain-tab-count`}
                              >
                                {cnt}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </nav>
                  )}
                </div>

                {effectiveTab === 'modelManage' ? (
                  <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
                    <ModelManageTab
                      key={selectedId}
                      domainId={selectedId as number}
                      editable={editable}
                    />
                  </Suspense>
                ) : isChild ? (
                  <p className="s2-empty" data-testid="domain-child-empty">{t('domain.child.empty')}</p>
                ) : effectiveTab === 'overview' ? (
                  <DataSetTab
                    key={selectedId}
                    domainId={selectedId as number}
                    editable={editable}
                  />
                ) : effectiveTab === 'termManage' ? (
                  <TermTab
                    key={selectedId}
                    domainId={selectedId as number}
                    editable={editable}
                  />
                ) : (
                  <DomainPermissionTab
                    editable={editable}
                    saving={permSaving}
                    draft={permDraft ?? permDraftFromRow(selected)}
                    users={usersQuery.data ?? []}
                    orgTree={orgTreeQuery.data ?? []}
                    dirty={permDirty}
                    onPatch={(patch) =>
                      setPermDraft((prev) => ({ ...(prev ?? permDraftFromRow(selected)), ...patch }))
                    }
                    onSave={() => void onPermSave()}
                  />
                )}
              </>
            )}
          </section>
        </div>
      )}

      {modal && (
        <Modal
          open
          onClose={() => setModal(null)}
          busy={modalSaving}
          ariaLabel={modal.mode === 'create' ? t('domain.modal.create') : t('domain.modal.edit')}
          testId="domain-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">
              {modal.mode === 'create' ? t('domain.modal.create') : t('domain.modal.edit')}
            </p>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="domain-field-name">{t('domain.field.name')}</label>
              <input
                id="domain-field-name"
                className="s2-input"
                type="text"
                data-testid="domain-field-name"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
              {draftErrors.name && <p className="s2-field-error">{t('domain.field.name.required')}</p>}
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="domain-field-bizname">{t('domain.field.bizName')}</label>
              <input
                id="domain-field-bizname"
                className="s2-input"
                type="text"
                placeholder={t('domain.field.bizName.placeholder')}
                data-testid="domain-field-bizname"
                value={draft.bizName}
                onChange={(event) => setDraft({ ...draft, bizName: event.target.value })}
              />
              {draftErrors.bizName && <p className="s2-field-error">{t('domain.field.bizName.required')}</p>}
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="domain-field-description">{t('domain.field.description')}</label>
              <input
                id="domain-field-description"
                className="s2-input"
                type="text"
                placeholder={t('domain.field.description.placeholder')}
                data-testid="domain-field-description"
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              />
            </div>
            <div className="s2-field">
              <span className="s2-field-label">{t('domain.field.icon')}</span>
              <div className="s2-domain-icon-grid" data-testid="domain-icon-picker">
                <button
                  type="button"
                  className={`s2-domain-icon-btn s2-domain-icon-btn-default${draft.icon === '' ? ' s2-selected' : ''}`}
                  aria-pressed={draft.icon === ''}
                  onClick={() => setDraft({ ...draft, icon: '' })}
                >
                  {t('domain.field.icon.default')}
                </button>
                {DOMAIN_ICONS.map((icon) => (
                  <button
                    key={icon}
                    type="button"
                    className={`s2-domain-icon-btn${draft.icon === icon ? ' s2-selected' : ''}`}
                    aria-pressed={draft.icon === icon}
                    onClick={() => setDraft({ ...draft, icon })}
                  >
                    {icon}
                  </button>
                ))}
              </div>
              <p className="s2-hint">{t('domain.field.icon.hint')}</p>
            </div>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn"
                data-testid="domain-modal-submit"
                disabled={modalSaving}
                onClick={() => void submitDomainModal()}
              >
                {modal.mode === 'create' ? t('domain.modal.submit.create') : t('domain.modal.submit.save')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="domain-modal-cancel"
                disabled={modalSaving}
                onClick={() => setModal(null)}
              >
                {t('database.action.cancel')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('domain.delete.title')}
          testId="domain-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('domain.delete.title')}</p>
            <p className="s2-json-hint">
              {t('domain.delete.body').replace('{name}', deleteTarget.name ?? '')}
            </p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="domain-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="domain-delete-confirm"
                disabled={deleting}
                onClick={() => void onDeleteDomainConfirm()}
              >
                {deleting ? t('database.action.deleting') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {unsaved.blockerNode}

      {(pendingNav || unsaved.blocked) && (
        <Modal
          open
          onClose={() => {
            setPendingNav(null);
            unsaved.stay();
          }}
          ariaLabel={t('domain.leave.title')}
          testId="domain-leave-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('domain.leave.title')}</p>
            <p className="s2-json-hint">{t('domain.leave.body')}</p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn"
                data-testid="domain-leave-discard"
                onClick={() => {
                  const next = pendingNav;
                  const viaBlocker = unsaved.blocked;
                  setPendingNav(null);
                  unsaved.bypass();
                  // 丢弃草稿=回到当前行基线(切域后由 [selected] effect 以新行基线重置)
                  setPermDraft((prev) => (prev && selected ? permDraftFromRow(selected) : prev));
                  if (viaBlocker) {
                    unsaved.proceed();
                  } else if (next) {
                    next();
                  }
                }}
              >
                {t('domain.leave.discard')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="domain-leave-stay"
                onClick={() => {
                  setPendingNav(null);
                  unsaved.stay();
                }}
              >
                {t('domain.leave.stay')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default DomainListPage;
