// 语义建模·维度编辑整页(切片 p4b-3;/model/dimension/:domainId/:modelId/:dimensionId,
// 纯 edit 模式——创建入口=无:legacy 列表按钮注释死代码+画布只读+mockup 无锚点,任务包签字点 2)。
// legacy 真源:Dimension/Detail.tsx(queryDetailData=queryDimension {ids:[id]})+
// components/DimensionInfoForm.tsx(整 form spread 提交+AI 双锁 ext.manualAlias/manualDescription)。
// 单卡两节(基本信息/表达式)页内切换同挂共享草稿;expr 为 textarea(legacy SqlEditor 同 metric 结论)。
// 提交态手写禁 useMutation。
import { useEffect, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNDimension } from '../../shared/i18n/zh-CN-dimension';
import { Modal } from '../../shared/ui/modal';
import { useUnsavedGuard } from '../../shared/ui/use-unsaved-guard';
import { reportAction } from '../telemetry/telemetry';
import { getDomainList } from '../domain/api';
import {
  getDimensionDetail,
  mockDimensionAlias,
  mockDimensionDescription,
  updateDimension,
} from './api';
import {
  DATE_FORMATTERS,
  DIM_TYPE_OPTIONS,
  PARTITION_TIME_FORMATTERS,
  SENSITIVE_LEVELS,
  buildDimensionAliasBody,
  buildDimensionDescBody,
  buildDimensionSaveBody,
  dirtySnapshot,
  draftFromRow,
  emptyDraft,
  isTimeLikeType,
  validateDimensionDraft,
} from './dimension-logic';
import type { DimensionDraft } from './dimension-logic';
import type { DimensionRow } from './api';

// 维度域字典懒注册(i18n 第七刀;registerMessages 合并语义幂等)。
registerMessages(zhCNDimension);

/** AI 锁键(legacy constant.ts MANUAL_CORRECTION_KEYS;ext 内真值即锁定)。 */
const LOCK_KEYS = { description: 'manualDescription', alias: 'manualAlias' } as const;

type EditorErrors = {
  field: 'name' | 'type' | 'timeFormat' | 'description' | 'expr';
  message: string;
} | null;

