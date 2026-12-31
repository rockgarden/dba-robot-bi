// 语义建模·指标编辑整页(切片 p4b-2;/model/metric/:domainId/:modelId/:metricId,段='new' 为新建——
// P4a-2 datasetIdRaw==='new' 同款先例)。legacy 真源:MetricInfoCreateForm 整页版(1022 行,唯一活路径)
// +DimensionAndMetricRelationModal(下钻模态:编辑态直落 updateMetric,新建态随表单)。
// 单卡两节(基本信息/表达式)页内切换同挂共享草稿;三清单勾选源:modelDetail.measures(复用 model
// 域 getModel 缓存)/getMetricsToCreateNewMetric/modelDetail.fields;expr 为 textarea(legacy
// SqlEditor,P4b-1 结论 SQL 场景 textarea 非 CM6)。AI 别名/口径=真 LLM 能力,ext.manualAlias/
// manualDescription 锁定不覆盖(P4a-2 同款)。提交态手写禁 useMutation。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNMetric } from '../../shared/i18n/zh-CN-metric';
import { Modal } from '../../shared/ui/modal';
import { useUnsavedGuard } from '../../shared/ui/use-unsaved-guard';
import { reportAction } from '../telemetry/telemetry';
import { getModel } from '../model/api';
import { getDomainList, queryDimensionList } from '../domain/api';
import {
  createMetric,
  getDrillDownDimension,
  getMetric,
  getMetricsToCreateNewMetric,
  mockMetricAlias,
  mockMetricDescription,
  updateMetric,
} from './api';
import type {
  DrillDownDimensionItem,
  FieldDefineParamsItem,
  MeasureItem,
  MetricDefineParamsItem,
  MetricRow,
} from './api';
import {
  DEFINE_TYPES,
  SENSITIVE_LEVELS,
  buildMetricAliasBody,
  buildMetricDescBody,
  buildMetricSaveBody,
  dirtySnapshot,
  draftFromRow,
  emptyDraft,
  topdownSort,
  validateMetricDraft,
} from './metric-form-logic';
import type { MetricDraft } from './metric-form-logic';

// 指标域字典懒注册(i18n 第六刀;registerMessages 合并语义幂等)。
registerMessages(zhCNMetric);

/** AI 锁键(legacy constant.ts MANUAL_CORRECTION_KEYS;ext 内真值即锁定)。 */
const LOCK_KEYS = { description: 'manualDescription', alias: 'manualAlias' } as const;

type EditorErrors = { field: 'name' | 'bizName' | 'expr' | 'items'; message: string } | null;

