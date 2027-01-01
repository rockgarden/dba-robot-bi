// 语义建模·模型管理页签(切片 p4b-1;mockup §3.2 ③:列表/画布双视图右上切换——签字点;
// 列表=legacy ModelTable 客户端 name 过滤+启停 batchUpdateStatus+删除两步,删除后 invalidate
// 替代 legacy window.location.reload 硬刷;画布=只读概览(getDomainSchemaRela 树+modelRela join 边,
// viewInfo 存量快照不叠加以免重复——任务包 §9 注记),点击模型节点开详情卡,点击 join 边开关系抽屉;
// 创建/编辑统一走两步向导模态(legacy ModelCreateFormModal 175 行死代码不迁,类型卡在向导内)。
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNModel } from '../../shared/i18n/zh-CN-model';
import { Modal } from '../../shared/ui/modal';
import { Segmented } from '../../shared/ui/segmented';
import { Switch } from '../../shared/ui/switch';
import { reportAction } from '../telemetry/telemetry';
import { getDomainList } from '../domain/api';
import {
  batchUpdateModelStatus,
  deleteModel,
  getDomainSchemaRela,
  getModelList,
  getModelRelaList,
} from './api';
import type { ModelRelaRow, ModelRow } from './api';
import {
  buildCanvasData,
  filterModels,
  formatUpdatedAt,
  modelStatusKey,
  type CanvasNodeDatum,
} from './model-logic';
import { MODEL_STATUS_OFFLINE, MODEL_STATUS_ONLINE } from './model-logic';

// 向导含类型卡+两步表单,独立 chunk 按需加载(size-limit model-wizard-modal 条目)
const ModelWizardModal = lazy(() => import('./model-wizard-modal'));
const ModelRelationDrawer = lazy(() => import('./model-relation-drawer'));

// 模型域字典随本模块加载懒注册(i18n 第五刀;与 domain 字典合并并存,registerMessages 幂等)。
registerMessages(zhCNModel);

export type ModelManageTabProps = {
  domainId: number;
  /** 域 hasEditPermission 门控(legacy 同语义;只读域隐藏创建/编辑/启停/删除与新建关系)。 */
  editable: boolean;
};

type WizardState = { mode: 'create' } | { mode: 'edit'; row: ModelRow };
type RelationState = { mode: 'create' } | { mode: 'edit'; row: ModelRelaRow };