export function DimensionEditorPage() {
  const params = useParams<'domainId' | 'modelId' | 'dimensionId'>();
  const message = useMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const domainIdRaw = params.domainId;
  const modelIdRaw = params.modelId;
  const dimensionIdRaw = params.dimensionId;
  const validDomainId =
    domainIdRaw && Number.isFinite(Number(domainIdRaw)) ? Number(domainIdRaw) : undefined;
  const validModelId =
    modelIdRaw && Number.isFinite(Number(modelIdRaw)) ? Number(modelIdRaw) : undefined;
  const dimensionId =
    dimensionIdRaw && Number.isFinite(Number(dimensionIdRaw)) ? Number(dimensionIdRaw) : undefined;

  // ---- 门控(域行 hasEditPermission 同源——P4b-2 勘误:getModel 顶层不返回该字段)----
  const domainQuery = useQuery({
    queryKey: ['domain', 'list'],
    queryFn: getDomainList,
    enabled: validDomainId != null,
    staleTime: 30_000,
  });
  const editable = Boolean(
    domainQuery.data?.find((row) => row.id === validDomainId)?.hasEditPermission,
  );

  // ---- hydrate(编辑态单查询:详情=queryDimension {ids:[id]},legacy getDimensionList({ids}) 同端点)----
  const detailQuery = useQuery({
    queryKey: ['dimension', 'detail', dimensionId],
    queryFn: () => getDimensionDetail(dimensionId as number),
    enabled: dimensionId != null,
  });

  const [draft, setDraft] = useState<DimensionDraft | null>(null);
  const [baseRow, setBaseRow] = useState<DimensionRow | null>(null);
  const [baseSnapshot, setBaseSnapshot] = useState('');

  // 维度 ID 切换时重置草稿，避免残留上一维度状态
  useEffect(() => {
    setDraft(null);
    setBaseRow(null);
    setBaseSnapshot('');
    setErrors(null);
  }, [dimensionId]);

  useEffect(() => {
    if (draft) {
      return;
    }
    if (detailQuery.data) {
      const row = detailQuery.data;
      const next = draftFromRow(row);
      setBaseRow(row);
      setDraft(next);
      setBaseSnapshot(dirtySnapshot(next));
      return;
    }
    if (detailQuery.isError) {
      // 详情失败给空草稿占位:页面可渲染,保存被基线空挡住(下方 !baseRow 分支)
      const next = emptyDraft();
      setDraft(next);
      setBaseSnapshot(dirtySnapshot(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailQuery.data, detailQuery.isError]);

  const dirty = draft != null && dirtySnapshot(draft) !== baseSnapshot;
  const unsaved = useUnsavedGuard(dirty);

  // ---- 离开守卫(dataset-editor/metric-editor 先例)----
  const [pendingNav, setPendingNav] = useState<(() => void) | null>(null);
  const [activeSection, setActiveSection] = useState<'basic' | 'expr'>('basic');
  const backToList = () =>
    navigate(`/model/model/${validDomainId ?? ''}/${validModelId ?? ''}?tab=dimension`);
  const guarded = (next: () => void) => {
    if (dirty) {
      setPendingNav(() => next);
      return;
    }
    next();
  };

  // ---- 保存(基线 spread+invalidate+回列表页签)----
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<EditorErrors>(null);

  const doSave = async () => {
    if (!draft || !baseRow || submitting || !editable) {
      return;
    }
    const invalid = validateDimensionDraft(draft);
    setErrors(invalid);
    if (invalid) {
      message.error(invalid.message);
      return;
    }
    setSubmitting(true);
    try {
      await updateDimension(buildDimensionSaveBody({ draft, baseRow }));
      reportAction('dimension.save', 'success');
      message.success(t('dimension.save.success'));
      await queryClient.invalidateQueries({ queryKey: ['dimension', 'list'] });
      unsaved.bypass();
      backToList();
    } catch {
      reportAction('dimension.save', 'fail');
      message.error(t('dimension.save.fail'));
    } finally {
      setSubmitting(false);
    }
  };

  // ---- AI(真 LLM 能力;锁守卫 ext.manualAlias/manualDescription 真值不覆盖;仅编辑态=本页恒编辑)----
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
      const alias = await mockDimensionAlias(buildDimensionAliasBody({ draft, baseRow }));
      if (typeof alias === 'string' && alias.trim()) {
        setDraft({ ...draft, aliasText: alias });
      }
      reportAction('dimension.ai.alias', 'success');
      message.success(t('dimension.ai.alias.success'));
    } catch {
      reportAction('dimension.ai.alias', 'fail');
      message.error(t('dimension.ai.fail'));
    } finally {
      setAliasLoading(false);
    }
  };

  const doDesc = async () => {
    if (!draft || descLoading || descLocked) {
      return;
    }
    if (!draft.name.trim()) {
      message.warning(t('dimension.ai.desc.requireName'));
      return;
    }
    setDescLoading(true);
    try {
      const desc = await mockDimensionDescription(buildDimensionDescBody({ draft, baseRow }));
      if (typeof desc === 'string' && desc.trim()) {
        setDraft({ ...draft, description: desc });
      }
      reportAction('dimension.ai.desc', 'success');
      message.success(t('dimension.ai.desc.success'));
    } catch {
      reportAction('dimension.ai.desc', 'fail');
      message.error(t('dimension.ai.fail'));
    } finally {
      setDescLoading(false);
    }
  };

  if (detailQuery.isLoading || !draft) {
    return (
      <div className="s2-db-page" data-testid="dimension-editor-page">
        <p className="s2-empty">{t('common.loading')}</p>
      </div>
    );
  }
  if (detailQuery.isError || !baseRow) {
    return (
      <div className="s2-db-page" data-testid="dimension-editor-page">
        <p className="s2-empty">{t('dimension.editor.load.error')}</p>
      </div>
    );
  }

  const timeFormatters = draft.type === 'time' ? DATE_FORMATTERS : PARTITION_TIME_FORMATTERS;
  const sensCls =
    draft.sensitiveLevel === 2
      ? 's2-badge s2-badge-error'
      : draft.sensitiveLevel === 1
        ? 's2-badge s2-badge-warning'
        : 's2-badge s2-badge-muted';

  return (
    <div className="s2-db-page s2-wide-page s2-dse-stack" data-testid="dimension-editor-page">
      <header className="s2-card s2-dse-head">
        <div className="s2-dse-head-left">
          <button
            type="button"
            className="s2-btn s2-btn-secondary s2-dse-back-btn"
            aria-label={t('dimension.editor.back')}
            data-testid="dimension-editor-back"
            onClick={() => guarded(backToList)}
          >
            ←
          </button>
          <span className="s2-db-title" data-testid="dimension-editor-title">
            {t('dimension.editor.title.edit')}
          </span>
          <span className="s2-badge s2-badge-primary">
            {t(`dimension.type.${draft.type}` as 'dimension.type.categorical')}
          </span>
          <span className={sensCls}>
            {t(`dimension.sensitive.${draft.sensitiveLevel}` as 'dimension.sensitive.0')}
          </span>
          {dirty && (
            <span className="s2-badge s2-badge-warning" data-testid="dimension-editor-dirty">
              {t('dimension.editor.dirty')}
            </span>
          )}
        </div>
        <span className="s2-dse-head-actions">
          <button
            type="button"
            className="s2-btn s2-btn-secondary"
            data-testid="dimension-editor-cancel"
            disabled={submitting}
            onClick={() => guarded(backToList)}
          >
            {t('database.action.cancel')}
          </button>
          {editable && (
            <button
              type="button"
              className="s2-btn"
              data-testid="dimension-editor-save"
              disabled={submitting || !dirty}
              onClick={() => void doSave()}
            >
              {submitting ? t('dimension.editor.saving') : t('dimension.editor.save')}
            </button>
          )}
        </span>
      </header>

      <div className="s2-ed-layout">
        <aside className="s2-ed-sider">
          <nav className="s2-card s2-ed-nav" role="tablist" data-testid="dimension-editor-tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'basic'}
              className={`s2-ed-nav-btn${activeSection === 'basic' ? ' s2-ed-nav-active' : ''}`}
              data-testid="dimension-editor-tab-basic"
              onClick={() => setActiveSection('basic')}
            >
              {t('dimension.editor.tab.basic')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'expr'}
              className={`s2-ed-nav-btn${activeSection === 'expr' ? ' s2-ed-nav-active' : ''}`}
              data-testid="dimension-editor-tab-expr"
              onClick={() => setActiveSection('expr')}
            >
              {t('dimension.editor.tab.expr')}
            </button>
          </nav>
          <section className="s2-card s2-ed-guide">
            <div className="s2-ed-guide-title">{t('dimension.editor.guide.title')}</div>
            <p className="s2-hint s2-ed-guide-text">{t('dimension.editor.guide.body')}</p>
          </section>
        </aside>

        <div className="s2-card s2-ed-main">
          {/* 基本信息(同挂 display 切换共享草稿) */}
          <div className="s2-ed-form-grid" style={{ display: activeSection === 'basic' ? '' : 'none' }}>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="dimension-editor-name">{t('dimension.editor.name')}</label>
              <input
                id="dimension-editor-name"
                className="s2-input"
                data-testid="dimension-editor-name"
                disabled={!editable}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
              {errors?.field === 'name' && <p className="s2-field-error">{errors.message}</p>}
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="dimension-editor-bizname">{t('dimension.editor.bizName')}</label>
              <input
                id="dimension-editor-bizname"
                className="s2-input s2-mono s2-input-readonly"
                data-testid="dimension-editor-bizname"
                disabled
                value={draft.bizName}
                onChange={(event) => setDraft({ ...draft, bizName: event.target.value })}
              />
              <p className="s2-hint">{t('dimension.editor.bizName.hint')}</p>
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="dimension-editor-alias">{t('dimension.editor.alias')}</label>
              <div className="s2-field-row">
                <input
                  id="dimension-editor-alias"
                  className="s2-input"
                  data-testid="dimension-editor-alias"
                  placeholder={t('dimension.editor.alias.placeholder')}
                  disabled={!editable}
                  value={draft.aliasText}
                  onChange={(event) => setDraft({ ...draft, aliasText: event.target.value })}
                />
                {editable && (
                  <button
                    type="button"
                    className="s2-btn s2-btn-secondary"
                    data-testid="dimension-editor-ai-alias"
                    disabled={aliasLoading || aliasLocked}
                    onClick={() => void doAlias()}
                  >
                    {aliasLoading ? t('dimension.ai.loading') : t('dimension.ai.alias')}
                  </button>
                )}
              </div>
              {aliasLocked && <p className="s2-hint">{t('dimension.ai.alias.locked')}</p>}
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="dimension-editor-sensitive">{t('dimension.editor.sensitive')}</label>
              <select
                id="dimension-editor-sensitive"
                className="s2-input"
                data-testid="dimension-editor-sensitive"
                disabled={!editable}
                value={draft.sensitiveLevel}
                onChange={(event) => setDraft({ ...draft, sensitiveLevel: Number(event.target.value) })}
              >
                {SENSITIVE_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {t(`dimension.sensitive.${level}` as 'dimension.sensitive.0')}
                  </option>
                ))}
              </select>
            </div>
            <div className="s2-field">
              <span className="s2-field-label">{t('dimension.editor.type')}</span>
              <div className="s2-view-toggle" role="radiogroup" data-testid="dimension-editor-type">
                {DIM_TYPE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`s2-btn s2-btn-secondary${draft.type === option.value ? ' s2-view-btn-active' : ''}`}
                    data-testid={`dimension-editor-type-${option.value}`}
                    aria-pressed={draft.type === option.value}
                    disabled={!editable}
                    onClick={() => setDraft({ ...draft, type: option.value })}
                  >
                    {t(option.label as 'dimension.type.categorical')}
                  </button>
                ))}
              </div>
              <p className="s2-hint">{t('dimension.editor.type.hint')}</p>
            </div>
            {isTimeLikeType(draft.type) && (
              <div className="s2-field">
                <label className="s2-field-label" htmlFor="dimension-editor-timeformat">{t('dimension.editor.timeFormat')}</label>
                <select
                  id="dimension-editor-timeformat"
                  className="s2-input"
                  data-testid="dimension-editor-timeformat"
                  disabled={!editable}
                  value={draft.timeFormat}
                  onChange={(event) => setDraft({ ...draft, timeFormat: event.target.value })}
                >
                  <option value="">--</option>
                  {timeFormatters.map((formatter) => (
                    <option key={formatter} value={formatter}>
                      {formatter}
                    </option>
                  ))}
                </select>
                {errors?.field === 'timeFormat' && <p className="s2-field-error">{errors.message}</p>}
              </div>
            )}
            <div className="s2-field s2-ed-form-full">
              <label className="s2-field-label" htmlFor="dimension-editor-description">{t('dimension.editor.description')}</label>
              <textarea
                id="dimension-editor-description"
                className="s2-input s2-textarea"
                data-testid="dimension-editor-description"
                rows={3}
                disabled={!editable}
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              />
              <div className="s2-field-row s2-field-row-end">
                {editable && (
                  <button
                    type="button"
                    className="s2-btn s2-btn-secondary"
                    data-testid="dimension-editor-ai-desc"
                    disabled={descLoading || descLocked}
                    onClick={() => void doDesc()}
                  >
                    {descLoading ? t('dimension.ai.loading') : t('dimension.ai.desc')}
                  </button>
                )}
              </div>
              {descLocked && <p className="s2-hint">{t('dimension.ai.desc.locked')}</p>}
              {errors?.field === 'description' && <p className="s2-field-error">{errors.message}</p>}
            </div>
          </div>

          {/* 表达式(同挂共享草稿) */}
          <div style={{ display: activeSection === 'expr' ? '' : 'none' }}>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="dimension-editor-expr">{t('dimension.editor.expr')}</label>
              <textarea
                id="dimension-editor-expr"
                className="s2-input s2-textarea s2-mono"
                data-testid="dimension-editor-expr"
                rows={4}
                disabled={!editable}
                value={draft.expr}
                onChange={(event) => setDraft({ ...draft, expr: event.target.value })}
              />
              <p className="s2-hint">{t('dimension.editor.expr.hint')}</p>
              {errors?.field === 'expr' && <p className="s2-field-error">{errors.message}</p>}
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
          ariaLabel={t('dimension.editor.leave.title')}
          testId="dimension-editor-leave-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('dimension.editor.leave.title')}</p>
            <p className="s2-json-hint">{t('dimension.editor.leave.body')}</p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dimension-editor-leave-stay"
                onClick={() => {
                  setPendingNav(null);
                  unsaved.stay();
                }}
              >
                {t('dimension.editor.leave.stay')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="dimension-editor-leave-discard"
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
                {t('dimension.editor.leave.discard')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default DimensionEditorPage;
