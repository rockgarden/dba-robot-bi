// 数据集全页编辑台(切片 p4a-2;mockup smDsEditorPage 单卡分节单页——签字点 5,替代 legacy
// Detail 左 sider basic/relation 两页签,menuKey 不进 URL)。create|edit 双模式由
// datasetId==='new' 判定——签字点 1(legacy 三步新建模态不迁,保存成功 replace 跳 /:newId);
// 字段选择按 legacy「按模型切换」语义手写双栏勾选——签字点 2(mockup 跨模型字段池不采纳);
// 智能填充=真实后端 LLM 能力+描述锁定 ext.manualDescription——签字点 3(快照 stale 顺延 P4b,
// 保存体 ext 原样透传互操作无损);查询设置仅真实载体 aggregateTypeDefaultConfig——签字点 4;
// 保存体防覆盖在 domain-logic.buildDataSetSaveBody(GET 行基线 spread)。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNDomain } from '../../shared/i18n/zh-CN-domain';
import { Modal } from '../../shared/ui/modal';
import { useUnsavedGuard } from '../../shared/ui/use-unsaved-guard';
import { reportAction } from '../telemetry/telemetry';
import {
  createDataSet,
  getAllModelByDomainId,
  getDataSetDetail,
  getDomainList,
  getUserList,
  mockDataSetDescription,
  queryDimensionList,
  queryMetricList,
  updateDataSet,
} from './api';

import type { DataSetRow, FieldItem } from './api';
import { PersonPicker } from './permission-tab';
import {
  buildDataSetSaveBody,
  buildMockDescBody,
  editorDiffers,
  editorDraftFromRow,
  emptyEditorDraft,
  formatUpdatedAt,
  toggleField,
  validateDataSetEditorDraft,
} from './domain-logic';
import type { DataSetEditorDraft } from './domain-logic';
import {
  DATASET_DESC_MODEL_SNAPSHOTS_KEY,
  buildModelDescriptionSnapshots,
  detectStaleModelDescriptions,
  getActiveAssociatedModelIds,
  resolveSnapshotsForSave,
} from './dataset-snapshot-logic';

// 编辑台可经深链直达,文案注册不依赖 /model 先行(registerMessages 幂等合并)。
registerMessages(zhCNDomain);

const TIME_MODES = ['LAST', 'RECENT', 'NEWRECENT', 'CURRENT'] as const;
const PERIODS_ALL = ['DAY', 'WEEK', 'MONTH', 'YEAR'] as const;
/** CURRENT(本)联动:legacy DefaultSettingForm 隐藏 unit 且 period 仅月/年。 */
const PERIODS_CURRENT = ['MONTH', 'YEAR'] as const;

const timeModeLabel = (mode: string) =>
  t(`domain.dse.time.${mode.toLowerCase()}` as 'domain.dse.time.last');
const periodLabel = (period: string) =>
  t(`domain.dse.period.${period.toLowerCase()}` as 'domain.dse.period.day');

/** 数据集 dataSetDetail.ext Record 化(读取 descModelSnapshots 快照)。 */
const asRecordExt = (row: DataSetRow): Record<string, unknown> => {
  const detail = row.dataSetDetail as Record<string, unknown> | undefined;
  const ext = detail?.ext as Record<string, unknown> | undefined;
  return ext && typeof ext === 'object' && !Array.isArray(ext) ? ext : {};
};