export function ModelManageTab({ domainId, editable }: ModelManageTabProps) {
  const message = useMessage();
  const navigate = useNavigate();
  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent).detail === 'modelManage') setWizard({ mode: 'create' });
    };
    window.addEventListener('s2-domain-primary', handler);
    return () => window.removeEventListener('s2-domain-primary', handler);
  }, []);
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [view, setView] = useState<'list' | 'canvas'>('list');
  const [wizard, setWizard] = useState<WizardState | null>(null);
  const [relation, setRelation] = useState<RelationState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModelRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  /** 画布上被点击的节点(右侧 300px 详情台消费)。 */
  const [selectedNode, setSelectedNode] = useState<CanvasNodeDatum | null>(null);

  const listQuery = useQuery({
    queryKey: ['model', 'list', domainId],
    queryFn: () => getModelList(domainId),
  });

  useEffect(() => {
    if (listQuery.isError) {
      reportAction('model.load', 'fail');
    }
  }, [listQuery.isError]);

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const visible = useMemo(() => filterModels(rows, keyword), [rows, keyword]);

  // 画布数据:树(getDomainSchemaRela)+join 边(modelRela 结构化数据为真源)
  const schemaQuery = useQuery({
    queryKey: ['model', 'schemaRela', domainId],
    queryFn: () => getDomainSchemaRela(domainId),
    enabled: view === 'canvas',
  });
  const relaQuery = useQuery({
    queryKey: ['model', 'relaList', domainId],
    queryFn: () => getModelRelaList(domainId),
    enabled: view === 'canvas',
  });
  const domainNameQuery = useQuery({
    queryKey: ['domain', 'list'],
    queryFn: getDomainList,
    enabled: view === 'canvas',
    staleTime: 30_000,
  });

  const canvasData = useMemo(
    () =>
      buildCanvasData(
        domainNameQuery.data?.find((row) => row.id === domainId)?.name ?? '',
        schemaQuery.data ?? [],
        relaQuery.data ?? [],
      ),
    [domainId, domainNameQuery.data, schemaQuery.data, relaQuery.data],
  );

  const onToggle = async (row: ModelRow) => {
    if (row.id == null || togglingId != null) {
      return;
    }
    setTogglingId(row.id);
    try {
      const nextStatus = row.status === MODEL_STATUS_ONLINE ? MODEL_STATUS_OFFLINE : MODEL_STATUS_ONLINE;
      await batchUpdateModelStatus([row.id], nextStatus);
      reportAction('model.toggle', 'success');
      message.success(t('model.toggle.success'));
      await queryClient.invalidateQueries({ queryKey: ['model', 'list', domainId] });
      await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
    } catch {
      reportAction('model.toggle', 'fail');
      message.error(t('model.toggle.fail'));
    } finally {
      setTogglingId(null);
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
      await deleteModel(deleteTarget.id);
      reportAction('model.delete', 'success');
      message.success(t('model.delete.success'));
      setDeleteTarget(null);
      // legacy ModelTable 删除后 window.location.reload() 硬刷;新形态 invalidate 同源刷新
      await queryClient.invalidateQueries({ queryKey: ['model', 'list', domainId] });
      await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
    } catch {
      reportAction('model.delete', 'fail');
      message.error(t('model.delete.fail'));
    } finally {
      setDeleting(false);
    }
  };

  const statusBadge = (row: ModelRow) => {
    const key = modelStatusKey(row.status);
    if (!key) {
      return <span className="s2-badge s2-badge-muted">{String(row.status ?? '-')}</span>;
    }
    return (
      <span className={`s2-badge ${key === 'online' ? 's2-badge-success' : 's2-badge-warning'}`}>
        {t(`model.status.${key}` as 'model.status.online')}
      </span>
    );
  };

  const actions = (row: ModelRow) =>
    editable && (
      <span className="s2-ds-actions">
        <button
          type="button"
          className="s2-link"
          data-testid={`model-edit-${row.id}`}
          onClick={() => row.id != null && setWizard({ mode: 'edit', row })}
        >
          {t('model.action.edit')}
        </button>
        <button
          type="button"
          className="s2-link"
          data-testid={`model-toggle-${row.id}`}
          disabled={togglingId != null}
          onClick={() => void onToggle(row)}
        >
          {row.status === MODEL_STATUS_ONLINE ? t('model.action.disable') : t('model.action.enable')}
        </button>
        <button
          type="button"
          className="s2-link"
          data-testid={`model-detail-${row.id}`}
          onClick={() => row.id != null && navigate(`/model/model/${domainId}/${row.id}`)}
        >
          {t('model.action.detail')}
        </button>
        <button
          type="button"
          className="s2-link s2-link-danger"
          data-testid={`model-delete-${row.id}`}
          onClick={() => setDeleteTarget(row)}
        >
          {t('model.action.delete')}
        </button>
      </span>
    );

  const emptyKey = keyword ? 'model.filter.empty' : 'model.empty';

  const modelById = useMemo(() => {
    const map = new Map<number, ModelRow>();
    for (const row of rows) {
      if (row.id != null) {
        map.set(row.id, row);
      }
    }
    return map;
  }, [rows]);

  const schemaByModelId = useMemo(() => {
    const map = new Map<
      number,
      {
        dims: number;
        metrics: number;
        dimBizById: Map<number, string>;
        metricBizById: Map<number, string>;
      }
    >();
    for (const item of schemaQuery.data ?? []) {
      if (item.model?.id != null) {
        const dimBizById = new Map<number, string>();
        for (const d of item.dimensions ?? []) {
          if (d.id != null && d.bizName) {
            dimBizById.set(d.id, d.bizName);
          }
        }
        const metricBizById = new Map<number, string>();
        for (const m of item.metrics ?? []) {
          if (m.id != null && m.bizName) {
            metricBizById.set(m.id, m.bizName);
          }
        }
        map.set(item.model.id, {
          dims: item.dimensions?.length ?? 0,
          metrics: item.metrics?.length ?? 0,
          dimBizById,
          metricBizById,
        });
      }
    }
    return map;
  }, [schemaQuery.data]);

  const resolvedNodeMeta = useMemo(() => {
    if (!selectedNode) {
      return null;
    }
    let parentModelId: number | undefined = selectedNode.modelId;
    let leafId: number | undefined;
    if (selectedNode.nodeType === 'dimension' || selectedNode.nodeType === 'metric') {
      const match = selectedNode.id.match(/^(?:dim|metric)-(\d+)-(\d+)$/);
      if (match) {
        if (parentModelId == null) {
          parentModelId = Number(match[1]);
        }
        leafId = Number(match[2]);
      }
    }
    const parentModel = parentModelId != null ? modelById.get(parentModelId) : undefined;
    const stats = parentModelId != null ? schemaByModelId.get(parentModelId) : undefined;
    const bizName =
      selectedNode.nodeType === 'model'
        ? parentModel?.bizName
        : selectedNode.nodeType === 'dimension' && leafId != null
          ? stats?.dimBizById.get(leafId)
          : selectedNode.nodeType === 'metric' && leafId != null
            ? stats?.metricBizById.get(leafId)
            : undefined;
    return {
      node: selectedNode,
      parentModelId,
      parentModel,
      stats,
      bizName,
    };
  }, [selectedNode, modelById, schemaByModelId]);

  const canvasAutoRef = useRef(false);
  useEffect(() => {
    if (view === 'canvas' && !canvasAutoRef.current && !selectedNode && rows[0]?.id != null) {
      canvasAutoRef.current = true;
      setSelectedNode({ id: `model-${rows[0].id}`, label: rows[0].name ?? '', nodeType: 'model', modelId: rows[0].id });
    }
  }, [view, selectedNode, rows]);

  const canvasCards = useMemo(() => {
    const relas = relaQuery.data ?? [];
    const targetIds = new Set(relas.map((r) => r.toModelId));
    const left = visible.filter((r) => !targetIds.has(r.id));
    const right = visible.filter((r) => targetIds.has(r.id));
    const pos = new Map<number, { x: number; y: number }>();
    left.forEach((r, i) => { if (r.id != null) pos.set(r.id, { x: 16, y: 16 + i * 120 }); });
    right.forEach((r, i) => { if (r.id != null) pos.set(r.id, { x: 430, y: 76 + i * 120 }); });
    const height = Math.max(left.length * 120 + 32, right.length * 120 + 92, 372);
    return { relas, pos, height };
  }, [visible, relaQuery.data]);

  const nodeTypeLabel = (type: CanvasNodeDatum['nodeType']) =>
    t(`model.canvas.legend.${type}` as 'model.canvas.legend.model');

  return (
    <section className="s2-dataset-tab" data-testid="model-tab">
      <div className="s2-card s2-dataset-toolbar">
        <div className="s2-dataset-toolbar-left">
          <input
            className="s2-input s2-ds-search"
            type="search"
            placeholder={t('model.search')}
            aria-label={t('model.search')}
            data-testid="model-search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
          <span className="s2-hint">{t('model.toolbar.hint')}</span>
        </div>
        <div className="s2-dataset-toolbar-right">
          <Segmented
            value={view}
            onChange={setView}
            ariaLabel={t('model.view.label')}
            options={[
              { value: 'list', label: t('model.view.list'), testId: 'model-view-list' },
              { value: 'canvas', label: t('model.view.canvas'), testId: 'model-view-canvas' },
            ]}
          />
          {editable && view === 'canvas' && (
            <button
              type="button"
              className="s2-btn"
              data-testid="model-relation-create"
              onClick={() => { setSelectedNode(null); setRelation({ mode: 'create' }); }}
            >
              {t('model.canvas.relation.create')}
            </button>
          )}
        </div>
      </div>

      {view === 'canvas' ? (
        <div className="s2-model-canvas-wrap">
          <p className="s2-hint" data-testid="model-canvas-hint">{t('model.canvas.hint')}</p>
          {schemaQuery.isLoading || relaQuery.isLoading ? (
            <p className="s2-empty">{t('common.loading')}</p>
          ) : schemaQuery.isError || relaQuery.isError ? (
            <p className="s2-empty">{t('model.load.error')}</p>
          ) : canvasData.nodes.length <= 1 ? (
            <div className="s2-card">
              <p className="s2-empty" data-testid="model-canvas-empty">{t('model.canvas.empty')}</p>
            </div>
          ) : (
            <div className="s2-model-canvas s2-model-canvas-grid" data-testid="model-canvas">
              <div className="s2-model-canvas-stage s2-rela-stage" onClick={(e) => { if (e.target === e.currentTarget) { setSelectedNode(null); setRelation(null); } }}>
                <svg className="s2-rela-svg" width="700" height={canvasCards.height} viewBox={`0 0 700 ${canvasCards.height}`}>
                  {canvasCards.relas.map((rela) => {
                    const a = rela.fromModelId != null ? canvasCards.pos.get(rela.fromModelId) : undefined;
                    const b = rela.toModelId != null ? canvasCards.pos.get(rela.toModelId) : undefined;
                    if (!a || !b) return null;
                    const x1 = a.x + 240, y1 = a.y + 52, x2 = b.x, y2 = b.y + 52;
                    const cond = rela.joinConditions?.[0];
                    const label = cond ? `${cond.leftField} ${cond.operator} ${cond.rightField}` : rela.joinType || 'join';
                    return (
                      <g key={rela.id ?? `${rela.fromModelId}-${rela.toModelId}`}
                        className={`s2-rela-edge${relation?.mode === 'edit' && relation.row.id === rela.id ? ' s2-rela-edge-active' : ''}`}
                        tabIndex={editable ? 0 : undefined}
                        role={editable ? 'button' : undefined}
                        aria-label={label}
                        onKeyDown={(e) => { if (editable && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSelectedNode(null); setRelation({ mode: 'edit', row: rela }); } }}
                        onClick={(e) => { e.stopPropagation(); if (editable) { setSelectedNode(null); setRelation({ mode: 'edit', row: rela }); } }}>
                        <path d={`M ${x1} ${y1} C ${x1 + 70} ${y1}, ${x2 - 70} ${y2}, ${x2} ${y2}`} fill="none" />
                        <rect x={(x1 + x2) / 2 - 68} y={(y1 + y2) / 2 - 11} width="136" height="22" rx="4" />
                        <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 + 4} textAnchor="middle">{label}</text>
                      </g>
                    );
                  })}
                </svg>
                {visible.map((row) => {
                  const p = row.id != null ? canvasCards.pos.get(row.id) : undefined;
                  if (!p) return null;
                  const stats = row.id != null ? schemaByModelId.get(row.id) : undefined;
                  const active = selectedNode?.modelId === row.id;
                  const offline = row.status !== MODEL_STATUS_ONLINE;
                  return (
                    <button key={row.id} type="button" data-testid={`model-canvas-card-${row.id}`}
                      className={`s2-rela-card${active ? ' s2-rela-card-active' : ''}${offline ? ' s2-rela-card-offline' : ''}`}
                      style={{ left: p.x, top: p.y }}
                      onClick={() => { if (row.id != null) { setRelation(null); setSelectedNode({ id: `model-${row.id}`, label: row.name ?? '', nodeType: 'model', modelId: row.id }); } }}>
                      <span className="s2-rela-card-name">{row.name || '-'}</span>
                      <span className="s2-rela-card-biz">{row.bizName || '-'}</span>
                      <span className="s2-rela-card-meta">
                        {offline ? `${t('model.status.offline')} · ` : ''}
                        {t('model.canvas.node.dimensions').replace('{n}', String(stats?.dims ?? 0))}
                        {' · '}
                        {t('model.canvas.node.metrics').replace('{n}', String(stats?.metrics ?? 0))}
                      </span>
                    </button>
                  );
                })}
              </div>

              <aside className="s2-model-canvas-inspector" data-testid="model-canvas-inspector">
                {relation ? (
                  <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
                    <ModelRelationDrawer
                      inline
                      domainId={domainId}
                      mode={relation.mode}
                      baseline={relation.mode === 'edit' ? relation.row : undefined}
                      models={rows}
                      onClose={() => setRelation(null)}
                    />
                  </Suspense>
                ) : resolvedNodeMeta ? (
                  <div className="s2-model-inspector-body" data-testid="model-node-detail">
                    <div className="s2-model-inspector-head">
                      <span className="s2-badge s2-badge-primary">
                        {resolvedNodeMeta.node.nodeType === 'model'
                          ? t('model.canvas.inspector.selected')
                          : nodeTypeLabel(resolvedNodeMeta.node.nodeType)}
                      </span>
                      {resolvedNodeMeta.parentModelId != null && (
                        <span className="s2-hint s2-mono">#{resolvedNodeMeta.parentModelId}</span>
                      )}
                    </div>
                    <h3 className="s2-model-inspector-title">{resolvedNodeMeta.node.label}</h3>
                    {resolvedNodeMeta.bizName && (
                      <code className="s2-mono s2-ds-bizname">{resolvedNodeMeta.bizName}</code>
                    )}
                    {resolvedNodeMeta.parentModel?.description && (
                      <p className="s2-hint">{resolvedNodeMeta.parentModel.description}</p>
                    )}
                    {resolvedNodeMeta.parentModel && resolvedNodeMeta.node.nodeType !== 'model' && (
                      <p className="s2-hint">
                        {t('model.canvas.inspector.parentModel')}: {resolvedNodeMeta.parentModel.name}
                      </p>
                    )}
                    {resolvedNodeMeta.node.nodeType === 'model' && resolvedNodeMeta.stats && (
                      <div className="s2-inspector-stats">
                        <div className="s2-inspector-stat">
                          <span className="s2-hint">{t('model.canvas.inspector.dimCount')}</span>
                          <strong>{resolvedNodeMeta.stats.dims}</strong>
                        </div>
                        <div className="s2-inspector-stat">
                          <span className="s2-hint">{t('model.canvas.inspector.metricCount')}</span>
                          <strong>{resolvedNodeMeta.stats.metrics}</strong>
                        </div>
                      </div>
                    )}
                    {resolvedNodeMeta.parentModel &&
                      (resolvedNodeMeta.parentModel.databaseName || resolvedNodeMeta.parentModel.primaryKey) && (
                        <dl className="s2-inspector-meta">
                          {resolvedNodeMeta.parentModel.databaseName && (
                            <div>
                              <dt>{t('model.canvas.inspector.database')}</dt>
                              <dd className="s2-mono">{resolvedNodeMeta.parentModel.databaseName}</dd>
                            </div>
                          )}
                          {resolvedNodeMeta.parentModel.primaryKey && (
                            <div>
                              <dt>{t('model.canvas.inspector.primaryKey')}</dt>
                              <dd className="s2-mono">{resolvedNodeMeta.parentModel.primaryKey}</dd>
                            </div>
                          )}
                        </dl>
                      )}
                    {resolvedNodeMeta.parentModelId != null && (
                      <button
                        type="button"
                        className="s2-btn"
                        data-testid="model-node-detail-open"
                        onClick={() => navigate(`/model/model/${domainId}/${resolvedNodeMeta.parentModelId}`)}
                      >
                        {t('model.canvas.node.detail.open')} →
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="s2-model-inspector-body">
                    <div className="s2-model-inspector-head">
                      <span className="s2-model-inspector-title">{t('model.canvas.inspector.overview')}</span>
                      <span className="s2-badge s2-badge-muted">
                        {t('model.canvas.inspector.modelCount').replace('{n}', String(rows.length))}
                      </span>
                    </div>
                    <p className="s2-hint">{t('model.canvas.inspector.hint')}</p>
                    <div className="s2-model-rela-list">
                      <div className="s2-model-inspector-head">
                        <span className="s2-field-label">
                          {t('model.canvas.inspector.relations')} ({(relaQuery.data ?? []).length})
                        </span>
                      </div>
                      {(relaQuery.data ?? []).length === 0 ? (
                        <p className="s2-hint">{t('model.canvas.inspector.noRelations')}</p>
                      ) : (
                        (relaQuery.data ?? []).map((rela) => {
                          const fromName =
                            (rela.fromModelId != null ? modelById.get(rela.fromModelId)?.name : undefined) ??
                            `#${rela.fromModelId ?? '-'}`;
                          const toName =
                            (rela.toModelId != null ? modelById.get(rela.toModelId)?.name : undefined) ??
                            `#${rela.toModelId ?? '-'}`;
                          const firstCond = rela.joinConditions?.[0];
                          return (
                            <button
                              key={rela.id ?? `${rela.fromModelId}-${rela.toModelId}`}
                              type="button"
                              className="s2-model-rela-item"
                              disabled={!editable}
                              onClick={() => { if (editable) { setSelectedNode(null); setRelation({ mode: 'edit', row: rela }); } }}
                            >
                              <span className="s2-model-rela-pair">
                                {fromName} → {toName}
                              </span>
                              <span className="s2-hint s2-mono">
                                {rela.joinType || 'join'}
                                {firstCond ? ` · ${firstCond.leftField} ${firstCond.operator} ${firstCond.rightField}` : ''}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </aside>
            </div>
          )}
        </div>
      ) : listQuery.isLoading ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : listQuery.isError ? (
        <p className="s2-empty">{t('model.load.error')}</p>
      ) : visible.length === 0 ? (
        <div className="s2-card">
          <p className="s2-empty" data-testid="model-empty">{t(emptyKey as 'model.empty')}</p>
        </div>
      ) : (
        <div className="s2-card s2-table-wrap">
          <table className="s2-table">
            <thead>
              <tr>
                <th className="s2-col-id">{t('model.col.id')}</th>
                <th>{t('model.col.name')} · {t('model.col.bizName')}</th>
                <th>{t('model.col.status')}</th>
                <th>{t('model.col.updatedAt')}</th>
                <th className="s2-col-action s2-col-action-wide">{t('model.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} data-testid={`model-row-${row.id}`}>
                  <td className="s2-col-id">{row.id}</td>
                  <td>
                    <button
                      type="button"
                      className="s2-link s2-model-name-link"
                      onClick={() => row.id != null && navigate(`/model/model/${domainId}/${row.id}`)}
                    >
                      {row.name || '-'}
                    </button>
                    {row.bizName && <code className="s2-mono s2-ds-bizname">{row.bizName}</code>}
                  </td>
                  <td>
                    <span className="s2-ds-card-status-wrap">
                      {statusBadge(row)}
                      {editable && (
                        <Switch
                          size="sm"
                          checked={row.status === MODEL_STATUS_ONLINE}
                          disabled={togglingId != null}
                          ariaLabel={`${row.name || ''} ${t('model.col.status')}`}
                          onChange={() => void onToggle(row)}
                        />
                      )}
                    </span>
                  </td>
                  <td className="s2-col-desc">{formatUpdatedAt(row.updatedAt)}</td>
                  <td className="s2-col-action s2-col-action-wide">{actions(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('model.delete.title')}
          testId="model-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('model.delete.title')}</p>
            <p className="s2-json-hint">
              {t('model.delete.body').replace('{name}', deleteTarget.name ?? '')}
            </p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="model-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="model-delete-confirm"
                disabled={deleting}
                onClick={() => void doDelete()}
              >
                {deleting ? t('database.action.deleting') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {wizard && (
        <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
          <ModelWizardModal
            domainId={domainId}
            mode={wizard.mode}
            baseline={wizard.mode === 'edit' ? wizard.row : undefined}
            onClose={() => setWizard(null)}
            onSaved={async () => {
              setWizard(null);
              await queryClient.invalidateQueries({ queryKey: ['model', 'list', domainId] });
      await queryClient.invalidateQueries({ queryKey: ['domain', 'list'] });
            }}
          />
        </Suspense>
      )}

    </section>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default ModelManageTab;