export function MetricEditorPage() {
  const params = useParams<'domainId' | 'modelId' | 'metricId'>();
  const location = useLocation();
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const domainIdRaw = params.domainId;
  const modelIdRaw = params.modelId;
  const metricIdRaw = params.metricId ?? 'new';
  const mode: 'create' | 'edit' = metricIdRaw === 'new' ? 'create' : 'edit';
  const validDomainId = domainIdRaw && Number.isFinite(Number(domainIdRaw)) ? Number(domainIdRaw) : undefined;
  const validModelId = modelIdRaw && Number.isFinite(Number(modelIdRaw)) ? Number(modelIdRaw) : undefined;
  const metricId = mode === 'edit' && Number.isFinite(Number(metricIdRaw)) ? Number(metricIdRaw) : undefined;

  // ---- hydrate(编辑态:详情+下钻两接口,legacy initData+queryDrillDownDimension)----
  const detailQuery = useQuery({
    queryKey: ['metric', 'detail', metricId],
    queryFn: () => getMetric(metricId as number),
    enabled: mode === 'edit' && metricId != null,
  });
  const drillQuery = useQuery({
    queryKey: ['metric', 'drillDown', metricId],
    queryFn: () => getDrillDownDimension(metricId as number),
    enabled: mode === 'edit' && metricId != null,
  });

  const [draft, setDraft] = useState<MetricDraft | null>(null);
  const [baseRow, setBaseRow] = useState<MetricRow | null>(null);
  const [baseSnapshot, setBaseSnapshot] = useState('');

  // 路由参数切换时重置草稿，避免残留上一指标状态
  useEffect(() => {
    setDraft(null);
    setBaseRow(null);
    setBaseSnapshot('');
    setErrors(null);
  }, [metricIdRaw]);

  // 别名深链兜底(P5-1 /model/metric/edit/:metricId、/metric/detail/edit/:metricId 无 domainId/
  // modelId 段):getMetric 详情行自带 domainId/modelId,legacy Edit.tsx:86-87 metircData?.modelId
  // || modelId 语义——params 缺失时以基线行归位。
  const effectiveModelId =
    validModelId ??
    (baseRow?.modelId != null && Number.isFinite(Number(baseRow.modelId))
      ? Number(baseRow.modelId)
      : undefined);
  const effectiveDomainId =
    validDomainId ??
    (baseRow?.domainId != null && Number.isFinite(Number(baseRow.domainId))
      ? Number(baseRow.domainId)
      : undefined);

  useEffect(() => {
    if (mode === 'create') {
      const fresh = emptyDraft();
      setDraft(fresh);
      setBaseRow(null);
      setBaseSnapshot(dirtySnapshot(fresh));
      return;
    }
    // 编辑态等详情+下钻两查询 settle 再建草稿:detail 先到不等 drill 会把下钻清单建空,
    // 后续保存体/下钻模态全丢基线(e2e 实测缺陷,真机两请求并发同险)
    if (
      mode === 'edit' &&
      detailQuery.data &&
      !draft &&
      (drillQuery.isSuccess || drillQuery.isError)
    ) {
      const row = detailQuery.data;
      const next = draftFromRow(row, drillQuery.data ?? []);
      setBaseRow(row);
      setDraft(next);
      setBaseSnapshot(dirtySnapshot(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, detailQuery.data, drillQuery.data, drillQuery.isSuccess, drillQuery.isError]);

  const dirty = draft != null && dirtySnapshot(draft) !== baseSnapshot;
  const unsaved = useUnsavedGuard(dirty);

  // ---- 清单源(modelDetail 复用 model 域缓存;measures 后端返回但 model api 类型未列,Record 兜底)----
  const modelQuery = useQuery({
    queryKey: ['model', 'detail', effectiveModelId],
    queryFn: () => getModel(effectiveModelId as number),
    enabled: effectiveModelId != null,
  });
  const modelDetail = modelQuery.data?.modelDetail;
  const measureList = useMemo(
    () => (Array.isArray(modelDetail?.measures) ? (modelDetail?.measures as MeasureItem[]) : []),
    [modelDetail],
  );
  const fieldList = useMemo(
    () =>
      (modelDetail?.fields ?? []).map(
        (field): FieldDefineParamsItem => ({
          fieldName: field.fieldName,
          dataType: field.dataType || '',
        }),
      ),
    [modelDetail],
  );
  const deriveMetricsQuery = useQuery({
    queryKey: ['metric', 'createNewList', effectiveModelId],
    queryFn: () => getMetricsToCreateNewMetric(effectiveModelId as number),
    enabled: effectiveModelId != null,
  });
  const deriveMetricList = useMemo(
    () => (deriveMetricsQuery.data ?? []) as MetricDefineParamsItem[],
    [deriveMetricsQuery.data],
  );
  // 下钻维度源(复用 domain 域 queryDimensionList)
  const dimensionQuery = useQuery({
    queryKey: ['dimension', 'list', effectiveModelId],
    queryFn: () => queryDimensionList(effectiveModelId as number),
    enabled: effectiveModelId != null,
  });
  const dimensionOptions = dimensionQuery.data?.list ?? [];

  // 门控：优先采用指标详情 hasAdminRes，缺省时回退到所属主题域 hasEditPermission
  const domainQuery = useQuery({
    queryKey: ['domain', 'list'],
    queryFn: getDomainList,
    enabled: effectiveDomainId != null,
    staleTime: 30_000,
  });
  const domainRow = domainQuery.data?.find((item) => item.id === effectiveDomainId);
  const editable =
    mode === 'edit' && baseRow?.hasAdminRes !== undefined
      ? Boolean(baseRow.hasAdminRes)
      : domainRow?.hasEditPermission !== false;

  // ---- 离开守卫(dataset-editor 先例:页内导航 guarded 挂起+modal 丢弃/留下)----
  const [pendingNav, setPendingNav] = useState<(() => void) | null>(null);
  const [activeSection, setActiveSection] = useState<'basic' | 'expr'>('basic');
  const fromExploreEdit = location.pathname.startsWith('/metric/detail/edit/');
  const backToList = () => {
    if (fromExploreEdit && metricId != null) {
      navigate(`/metric/detail/${metricId}`);
      return;
    }
    navigate(`/model/model/${effectiveDomainId ?? ''}/${effectiveModelId ?? ''}?tab=metric`);
  };
  const guarded = (next: () => void) => {
    if (dirty) {
      setPendingNav(() => next);
      return;
    }
    next();
  };

  // ---- 保存(恰键+两步校验+invalidate+回列表,legacy toModelList)----
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<EditorErrors>(null);

  const doSave = async () => {
    if (!draft || submitting || effectiveModelId == null || !editable) {
      return;
    }
    const invalid = validateMetricDraft(draft);
    setErrors(invalid);
    if (invalid) {
      message.error(invalid.message);
      return;
    }
    setSubmitting(true);
    try {
      const body = buildMetricSaveBody({
        draft,
        baseRow: mode === 'edit' ? baseRow : null,
        modelId: effectiveModelId,
        metricId,
      });
      if (mode === 'edit') {
        await updateMetric(body);
      } else {
        await createMetric(body);
      }
      reportAction('metric.save', 'success');
      message.success(t('metric.save.success'));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['metric', 'list'] }),
        queryClient.invalidateQueries({ queryKey: ['metric', 'market'] }),
        ...(metricId != null
          ? [
              queryClient.invalidateQueries({ queryKey: ['metric', 'detail', metricId] }),
              queryClient.invalidateQueries({ queryKey: ['metric', 'drillDown', metricId] }),
            ]
          : []),
      ]);
      unsaved.bypass();
      backToList();
    } catch {
      reportAction('metric.save', 'fail');
      message.error(t('metric.save.fail'));
    } finally {
      setSubmitting(false);
    }
  };

  // ---- AI(真 LLM 能力;锁守卫 ext.manualAlias/manualDescription 真值不覆盖)----
  const [aliasLoading, setAliasLoading] = useState(false);
  const [descLoading, setDescLoading] = useState(false);
  const ext = (baseRow?.ext as Record<string, unknown> | undefined) || {};
  const aliasLocked = Boolean(ext[LOCK_KEYS.alias]);
  const descLocked = Boolean(ext[LOCK_KEYS.description]);

  const doAlias = async () => {
    if (!draft || !baseRow || aliasLoading || aliasLocked) {
      return;
    }
    setAliasLoading(true);
    try {
      const alias = await mockMetricAlias(buildMetricAliasBody(baseRow));
      if (typeof alias === 'string' && alias.trim()) {
        setDraft({ ...draft, aliasText: alias });
      }
      reportAction('metric.ai.alias', 'success');
      message.success(t('metric.ai.alias.success'));
    } catch {
      reportAction('metric.ai.alias', 'fail');
      message.error(t('metric.ai.fail'));
    } finally {
      setAliasLoading(false);
    }
  };

  const doDesc = async () => {
    if (!draft || descLoading || descLocked) {
      return;
    }
    if (!draft.name.trim()) {
      message.warning(t('metric.ai.desc.requireName'));
      return;
    }
    setDescLoading(true);
    try {
      // 新建态 baseRow 为 null,buildMetricDescBody 内基线 spread 走空对象(legacy metricItem 空同形态)
      const desc = await mockMetricDescription(
        buildMetricDescBody({ draft, baseRow: baseRow || ({} as MetricRow), modelId: effectiveModelId as number }),
      );
      if (typeof desc === 'string' && desc.trim()) {
        setDraft({ ...draft, description: desc });
      }
      reportAction('metric.ai.desc', 'success');
      message.success(t('metric.ai.desc.success'));
    } catch {
      reportAction('metric.ai.desc', 'fail');
      message.error(t('metric.ai.fail'));
    } finally {
      setDescLoading(false);
    }
  };

  // ---- 表达式三组勾选/清单(已选置顶排序)----
  const setExprState = (patch: Partial<MetricDraft['exprState']>) => {
    if (draft) {
      setDraft({ ...draft, exprState: { ...draft.exprState, ...patch } });
    }
  };

  const activeGroup = draft?.exprState[draft.metricDefineType];

  const toggleMeasure = (bizName: string, checked: boolean, full?: MeasureItem) => {
    if (!draft) {
      return;
    }
    const current = draft.exprState.MEASURE;
    // 勾选合并清单整行;重复勾选(取消再勾)保留草稿里已编辑的 constraint(legacy getTableData 合并语义)
    const measures = checked
      ? [
          ...current.measures.filter((item) => item.bizName !== bizName),
          { ...(full || { bizName }), ...(current.measures.find((item) => item.bizName === bizName)?.constraint ? { constraint: current.measures.find((item) => item.bizName === bizName)?.constraint } : {}) },
        ]
      : current.measures.filter((item) => item.bizName !== bizName);
    setExprState({ MEASURE: { ...current, measures } });
  };

  const setMeasureConstraint = (bizName: string, constraint: string) => {
    if (!draft) {
      return;
    }
    const current = draft.exprState.MEASURE;
    const measures = current.measures.map((item) =>
      item.bizName === bizName ? { ...item, constraint } : item,
    );
    setExprState({ MEASURE: { ...current, measures } });
  };

  const toggleMetric = (item: MetricDefineParamsItem, checked: boolean) => {
    if (!draft) {
      return;
    }
    const current = draft.exprState.METRIC;
    const metrics = checked
      ? [...current.metrics, { bizName: item.bizName, id: item.id }]
      : current.metrics.filter((existing) => existing.bizName !== item.bizName);
    setExprState({ METRIC: { ...current, metrics } });
  };

  const toggleField = (fieldName: string, checked: boolean) => {
    if (!draft) {
      return;
    }
    const current = draft.exprState.FIELD;
    const fields = checked
      ? [...current.fields, { fieldName }]
      : current.fields.filter((item) => item.fieldName !== fieldName);
    setExprState({ FIELD: { ...current, fields } });
  };

  // ---- 下钻模态(编辑态直落 updateMetric;新建态随表单)----
  const [drillModalOpen, setDrillModalOpen] = useState(false);
  const [drillDraft, setDrillDraft] = useState<DrillDownDimensionItem[]>([]);
  const [drillSaving, setDrillSaving] = useState(false);

  const openDrillModal = () => {
    if (!draft) {
      return;
    }
    setDrillDraft(draft.drillDownDimensions);
    setDrillModalOpen(true);
  };

  const toggleDrill = (dimensionId: number, checked: boolean) => {
    setDrillDraft((prev) =>
      checked
        ? [...prev, { dimensionId }]
        : prev.filter((item) => item.dimensionId !== dimensionId),
    );
  };

  const confirmDrill = async () => {
    if (!draft || !editable) {
      return;
    }
    if (mode === 'create') {
      setDraft({ ...draft, drillDownDimensions: drillDraft });
      setDrillModalOpen(false);
      return;
    }
    // 编辑态直落(legacy DimensionAndMetricRelationModal saveMetric=updateMetric 整行 spread)
    if (drillSaving || !baseRow) {
      return;
    }
    setDrillSaving(true);
    try {
      await updateMetric({
        ...baseRow,
        relateDimension: {
          ...((baseRow.relateDimension as Record<string, unknown> | undefined) || {}),
          drillDownDimensions: drillDraft,
        },
      });
      reportAction('metric.drill.save', 'success');
      message.success(t('metric.drill.success'));
      setDraft({ ...draft, drillDownDimensions: drillDraft });
      setBaseRow({ ...baseRow, relateDimension: { ...(baseRow.relateDimension || {}), drillDownDimensions: drillDraft } });
      setDrillModalOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['metric', 'list'] }),
        queryClient.invalidateQueries({ queryKey: ['metric', 'market'] }),
        queryClient.invalidateQueries({ queryKey: ['metric', 'detail', metricId] }),
        queryClient.invalidateQueries({ queryKey: ['metric', 'drillDown', metricId] }),
      ]);
    } catch {
      reportAction('metric.drill.save', 'fail');
      message.error(t('metric.drill.fail'));
    } finally {
      setDrillSaving(false);
    }
  };

  // ---- 渲染 ----
  if (
    mode === 'edit' &&
    (detailQuery.isLoading || drillQuery.isLoading || (!draft && !detailQuery.isError))
  ) {
    return (
      <div className="s2-db-page" data-testid="metric-editor-page">
        <p className="s2-empty">{t('common.loading')}</p>
      </div>
    );
  }
  if (mode === 'edit' && detailQuery.isError) {
    return (
      <div className="s2-db-page" data-testid="metric-editor-page">
        <p className="s2-empty">{t('metric.load.error')}</p>
      </div>
    );
  }
  if (!draft || effectiveModelId == null) {
    return (
      <div className="s2-db-page" data-testid="metric-editor-page">
        <p className="s2-empty">{t('metric.load.error')}</p>
      </div>
    );
  }

  const sensCls =
    draft.sensitiveLevel === 2
      ? 's2-badge s2-badge-error'
      : draft.sensitiveLevel === 1
        ? 's2-badge s2-badge-warning'
        : 's2-badge s2-badge-muted';

  return (
    <div className="s2-db-page s2-wide-page s2-dse-stack" data-testid="metric-editor-page">
      <header className="s2-card s2-dse-head">
        <div className="s2-dse-head-left">
          <button
            type="button"
            className="s2-btn s2-btn-secondary s2-dse-back-btn"
            aria-label={t('metric.editor.back')}
            data-testid="metric-editor-back"
            onClick={() => guarded(backToList)}
          >
            ←
          </button>
          <span className="s2-db-title" data-testid="metric-editor-title">
            {mode === 'create' ? t('metric.editor.title.create') : t('metric.editor.title.edit')}
          </span>
          <span className="s2-badge s2-badge-primary">
            {t(`metric.define.${draft.metricDefineType.toLowerCase()}` as 'metric.define.measure')}
          </span>
          <span className={sensCls}>
            {t(`metric.sensitive.${draft.sensitiveLevel}` as 'metric.sensitive.0')}
          </span>
          {dirty && <span className="s2-badge s2-badge-warning">{t('metric.editor.dirty')}</span>}
        </div>
        <span className="s2-dse-head-actions">
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="metric-editor-cancel"
            disabled={submitting}
            onClick={() => guarded(backToList)}
          >
            {t('database.action.cancel')}
          </button>
          {editable && (
            <button
              type="button"
              className="s2-btn"
              data-testid="metric-editor-save"
              disabled={submitting || !dirty}
              onClick={() => void doSave()}
            >
              {submitting ? t('metric.editor.saving') : t('metric.editor.save')}
            </button>
          )}
        </span>
      </header>

      <div className="s2-ed-layout">
        <aside className="s2-ed-sider">
          <nav className="s2-card s2-ed-nav" role="tablist" data-testid="metric-editor-tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'basic'}
              className={`s2-ed-nav-btn${activeSection === 'basic' ? ' s2-ed-nav-active' : ''}`}
              data-testid="metric-editor-tab-basic"
              onClick={() => setActiveSection('basic')}
            >
              {t('metric.editor.tab.basic')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'expr'}
              className={`s2-ed-nav-btn${activeSection === 'expr' ? ' s2-ed-nav-active' : ''}`}
              data-testid="metric-editor-tab-expr"
              onClick={() => setActiveSection('expr')}
            >
              {t('metric.editor.tab.expr')}
            </button>
          </nav>
          <section className="s2-card s2-ed-guide">
            <div className="s2-ed-guide-title">{t('metric.editor.guide.title')}</div>
            <p className="s2-hint s2-ed-guide-text">{t('metric.editor.guide.body')}</p>
          </section>
        </aside>

        <div className="s2-card s2-ed-main">
          {/* 基本信息(同挂 display 切换共享草稿) */}
          <div className="s2-ed-form-grid" style={{ display: activeSection === 'basic' ? '' : 'none' }}>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="metric-editor-name">{t('metric.editor.name')}</label>
              <input
                id="metric-editor-name"
                className="s2-input"
                data-testid="metric-editor-name"
                disabled={!editable}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
              {errors?.field === 'name' && <p className="s2-field-error">{errors.message}</p>}
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="metric-editor-bizname">{t('metric.editor.bizName')}</label>
              <input
                id="metric-editor-bizname"
                className={`s2-input s2-mono${mode === 'edit' ? ' s2-input-readonly' : ''}`}
                data-testid="metric-editor-bizname"
                disabled={mode === 'edit' || !editable}
                value={draft.bizName}
                onChange={(event) => setDraft({ ...draft, bizName: event.target.value })}
              />
              {mode === 'edit' && <p className="s2-hint">{t('metric.editor.bizName.hint')}</p>}
              {errors?.field === 'bizName' && <p className="s2-field-error">{errors.message}</p>}
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="metric-editor-alias">{t('metric.editor.alias')}</label>
              <div className="s2-field-row">
                <input
                  id="metric-editor-alias"
                  className="s2-input"
                  data-testid="metric-editor-alias"
                  placeholder={t('metric.editor.alias.placeholder')}
                  disabled={!editable}
                  value={draft.aliasText}
                  onChange={(event) => setDraft({ ...draft, aliasText: event.target.value })}
                />
                {mode === 'edit' && editable && (
                  <button
                    type="button"
                    className="s2-btn s2-btn-secondary"
                    data-testid="metric-editor-ai-alias"
                    disabled={aliasLoading || aliasLocked}
                    onClick={() => void doAlias()}
                  >
                    {aliasLoading ? t('metric.ai.loading') : t('metric.ai.alias')}
                  </button>
                )}
              </div>
              {aliasLocked && <p className="s2-hint">{t('metric.ai.alias.locked')}</p>}
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="metric-editor-sensitive">{t('metric.editor.sensitive')}</label>
              <select
                id="metric-editor-sensitive"
                className="s2-input"
                data-testid="metric-editor-sensitive"
                disabled={!editable}
                value={draft.sensitiveLevel}
                onChange={(event) => setDraft({ ...draft, sensitiveLevel: Number(event.target.value) })}
              >
                {SENSITIVE_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {t(`metric.sensitive.${level}` as 'metric.sensitive.0')}
                  </option>
                ))}
              </select>
            </div>
            <div className="s2-field s2-ed-form-full">
              <label className="s2-field-label" htmlFor="metric-editor-classifications">{t('metric.editor.classifications')}</label>
              <input
                id="metric-editor-classifications"
                className="s2-input"
                data-testid="metric-editor-classifications"
                placeholder={t('metric.editor.classifications.placeholder')}
                disabled={!editable}
                value={draft.classificationsText}
                onChange={(event) => setDraft({ ...draft, classificationsText: event.target.value })}
              />
            </div>
            <div className="s2-field s2-ed-form-full">
              <label className="s2-field-label" htmlFor="metric-editor-description">{t('metric.editor.description')}</label>
              <textarea
                id="metric-editor-description"
                className="s2-input s2-textarea"
                data-testid="metric-editor-description"
                rows={3}
                disabled={!editable}
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              />
              {editable && (
                <div className="s2-field-row s2-field-row-end">
                  <button
                    type="button"
                    className="s2-btn s2-btn-secondary"
                    data-testid="metric-editor-ai-desc"
                    disabled={descLoading || descLocked}
                    onClick={() => void doDesc()}
                  >
                    {descLoading ? t('metric.ai.loading') : t('metric.ai.desc')}
                  </button>
                </div>
              )}
              {descLocked && <p className="s2-hint">{t('metric.ai.desc.locked')}</p>}
            </div>
          </div>

          {/* 表达式定义(同挂共享草稿) */}
          <div style={{ display: activeSection === 'expr' ? '' : 'none' }}>
            <div className="s2-field">
              <span className="s2-field-label">{t('metric.editor.defineType')}</span>
              <div className="s2-view-toggle" role="radiogroup" data-testid="metric-editor-define-type">
                {DEFINE_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`s2-btn s2-btn-secondary${draft.metricDefineType === type ? ' s2-view-btn-active' : ''}`}
                    data-testid={`metric-editor-define-${type.toLowerCase()}`}
                    aria-pressed={draft.metricDefineType === type}
                    disabled={!editable}
                    onClick={() => setDraft({ ...draft, metricDefineType: type })}
                  >
                    {t(`metric.define.${type.toLowerCase()}` as 'metric.define.measure')}
                  </button>
                ))}
              </div>
            </div>

            {/* MEASURE:勾选+每行 constraint;METRIC:恰 {bizName,id};FIELD:恰 {fieldName} */}
            {draft.metricDefineType === 'MEASURE' && (
              <MeasureTable
                list={topdownSort(
                  measureList.map((item) => ({ ...item })),
                  (activeGroup as { measures: MeasureItem[] } | undefined)?.measures.map((item) => item.bizName || '') ?? [],
                  (item) => item.bizName || '',
                )}
                selected={draft.exprState.MEASURE.measures}
                disabled={!editable}
                onToggle={toggleMeasure}
                onConstraint={setMeasureConstraint}
              />
            )}
            {draft.metricDefineType === 'METRIC' && (
              <DeriveMetricTable
                list={topdownSort(
                  deriveMetricList.map((item) => ({ ...item, bizName: item.bizName || '' })),
                  draft.exprState.METRIC.metrics.map((item) => item.bizName || ''),
                  (item) => item.bizName || '',
                )}
                selected={draft.exprState.METRIC.metrics}
                disabled={!editable}
                onToggle={toggleMetric}
              />
            )}
            {draft.metricDefineType === 'FIELD' && (
              <FieldTable
                list={topdownSort(
                  fieldList,
                  draft.exprState.FIELD.fields.map((item) => item.fieldName),
                  (item) => item.fieldName,
                )}
                selected={draft.exprState.FIELD.fields}
                disabled={!editable}
                onToggle={toggleField}
              />
            )}

            <div className="s2-field">
              <label className="s2-field-label" htmlFor="metric-editor-expr">{t('metric.editor.expr')}</label>
              <textarea
                id="metric-editor-expr"
                className="s2-input s2-textarea s2-mono"
                data-testid="metric-editor-expr"
                rows={4}
                disabled={!editable}
                value={activeGroup?.expr ?? ''}
                onChange={(event) =>
                  setExprState({
                    [draft.metricDefineType]: { ...activeGroup, expr: event.target.value },
                  } as Partial<MetricDraft['exprState']>)
                }
              />
              <p className="s2-hint">{t(`metric.expr.hint.${draft.metricDefineType.toLowerCase()}` as 'metric.expr.hint.measure')}</p>
              {errors?.field === 'expr' && <p className="s2-field-error">{errors.message}</p>}
              {errors?.field === 'items' && <p className="s2-field-error">{errors.message}</p>}
            </div>

            <div className="s2-field">
              <span className="s2-field-label">{t('metric.editor.drill')}</span>
              <div className="s2-field-row">
                <span className="s2-hint" data-testid="metric-editor-drill-count">
                  {t('metric.editor.drill.count').replace('{count}', String(draft.drillDownDimensions.length))}
                </span>
                {editable && (
                  <button
                    type="button"
                    className="s2-btn s2-btn-secondary"
                    data-testid="metric-editor-drill-open"
                    onClick={openDrillModal}
                  >
                    {t('metric.editor.drill.open')}
                  </button>
                )}
              </div>
            </div>

            <div className="s2-field">
              <span className="s2-field-label">{t('metric.editor.dataFormat')}</span>
              <div className="s2-view-toggle" data-testid="metric-editor-dataformat">
                {(['', 'decimal', 'percent'] as const).map((choice) => (
                  <button
                    key={choice || 'none'}
                    type="button"
                    className={`s2-btn s2-btn-secondary${draft.dataFormatType === choice ? ' s2-view-btn-active' : ''}`}
                    data-testid={`metric-editor-format-${choice || 'none'}`}
                    aria-pressed={draft.dataFormatType === choice}
                    disabled={!editable}
                    onClick={() => setDraft({ ...draft, dataFormatType: choice })}
                  >
                    {t(`metric.format.${choice || 'none'}` as 'metric.format.none')}
                  </button>
                ))}
              </div>
              {draft.dataFormatType !== '' && (
                <div className="s2-field-row">
                  <label className="s2-hint" htmlFor="metric-editor-decimals">{t('metric.editor.decimals')}</label>
                  <input
                    id="metric-editor-decimals"
                    className="s2-input s2-input-narrow"
                    type="number"
                    min={0}
                    max={6}
                    data-testid="metric-editor-decimals"
                    disabled={!editable}
                    value={draft.decimalPlaces}
                    onChange={(event) =>
                      setDraft({ ...draft, decimalPlaces: Number(event.target.value) || 0 })
                    }
                  />
                  {draft.dataFormatType === 'percent' && (
                    <label className="s2-hint">
                      <input
                        type="checkbox"
                        data-testid="metric-editor-multiply100"
                        disabled={!editable}
                        checked={draft.needMultiply100}
                        onChange={(event) =>
                          setDraft({ ...draft, needMultiply100: event.target.checked })
                        }
                      />
                      {t('metric.editor.multiply100')}
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

        {unsaved.blockerNode}

        {(pendingNav || unsaved.blocked) && (
          <Modal
            open
            onClose={() => {
              setPendingNav(null);
              unsaved.stay();
            }}
            ariaLabel={t('metric.editor.leave.title')}
            testId="metric-leave-modal"
          >
            <div className="s2-modal-body">
              <p className="s2-sql-title">{t('metric.editor.leave.title')}</p>
              <p className="s2-json-hint">{t('metric.editor.leave.body')}</p>
              <div className="s2-editor-foot">
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="metric-leave-stay"
                  onClick={() => {
                    setPendingNav(null);
                    unsaved.stay();
                  }}
                >
                  {t('metric.editor.leave.stay')}
                </button>
                <button
                  type="button"
                  className="s2-btn s2-btn-danger"
                  data-testid="metric-leave-discard"
                  onClick={() => {
                    const next = pendingNav;
                    const viaBlocker = unsaved.blocked;
                    setPendingNav(null);
                    unsaved.bypass();
                    if (viaBlocker) {
                      unsaved.proceed();
                    } else if (next) {
                      next();
                    }
                  }}
                >
                  {t('metric.editor.leave.discard')}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {drillModalOpen && (
          <Modal
            open
            onClose={() => setDrillModalOpen(false)}
            busy={drillSaving}
            ariaLabel={t('metric.drill.title')}
            testId="metric-drill-modal"
            dialogClassName="s2-modal s2-modal-wide"
          >
            <div className="s2-modal-body">
              <p className="s2-sql-title">{t('metric.drill.title')}</p>
              {dimensionQuery.isLoading ? (
                <p className="s2-empty">{t('common.loading')}</p>
              ) : dimensionOptions.length === 0 ? (
                <p className="s2-empty">{t('metric.drill.empty')}</p>
              ) : (
                <div className="s2-check-list">
                  {dimensionOptions.map((item) => (
                    <label key={item.id} className="s2-check-row">
                      <input
                        type="checkbox"
                        data-testid={`metric-drill-dim-${item.id}`}
                        checked={drillDraft.some((drill) => drill.dimensionId === item.id)}
                        disabled={item.id == null}
                        onChange={(event) =>
                          item.id != null && toggleDrill(item.id, event.target.checked)
                        }
                      />
                      <span>{item.name || item.bizName || item.id}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="s2-editor-foot">
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="metric-drill-cancel"
                  disabled={drillSaving}
                  onClick={() => setDrillModalOpen(false)}
                >
                  {t('database.action.cancel')}
                </button>
                <button
                  type="button"
                  className="s2-btn"
                  data-testid="metric-drill-confirm"
                  disabled={drillSaving}
                  onClick={() => void confirmDrill()}
                >
                  {drillSaving ? t('metric.editor.saving') : t('database.action.confirm')}
                </button>
              </div>
            </div>
          </Modal>
        )}
      </div>
  );
}

// ---- 三清单子表(手写 s2-* 表格;勾选即草稿,constraint 仅勾选行可编辑)----

function MeasureTable(props: {
  list: MeasureItem[];
  selected: MeasureItem[];
  disabled?: boolean;
  onToggle: (bizName: string, checked: boolean, full?: MeasureItem) => void;
  onConstraint: (bizName: string, constraint: string) => void;
}) {
  const selectedMap = useMemo(
    () => new Map(props.selected.map((item) => [item.bizName || '', item])),
    [props.selected],
  );
  return (
    <table className="s2-table" data-testid="metric-measure-table">
      <thead>
        <tr>
          <th className="s2-col-check">{t('metric.col.selected')}</th>
          <th>{t('metric.col.measure')}</th>
          <th>{t('metric.col.agg')}</th>
          <th>{t('metric.col.constraint')}</th>
        </tr>
      </thead>
      <tbody>
        {props.list.map((item) => {
          const bizName = item.bizName || '';
          const checked = selectedMap.has(bizName);
          const constraint = selectedMap.get(bizName)?.constraint ?? '';
          return (
            <tr key={bizName} data-testid={`metric-measure-row-${bizName}`}>
              <td className="s2-col-check">
                <input
                  type="checkbox"
                  data-testid={`metric-measure-check-${bizName}`}
                  disabled={props.disabled}
                  checked={checked}
                  onChange={(event) => props.onToggle(bizName, event.target.checked, item)}
                />
              </td>
              <td>{item.name || bizName}</td>
              <td>{item.agg || '-'}</td>
              <td>
                <textarea
                  className="s2-input s2-textarea"
                  data-testid={`metric-measure-constraint-${bizName}`}
                  rows={1}
                  disabled={props.disabled || !checked}
                  placeholder={t('metric.editor.constraint.placeholder')}
                  value={constraint}
                  onChange={(event) => props.onConstraint(bizName, event.target.value)}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function DeriveMetricTable(props: {
  list: (MetricDefineParamsItem & { bizName: string })[];
  selected: MetricDefineParamsItem[];
  disabled?: boolean;
  onToggle: (item: MetricDefineParamsItem, checked: boolean) => void;
}) {
  const selectedSet = useMemo(
    () => new Set(props.selected.map((item) => item.bizName || '')),
    [props.selected],
  );
  return (
    <table className="s2-table" data-testid="metric-derive-table">
      <thead>
        <tr>
          <th className="s2-col-check">{t('metric.col.selected')}</th>
          <th>{t('metric.col.name')}</th>
          <th>{t('metric.col.bizName')}</th>
        </tr>
      </thead>
      <tbody>
        {props.list.map((item) => (
          <tr key={item.bizName} data-testid={`metric-derive-row-${item.bizName}`}>
            <td className="s2-col-check">
              <input
                type="checkbox"
                data-testid={`metric-derive-check-${item.bizName}`}
                disabled={props.disabled}
                checked={selectedSet.has(item.bizName)}
                onChange={(event) => props.onToggle(item, event.target.checked)}
              />
            </td>
            <td>{item.name || '-'}</td>
            <td className="s2-col-desc">{item.bizName}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FieldTable(props: {
  list: FieldDefineParamsItem[];
  selected: FieldDefineParamsItem[];
  disabled?: boolean;
  onToggle: (fieldName: string, checked: boolean) => void;
}) {
  const selectedSet = useMemo(
    () => new Set(props.selected.map((item) => item.fieldName)),
    [props.selected],
  );
  return (
    <table className="s2-table" data-testid="metric-field-table">
      <thead>
        <tr>
          <th className="s2-col-check">{t('metric.col.selected')}</th>
          <th>{t('metric.col.field')}</th>
          <th>{t('metric.col.dataType')}</th>
        </tr>
      </thead>
      <tbody>
        {props.list.map((item) => (
          <tr key={item.fieldName} data-testid={`metric-field-row-${item.fieldName}`}>
            <td className="s2-col-check">
              <input
                type="checkbox"
                data-testid={`metric-field-check-${item.fieldName}`}
                disabled={props.disabled}
                checked={selectedSet.has(item.fieldName)}
                onChange={(event) => props.onToggle(item.fieldName, event.target.checked)}
              />
            </td>
            <td className="s2-col-desc">{item.fieldName}</td>
            <td>{item.dataType || '-'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default MetricEditorPage;
