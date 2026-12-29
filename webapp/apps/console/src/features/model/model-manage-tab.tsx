// 语义建模·模型管理页签(切片 p4b-1;mockup §3.2 ③:列表/画布双视图右上切换——签字点;
// 列表=legacy ModelTable 客户端 name 过滤+启停 batchUpdateStatus+删除两步,删除后 invalidate
// 替代 legacy window.location.reload 硬刷;画布=只读概览(getDomainSchemaRela 树+modelRela join 边,
// viewInfo 存量快照不叠加以免重复——任务包 §9 注记),点击模型节点开详情卡,点击 join 边开关系抽屉;
// 创建/编辑统一走两步向导模态(legacy ModelCreateFormModal 175 行死代码不迁,类型卡在向导内)。
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNModel } from '../../shared/i18n/zh-CN-model';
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
import { buildCanvasData, filterModels, formatUpdatedAt, modelStatusKey } from './model-logic';
import { MODEL_STATUS_OFFLINE, MODEL_STATUS_ONLINE } from './model-logic';
import CanvasGraph from './canvas-graph';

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
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [view, setView] = useState<'list' | 'canvas'>('list');
  const [wizard, setWizard] = useState<WizardState | null>(null);
  const [relation, setRelation] = useState<RelationState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModelRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  /** 画布上被点击的模型节点(详情卡;模型 id 与维度/指标计数)。 */
  const [selectedNode, setSelectedNode] = useState<{ modelId: number; name: string } | null>(null);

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
      return <span className="s2-badge">{String(row.status ?? '-')}</span>;
    }
    return (
      <span className={`s2-badge${key === 'online' ? '' : ' s2-badge-warn'}`}>
        {t(`model.status.${key}` as 'model.status.online')}
      </span>
    );
  };

  const actions = (row: ModelRow) =>
    editable && (
      <>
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
      </>
    );

  const emptyKey = keyword ? 'model.filter.empty' : 'model.empty';

  return (
    <section data-testid="model-tab">
      <div className="s2-qa-toolbar">
        <div className="s2-qa-filters">
          <input
            className="s2-input s2-qa-search"
            type="search"
            placeholder={t('model.search')}
            aria-label={t('model.search')}
            data-testid="model-search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
          <span className="s2-view-toggle">
            <button
              type="button"
              className={`s2-btn s2-btn-secondary${view === 'list' ? ' s2-view-btn-active' : ''}`}
              data-testid="model-view-list"
              onClick={() => setView('list')}
            >
              {t('model.view.list')}
            </button>
            <button
              type="button"
              className={`s2-btn s2-btn-secondary${view === 'canvas' ? ' s2-view-btn-active' : ''}`}
              data-testid="model-view-canvas"
              onClick={() => setView('canvas')}
            >
              {t('model.view.canvas')}
            </button>
          </span>
          {editable && view === 'canvas' && (
            <button
              type="button"
              className="s2-btn"
              data-testid="model-relation-create"
              onClick={() => setRelation({ mode: 'create' })}
            >
              {t('model.canvas.relation.create')}
            </button>
          )}
          {editable && view === 'list' && (
            <button
              type="button"
              className="s2-btn"
              data-testid="model-create"
              onClick={() => setWizard({ mode: 'create' })}
            >
              {t('model.create')}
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
            <p className="s2-empty" data-testid="model-canvas-empty">{t('model.canvas.empty')}</p>
          ) : (
            <div className="s2-model-canvas" data-testid="model-canvas">
              <CanvasGraph
                nodes={canvasData.nodes}
                edges={canvasData.edges}
                onNodeClick={(node) => {
                  if (node.nodeType === 'model' && node.modelId != null) {
                    setSelectedNode({ modelId: node.modelId, name: node.label });
                  }
                }}
                onEdgeClick={(edge) => {
                  if (!editable) {
                    return;
                  }
                  const row = (relaQuery.data ?? []).find((item) => item.id === edge.relaId);
                  if (row) {
                    setRelation({ mode: 'edit', row });
                  }
                }}
              />
              {selectedNode && (
                <div className="s2-model-node-card" data-testid="model-node-detail">
                  <p className="s2-sql-title">{t('model.canvas.node.detail')}</p>
                  <p className="s2-json-hint">{selectedNode.name}</p>
                  <div className="s2-editor-foot">
                    <button
                      type="button"
                      className="s2-btn"
                      data-testid="model-node-detail-open"
                      onClick={() => {
                        navigate(`/model/model/${domainId}/${selectedNode.modelId}`);
                      }}
                    >
                      {t('model.canvas.node.detail.open')}
                    </button>
                    <button
                      type="button"
                      className="s2-btn s2-btn-secondary"
                      data-testid="model-node-detail-close"
                      onClick={() => setSelectedNode(null)}
                    >
                      {t('database.action.cancel')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : listQuery.isLoading ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : listQuery.isError ? (
        <p className="s2-empty">{t('model.load.error')}</p>
      ) : visible.length === 0 ? (
        <p className="s2-empty" data-testid="model-empty">{t(emptyKey as 'model.empty')}</p>
      ) : (
        <table className="s2-table">
          <thead>
            <tr>
              <th className="s2-col-id">{t('model.col.id')}</th>
              <th>{t('model.col.name')}</th>
              <th>{t('model.col.bizName')}</th>
              <th>{t('model.col.status')}</th>
              <th>{t('model.col.createdBy')}</th>
              <th>{t('model.col.updatedAt')}</th>
              <th className="s2-col-action">{t('model.col.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} data-testid={`model-row-${row.id}`}>
                <td className="s2-col-id">{row.id}</td>
                <td>{row.name || '-'}</td>
                <td className="s2-col-desc">{row.bizName || '-'}</td>
                <td>{statusBadge(row)}</td>
                <td>{row.createdBy || '-'}</td>
                <td className="s2-col-desc">{formatUpdatedAt(row.updatedAt)}</td>
                <td className="s2-col-action">{actions(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {deleteTarget && (
        <div className="s2-modal-mask" data-testid="model-delete-modal">
          <div className="s2-modal" role="dialog" aria-modal="true" aria-label={t('model.delete.title')}>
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
          </div>
        </div>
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
            }}
          />
        </Suspense>
      )}

      {relation && (
        <Suspense fallback={<p className="s2-empty">{t('common.loading')}</p>}>
          <ModelRelationDrawer
            domainId={domainId}
            mode={relation.mode}
            baseline={relation.mode === 'edit' ? relation.row : undefined}
            models={rows}
            onClose={() => setRelation(null)}
          />
        </Suspense>
      )}
    </section>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default ModelManageTab;