export function DatasetEditorPage() {
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const params = useParams();
  const domainId = Number(params.domainId);
  const datasetIdRaw = params.datasetId;
  const mode = datasetIdRaw === 'new' ? 'create' : 'edit';
  const datasetId =
    mode === 'edit' && Number.isInteger(Number(datasetIdRaw)) && Number(datasetIdRaw) > 0
      ? Number(datasetIdRaw)
      : undefined;
  const validDomainId = Number.isInteger(domainId) && domainId > 0 ? domainId : undefined;

  // ---- 域权限(深链无域上下文,经 getDomainList 解析 hasEditPermission)----
  const domainQuery = useQuery({ queryKey: ['domain', 'list'], queryFn: getDomainList });
  const usersQuery = useQuery({ queryKey: ['agent', 'users'], queryFn: getUserList });
  const domain = useMemo(
    () => domainQuery.data?.find((row) => row.id === validDomainId),
    [domainQuery.data, validDomainId],
  );
  const editable = domain?.hasEditPermission === true;

  // ---- 详情与草稿(edit 模式回填;create 一次置空)----
  const detailQuery = useQuery({
    queryKey: ['domain', 'dataset', datasetId],
    queryFn: () => getDataSetDetail(datasetId as number),
    enabled: mode === 'edit' && datasetId != null,
  });

  const [draft, setDraft] = useState<DataSetEditorDraft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  /** dirty 离开守卫的挂起动作(← 返回/取消)。 */
  const [pendingNav, setPendingNav] = useState<(() => void) | null>(null);

  // 路由切换至另一数据集或主题域时清空草稿、快照与搜索状态，避免短暂回显旧记录。
  // 必须声明在下方草稿回填 effect 之前(同轮 commit 按声明顺序执行):若后置,
  // 缓存命中挂载时回填会被重置清掉,而 react-query 结构共享使 data 引用不再变化、
  // 回填不会二次触发 → 永久停在「加载中」(同会话二次进同一数据集必现)。
  useEffect(() => {
    setDraft(mode === 'create' ? emptyEditorDraft() : null);
    setErrors({});
    setSyncedSnapshots(undefined);
    setFieldSearch('');
    setModelId(undefined);
    setPendingNav(null);
  }, [validDomainId, datasetIdRaw, mode]);

  useEffect(() => {
    if (mode === 'create') {
      setDraft(emptyEditorDraft());
      return;
    }
    if (detailQuery.data) {
      setDraft(editorDraftFromRow(detailQuery.data));
    }
  }, [mode, detailQuery.data]);

  const baseRow: DataSetRow = mode === 'edit' ? (detailQuery.data ?? {}) : { domainId: validDomainId };
  const dirty = Boolean(draft && editorDiffers(baseRow, draft));
  const unsaved = useUnsavedGuard(dirty);

  useEffect(() => {
    reportAction('domain.dataset_editor.page_view', 'success');
  }, []);
  useEffect(() => {
    if (detailQuery.isError) {
      reportAction('domain.dataset.load', 'fail');
    }
  }, [detailQuery.isError]);

  const backToWorkspace = () =>
    navigate(`/model?domainId=${validDomainId ?? ''}&tab=overview`);
  const guarded = (next: () => void) => {
    if (dirty) {
      setPendingNav(() => next);
      return;
    }
    next();
  };

  // ---- 关联模型与字段源(legacy:切换模型→拉该模型维度/指标)----
  const modelsQuery = useQuery({
    queryKey: ['domain', 'models', validDomainId],
    queryFn: () => getAllModelByDomainId(validDomainId as number),
    enabled: validDomainId != null,
  });
  const models = useMemo(() => modelsQuery.data ?? [], [modelsQuery.data]);

  const [modelId, setModelId] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (models.length === 0) {
      return;
    }
    if (modelId == null || !models.some((model) => model.id === modelId)) {
      const first = models[0]?.id;
      if (first != null) {
        setModelId(first);
      }
    }
  }, [models, modelId]);

  const dimQuery = useQuery({
    queryKey: ['domain', 'fields', 'dim', modelId],
    queryFn: () => queryDimensionList(modelId as number),
    enabled: modelId != null,
  });
  const metricQuery = useQuery({
    queryKey: ['domain', 'fields', 'metric', modelId],
    queryFn: () => queryMetricList(modelId as number),
    enabled: modelId != null,
  });

  // 已选字段名回填(跨模型:按 ids 合并查询,legacy queryDimensionListByIds 同法)
  const selectedDimIds = useMemo(() => {
    const set = new Set<number>();
    (draft?.configs ?? []).forEach((config) => config.dimensions.forEach((id) => set.add(id)));
    return [...set];
  }, [draft?.configs]);
  const selectedMetricIds = useMemo(() => {
    const set = new Set<number>();
    (draft?.configs ?? []).forEach((config) => config.metrics.forEach((id) => set.add(id)));
    return [...set];
  }, [draft?.configs]);
  const dimKey = selectedDimIds.join(',');
  const metricKey = selectedMetricIds.join(',');
  const selectedDimQuery = useQuery({
    queryKey: ['domain', 'fields', 'sel-dim', dimKey],
    queryFn: () => queryDimensionList(undefined, selectedDimIds),
    enabled: selectedDimIds.length > 0,
  });
  const selectedMetricQuery = useQuery({
    queryKey: ['domain', 'fields', 'sel-metric', metricKey],
    queryFn: () => queryMetricList(undefined, selectedMetricIds),
    enabled: selectedMetricIds.length > 0,
  });

  // ---- 关联模型描述快照(切片 p4b-3 回填 P4a-2 顺延项;legacy DatasetCreateForm:
  // syncedSnapshots 从 dataSetDetail.ext.descModelSnapshots 带出,stale 提醒条+
  // AI 生成成功后 acknowledge+保存时 resolveSnapshotsForSave 保留未确认差异)----
  const [syncedSnapshots, setSyncedSnapshots] = useState<Record<string, string> | undefined>(
    undefined,
  );
  useEffect(() => {
    if (mode === 'edit' && detailQuery.data) {
      const ext = asRecordExt(detailQuery.data);
      setSyncedSnapshots(
        ext[DATASET_DESC_MODEL_SNAPSHOTS_KEY] as Record<string, string> | undefined,
      );
    }
  }, [mode, detailQuery.data]);

  const modelList = useMemo(() => models, [models]);
  const activeModelIds = useMemo(
    () => getActiveAssociatedModelIds(draft?.configs ?? []),
    [draft?.configs],
  );
  const staleInfo = useMemo(
    () =>
      detectStaleModelDescriptions({
        datasetUpdatedAt: baseRow.updatedAt as string | number | undefined,
        activeModelConfigs: draft?.configs ?? [],
        modelList,
        currentSnapshots: syncedSnapshots,
      }),
    [baseRow.updatedAt, draft?.configs, modelList, syncedSnapshots],
  );
  /** 忽略提醒/已知晓:把当前模型描述写入快照,stale 提醒随之消失(legacy acknowledge 同义)。 */
  const acknowledgeLatestModelSnapshots = () => {
    setSyncedSnapshots(buildModelDescriptionSnapshots(activeModelIds, modelList));
  };

  const [fieldSearch, setFieldSearch] = useState('');

  const dimList = useMemo(() => dimQuery.data?.list ?? [], [dimQuery.data]);
  const metricList = useMemo(() => metricQuery.data?.list ?? [], [metricQuery.data]);
  const fieldName = useMemo(() => {
    const map = new Map<string, string>();
    const put = (items: FieldItem[] | undefined) =>
      (items ?? []).forEach((item) => {
        if (item.id != null) {
          const label = item.name || `#${item.id}`;
          if (item.modelId != null) {
            map.set(`${item.modelId}:${item.id}`, label);
          }
          map.set(`${item.id}`, label);
        }
      });
    put(dimList);
    put(metricList);
    put(selectedDimQuery.data?.list);
    put(selectedMetricQuery.data?.list);
    return map;
  }, [dimList, metricList, selectedDimQuery.data, selectedMetricQuery.data]);

  const modelName = (id: number) => models.find((model) => model.id === id)?.name || `#${id}`;
  const checked = (kind: 'metrics' | 'dimensions', id: number) =>
    Boolean(draft?.configs.some((config) => config.id === modelId && config[kind].includes(id)));

  /** kind+组模型 id+字段 id 三元定位(chip 移除传所属 config.id,勾选传当前切换模型)。 */
  const onToggleField = (kind: 'metrics' | 'dimensions', configModelId: number, id: number, next: boolean) => {
    if (!draft || !editable) {
      return;
    }
    setDraft({ ...draft, configs: toggleField(draft.configs, configModelId, id, kind, next) });
  };

  // ---- 保存 / 智能填充(手写提交态,禁 useMutation 惯例)----
  const doSave = async () => {
    if (!draft || submitting || !editable) {
      return;
    }
    const errs = validateDataSetEditorDraft(draft);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      return;
    }
    setSubmitting(true);
    try {
      const body = buildDataSetSaveBody(baseRow, draft);
      // 快照持久化(legacy resolveSnapshotsForSave):新建/描述变更/非 stale 写最新快照,
      // stale 且未碰描述保留未确认差异;后处理写入 dataSetDetail.ext,不动 domain-logic 恰键
      const descriptionChanged =
        (draft.description || '').trim() !== (baseRow.description || '').trim();
      const nextSnapshots = resolveSnapshotsForSave({
        isCreate: mode === 'create',
        descriptionChanged,
        staleResult: staleInfo,
        existingSnapshots: syncedSnapshots,
        activeModelIds,
        modelList,
      });
      const detailOut = (body.dataSetDetail ?? {}) as Record<string, unknown>;
      // 无既有基线且本次也无快照可写(空 map):不落 ext 键——新建空配置保存体零噪声,
      // 对齐 P4a-2 契约(P4b-3 e2e 回归发现:空 map 落键改变了原保存体形态)
      if (Object.keys(nextSnapshots).length > 0 || syncedSnapshots !== undefined) {
        detailOut.ext = {
          ...((detailOut.ext as Record<string, unknown>) || {}),
          [DATASET_DESC_MODEL_SNAPSHOTS_KEY]: nextSnapshots,
        };
      }
      body.dataSetDetail = detailOut;
      setSyncedSnapshots(nextSnapshots);
      let savedId: number | undefined;
      if (mode === 'edit') {
        await updateDataSet(body);
      } else {
        savedId = (await createDataSet(body)).id;
      }
      reportAction('domain.dataset.save', 'success');
      message.success(t(mode === 'create' ? 'domain.dse.save.created' : 'domain.dse.save.success'));
      await queryClient.invalidateQueries({ queryKey: ['domain', 'datasets', validDomainId] });
      await queryClient.invalidateQueries({ queryKey: ['domain', 'dataset'] });
      if (mode === 'create' && savedId != null) {
        unsaved.bypass();
        navigate(`/model/dataset/${validDomainId}/${savedId}`, { replace: true });
      }
    } catch (error) {
      reportAction('domain.dataset.save', 'fail');
      message.error(error instanceof Error ? error.message : t('domain.dse.save.fail'));
    } finally {
      setSubmitting(false);
    }
  };

  const doAiFill = async () => {
    if (!draft || aiLoading || draft.lock || !draft.name.trim()) {
      return;
    }
    setAiLoading(true);
    try {
      const text = await mockDataSetDescription(buildMockDescBody(draft));
      setDraft((prev) => (prev ? { ...prev, description: String(text ?? '').trim() } : prev));
      // AI 重新生成成功即视为已核对最新模型描述(legacy generatorDataSetDescription onSuccess)
      acknowledgeLatestModelSnapshots();
      reportAction('domain.dataset.ai', 'success');
    } catch (error) {
      reportAction('domain.dataset.ai', 'fail');
      message.error(error instanceof Error ? error.message : t('domain.dse.ai.fail'));
    } finally {
      setAiLoading(false);
    }
  };

  if (validDomainId == null || (mode === 'edit' && datasetId == null)) {
    return (
      <div className="s2-db-page" data-testid="dse-page">
        <p className="s2-empty">{t('domain.dse.error.badlink')}</p>
      </div>
    );
  }

  const aggregate = draft?.aggregate;
  const isCurrent = aggregate?.timeMode === 'CURRENT';
  const periods = isCurrent ? PERIODS_CURRENT : PERIODS_ALL;
  const key = fieldSearch.trim().toLowerCase();
  const fieldHit = (item: FieldItem) =>
    !key || `${item.name ?? ''}${item.bizName ?? ''}`.toLowerCase().includes(key);
  const visibleDims = dimList.filter(fieldHit);
  const visibleMetrics = metricList.filter(fieldHit);

  return (
    <div className="s2-db-page s2-wide-page" data-testid="dse-page">
      {domainQuery.isLoading || (mode === 'edit' && detailQuery.isLoading) ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : detailQuery.isError ? (
        <p className="s2-empty">{t('domain.dse.error.load')}</p>
      ) : !draft ? (
        <p className="s2-empty">{t('common.loading')}</p>
      ) : (
        <div className="s2-dse-stack">
          <header className="s2-card s2-dse-head">
            <div className="s2-dse-head-left">
              <button
                type="button"
                className="s2-btn s2-btn-secondary s2-dse-back-btn"
                aria-label={t('domain.dse.back')}
                data-testid="dse-back"
                onClick={() => guarded(backToWorkspace)}
              >
                ←
              </button>
              <h1 className="s2-db-title" data-testid="dse-title">
                {mode === 'create'
                  ? t('domain.dse.title.create')
                  : draft.name || t('domain.dse.title.untitled')}
              </h1>
              {dirty && (
                <span className="s2-badge s2-badge-warning" data-testid="dse-dirty">
                  {t('domain.dse.dirty.tag')}
                </span>
              )}
            </div>
            <div className="s2-dse-head-actions">
              {!editable && <span className="s2-hint">{t('domain.dse.readonly')}</span>}
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dse-cancel"
                disabled={submitting}
                onClick={() => guarded(backToWorkspace)}
              >
                {t('database.action.cancel')}
              </button>
              {editable && (
                <button
                  type="button"
                  className="s2-btn"
                  data-testid="dse-save"
                  disabled={submitting || !dirty}
                  onClick={() => void doSave()}
                >
                  {submitting ? t('domain.dse.saving') : t('domain.dse.save')}
                </button>
              )}
            </div>
          </header>

          <section className="s2-dse-card">
            <div className="s2-dse-cols">
              <div className="s2-dse-col">
                <div className="s2-field">
                  <label className="s2-field-label" htmlFor="dse-name">{t('domain.dse.field.name')}</label>
                  <input
                    id="dse-name"
                    className="s2-input"
                    type="text"
                    data-testid="dse-name"
                    disabled={!editable}
                    value={draft.name}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  />
                  {errors.name && <p className="s2-field-error">{t('domain.dse.field.name.required')}</p>}
                </div>
                <div className="s2-field">
                  <label className="s2-field-label" htmlFor="dse-bizname">{t('domain.dse.field.bizName')}</label>
                  <input
                    id="dse-bizname"
                    className="s2-input s2-mono"
                    type="text"
                    data-testid="dse-bizname"
                    disabled={!editable}
                    value={draft.bizName}
                    onChange={(event) => setDraft({ ...draft, bizName: event.target.value })}
                  />
                  {errors.bizName && <p className="s2-field-error">{t('domain.dse.field.bizName.required')}</p>}
                </div>
                <PersonPicker
                  label={t('domain.dse.field.owner')}
                  users={usersQuery.data ?? []}
                  selected={draft.admins}
                  disabled={!editable}
                  testId="dse-owner"
                  onToggle={(name, next) =>
                    setDraft({
                      ...draft,
                      admins: next ? [...draft.admins, name] : draft.admins.filter((item) => item !== name),
                    })
                  }
                />

                <div className="s2-field" data-testid="dse-query">
                  <span className="s2-field-label">{t('domain.dse.query.title')}</span>
                  <p className="s2-hint">{t('domain.dse.query.hint')}</p>
                  <div className="s2-dse-query-row">
                    <select
                      className="s2-input"
                      aria-label={t('domain.dse.query.timeMode')}
                      data-testid="dse-time-mode"
                      disabled={!editable}
                      value={aggregate?.timeMode ?? 'RECENT'}
                      onChange={(event) =>
                        setDraft({ ...draft, aggregate: { ...draft.aggregate, timeMode: event.target.value } })
                      }
                    >
                      {TIME_MODES.map((value) => (
                        <option key={value} value={value}>{timeModeLabel(value)}</option>
                      ))}
                    </select>
                    {!isCurrent && (
                      <input
                        className="s2-input"
                        type="number"
                        min={1}
                        aria-label={t('domain.dse.query.unit')}
                        data-testid="dse-unit"
                        disabled={!editable}
                        value={aggregate?.unit ?? 7}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            aggregate: { ...draft.aggregate, unit: Number(event.target.value) || 0 },
                          })
                        }
                      />
                    )}
                    <select
                      className="s2-input"
                      aria-label={t('domain.dse.query.period')}
                      data-testid="dse-period"
                      disabled={!editable}
                      value={aggregate?.period ?? 'DAY'}
                      onChange={(event) =>
                        setDraft({ ...draft, aggregate: { ...draft.aggregate, period: event.target.value } })
                      }
                    >
                      {periods.map((value) => (
                        <option key={value} value={value}>{periodLabel(value)}</option>
                      ))}
                    </select>
                    <label className="s2-field-label" htmlFor="dse-limit">{t('domain.dse.query.limit')}</label>
                    <input
                      id="dse-limit"
                      className="s2-input"
                      type="number"
                      min={1}
                      data-testid="dse-limit"
                      disabled={!editable}
                      value={aggregate?.limit ?? 2000}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          aggregate: { ...draft.aggregate, limit: Number(event.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="s2-dse-col s2-dse-col-desc">
                <div className="s2-field s2-dse-desc-field">
                  {staleInfo.isStale && (
                    <div className="s2-alert-warn" data-testid="dse-stale-alert" role="alert">
                      <span>
                        {t(
                          draft.lock
                            ? 'domain.dse.snapshot.stale.locked'
                            : 'domain.dse.snapshot.stale',
                        ).replace('{models}', staleInfo.changedModels.map((item) => item.name).join('、'))}
                      </span>
                      <span className="s2-dse-stale-actions">
                        {!draft.lock && (
                          <button
                            type="button"
                            className="s2-link"
                            data-testid="dse-stale-regenerate"
                            disabled={aiLoading}
                            onClick={() => void doAiFill()}
                          >
                            {aiLoading
                              ? t('domain.dse.ai.filling')
                              : t('domain.dse.snapshot.regenerate')}
                          </button>
                        )}
                        <button
                          type="button"
                          className="s2-link"
                          data-testid="dse-stale-ack"
                          onClick={acknowledgeLatestModelSnapshots}
                        >
                          {draft.lock ? t('domain.dse.snapshot.ack') : t('domain.dse.snapshot.ignore')}
                        </button>
                      </span>
                    </div>
                  )}
                  <div className="s2-dse-desc-head">
                    <label className="s2-field-label" htmlFor="dse-description">{t('domain.dse.field.description')}</label>
                    <span className="s2-dse-desc-actions">
                      <button
                        type="button"
                        className="s2-link"
                        aria-pressed={draft.lock}
                        data-testid="dse-lock"
                        disabled={!editable}
                        onClick={() => setDraft({ ...draft, lock: !draft.lock })}
                      >
                        {draft.lock ? t('domain.dse.lock.unlock') : t('domain.dse.lock.lock')}
                      </button>
                      <span className="s2-hint">|</span>
                      <button
                        type="button"
                        className="s2-link"
                        data-testid="dse-ai-fill"
                        disabled={!editable || aiLoading || draft.lock || !draft.name.trim()}
                        onClick={() => void doAiFill()}
                      >
                        {aiLoading ? t('domain.dse.ai.filling') : t('domain.dse.ai.fill')}
                      </button>
                    </span>
                  </div>
                  {draft.lock && <p className="s2-hint">{t('domain.dse.lock.hint')}</p>}
                  <textarea
                    id="dse-description"
                    className="s2-input s2-dse-desc"
                    rows={6}
                    data-testid="dse-description"
                    disabled={!editable}
                    value={draft.description}
                    onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="s2-dse-sec">
              <div className="s2-dse-sec-head">
                <span className="s2-dse-sec-num" aria-hidden="true">1</span>
                <span className="s2-dse-sec-title">{t('domain.dse.sec.models')}</span>
                <span className="s2-hint">{t('domain.dse.fields.hint')}</span>
              </div>
              <div className="s2-dse-models-box">
                {draft.configs.length > 0 ? (
                  <div className="s2-dse-chips" data-testid="dse-models">
                    {draft.configs.map((config) => (
                      <button
                        key={config.id}
                        type="button"
                        className={`s2-dse-model-chip${config.id === modelId ? ' s2-selected' : ''}`}
                        onClick={() => setModelId(config.id)}
                      >
                        
                        <span>{modelName(config.id)}</span>
                        <span className="s2-badge s2-badge-muted">
                          {config.dimensions.length + config.metrics.length}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="s2-hint" data-testid="dse-models">{t('domain.dse.models.empty')}</div>
                )}
                {models.length === 0 ? (
                  <p className="s2-hint">{t('domain.dse.fields.noModel')}</p>
                ) : (
                  <div className="s2-dse-model-picker">
                    <label className="s2-hint" htmlFor="dse-model-select">{t('domain.dse.fields.model')}</label>
                    <select
                      id="dse-model-select"
                      className="s2-input"
                      aria-label={t('domain.dse.fields.model')}
                      data-testid="dse-model-select"
                      disabled={!editable}
                      value={modelId ?? ''}
                      onChange={(event) => setModelId(Number(event.target.value))}
                    >
                      {models.map((model) => (
                        <option key={model.id} value={model.id}>{model.name || `#${model.id}`}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {models.length > 0 && (
              <div className="s2-dse-sec">
                <div className="s2-dse-sec-head s2-dse-sec-head-between">
                  <div className="s2-dse-sec-head-left">
                    <span className="s2-dse-sec-num" aria-hidden="true">2</span>
                    <span className="s2-dse-sec-title">{t('domain.dse.sec.fields')}</span>
                  </div>
                  <input
                    className="s2-input s2-qa-search"
                    type="search"
                    placeholder={t('domain.dse.fields.search')}
                    aria-label={t('domain.dse.fields.search')}
                    data-testid="dse-field-search"
                    value={fieldSearch}
                    onChange={(event) => setFieldSearch(event.target.value)}
                  />
                </div>

                <div className="s2-dse-pool-box">
                  <div className="s2-dse-field-pool" data-testid="dse-field-list">
                    <p className="s2-dse-group-title">{t('domain.dse.fields.dimensions')}</p>
                    {visibleDims.length === 0 ? (
                      <p className="s2-hint">{t('domain.dse.fields.empty')}</p>
                    ) : (
                      <div className="s2-dse-pool-grid">
                        {visibleDims.map((item) => {
                          const dimId = item.id;
                          if (dimId == null) {
                            return null;
                          }
                          const isChecked = checked('dimensions', dimId);
                          return (
                            <label
                              key={`d${dimId}`}
                              className={`s2-dse-field-card${isChecked ? ' s2-dse-field-card-on' : ''}`}
                            >
                              <input
                                type="checkbox"
                                data-testid={`dse-field-check-dimension-${dimId}`}
                                disabled={!editable}
                                checked={isChecked}
                                onChange={(event) => {
                                  if (modelId != null) {
                                    onToggleField('dimensions', modelId, dimId, event.target.checked);
                                  }
                                }}
                              />
                              <span className="s2-dse-field-card-body">
                                <span className="s2-dse-field-card-name">{item.name || `#${dimId}`}</span>
                                {item.bizName && <span className="s2-mono s2-dse-field-card-biz">{item.bizName}</span>}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    <p className="s2-dse-group-title">{t('domain.dse.fields.metrics')}</p>
                    {visibleMetrics.length === 0 ? (
                      <p className="s2-hint">{t('domain.dse.fields.empty')}</p>
                    ) : (
                      <div className="s2-dse-pool-grid">
                        {visibleMetrics.map((item) => {
                          const metricId = item.id;
                          if (metricId == null) {
                            return null;
                          }
                          const isChecked = checked('metrics', metricId);
                          return (
                            <label
                              key={`m${metricId}`}
                              className={`s2-dse-field-card${isChecked ? ' s2-dse-field-card-on' : ''}`}
                            >
                              <input
                                type="checkbox"
                                data-testid={`dse-field-check-metric-${metricId}`}
                                disabled={!editable}
                                checked={isChecked}
                                onChange={(event) => {
                                  if (modelId != null) {
                                    onToggleField('metrics', modelId, metricId, event.target.checked);
                                  }
                                }}
                              />
                              <span className="s2-dse-field-card-body">
                                <span className="s2-dse-field-card-name">{item.name || `#${metricId}`}</span>
                                {item.bizName && <span className="s2-mono s2-dse-field-card-biz">{item.bizName}</span>}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="s2-dse-selected-box" data-testid="dse-selected-list">
                    <p className="s2-dse-group-title">
                      {t('domain.dse.fields.selected')}
                      {selectedDimIds.length + selectedMetricIds.length > 0 && (
                        <span className="s2-badge s2-badge-primary">
                          {selectedDimIds.length + selectedMetricIds.length}
                        </span>
                      )}
                    </p>
                    {draft.configs.length === 0 && <p className="s2-hint">{t('domain.dse.fields.selectedEmpty')}</p>}
                    {draft.configs.map((config) => (
                      <div key={config.id} className="s2-dse-selected-group">
                        <span className="s2-badge s2-badge-muted">{modelName(config.id)}</span>
                        {config.dimensions.map((id) => (
                          <span key={`d${id}`} className="s2-dse-chip">
                            {fieldName.get(`${config.id}:${id}`) || `#${id}`}
                            {editable && (
                              <button
                                type="button"
                                className="s2-dse-chip-remove"
                                aria-label={`${t('domain.dse.fields.remove')} #${id}`}
                                data-testid={`dse-selected-remove-dimension-${id}`}
                                onClick={() => onToggleField('dimensions', config.id, id, false)}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                        {config.metrics.map((id) => (
                          <span key={`m${id}`} className="s2-dse-chip">
                            {fieldName.get(`${config.id}:${id}`) || `#${id}`}
                            {editable && (
                              <button
                                type="button"
                                className="s2-dse-chip-remove"
                                aria-label={`${t('domain.dse.fields.remove')} #${id}`}
                                data-testid={`dse-selected-remove-metric-${id}`}
                                onClick={() => onToggleField('metrics', config.id, id, false)}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {mode === 'edit' && (
              <p className="s2-dse-meta" data-testid="dse-meta">
                {t('domain.dse.meta.creator').replace('{name}', detailQuery.data?.createdBy ?? '-')}
                {' · '}
                {t('domain.dse.meta.updated').replace('{time}', formatUpdatedAt(detailQuery.data?.updatedAt))}
              </p>
            )}
          </section>
        </div>
      )}

      {unsaved.blockerNode}

      {(pendingNav || unsaved.blocked) && (
        <Modal
          open
          onClose={() => {
            setPendingNav(null);
            unsaved.stay();
          }}
          ariaLabel={t('domain.dse.leave.title')}
          testId="dse-leave-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('domain.dse.leave.title')}</p>
            <p className="s2-json-hint">{t('domain.dse.leave.body')}</p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn"
                data-testid="dse-leave-discard"
                onClick={() => {
                  const next = pendingNav;
                  const viaBlocker = unsaved.blocked;
                  setPendingNav(null);
                  unsaved.bypass();
                  if (mode === 'edit' && detailQuery.data) {
                    setDraft(editorDraftFromRow(detailQuery.data));
                  }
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
                data-testid="dse-leave-stay"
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
export default DatasetEditorPage;
