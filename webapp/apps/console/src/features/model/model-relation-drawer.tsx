// 模型关系编辑抽屉(切片 p4b-1;legacy ModelRelationFormDrawer 契约:保存体恰键
// {id?,domainId,fromModelId,toModelId,joinType,joinConditions:[{leftField,rightField,operator}]},
// id 有无定 POST|PUT(saveModelRela 内分流);关联字段选项=两端模型详情 identifiers
// (getModelDetail().modelDetail.identifiers);operator 六算子+joinType 四选)。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNModel } from '../../shared/i18n/zh-CN-model';
import { Modal } from '../../shared/ui/modal';
import { reportAction } from '../telemetry/telemetry';
import { deleteModelRela, getModel, saveModelRela } from './api';
import type { ModelRelaRow, ModelRow } from './api';
import {
  RELA_JOIN_TYPES,
  RELA_OPERATORS,
  buildRelaBody,
  relaDraftFromRow,
} from './model-logic';

export type ModelRelationDrawerProps = {
  domainId: number;
  mode: 'create' | 'edit';
  baseline?: ModelRelaRow;
  /** 画布所在域的模型列表(两端模型下拉)。 */
  models: ModelRow[];
  onClose: () => void;
  /** inline=渲染进画布右侧 inspector，不用遮罩抽屉。 */
  inline?: boolean;
};

// 抽屉独立 chunk:模型域字典随本模块加载懒注册(幂等)。
registerMessages(zhCNModel);

type RelaDraft = {
  fromModelId: string;
  toModelId: string;
  joinType: string;
  leftField: string;
  rightField: string;
  operator: string;
};

export function ModelRelationDrawer({ domainId, mode, baseline, models, onClose, inline }: ModelRelationDrawerProps) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<RelaDraft>(() => {
    if (mode === 'edit' && baseline) {
      return {
        fromModelId: String(baseline.fromModelId ?? ''),
        toModelId: String(baseline.toModelId ?? ''),
        ...relaDraftFromRow(baseline),
      };
    }
    return { fromModelId: '', toModelId: '', joinType: 'left join', leftField: '', rightField: '', operator: '=' };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 两端模型 identifiers 字段选项(legacy 每端 getModelDetail 拉主键标识)
  const fromDetailQuery = useQuery({
    queryKey: ['model', 'detail', draft.fromModelId],
    queryFn: () => getModel(Number(draft.fromModelId)),
    enabled: draft.fromModelId !== '',
  });
  const toDetailQuery = useQuery({
    queryKey: ['model', 'detail', draft.toModelId],
    queryFn: () => getModel(Number(draft.toModelId)),
    enabled: draft.toModelId !== '',
  });
  const fromFields = useMemo(
    () => (fromDetailQuery.data?.modelDetail?.identifiers ?? []).map((item) => item.bizName ?? '').filter(Boolean),
    [fromDetailQuery.data],
  );
  const toFields = useMemo(
    () => (toDetailQuery.data?.modelDetail?.identifiers ?? []).map((item) => item.bizName ?? '').filter(Boolean),
    [toDetailQuery.data],
  );

  useEffect(() => {
    if (!confirmDelete) {
      setDeleting(false);
    }
  }, [confirmDelete]);

  const submit = async () => {
    if (saving) {
      return;
    }
    const nextErrors: Record<string, string> = {};
    if (!draft.fromModelId) {
      nextErrors.fromModelId = 'required';
    }
    if (!draft.toModelId) {
      nextErrors.toModelId = 'required';
    }
    if (!draft.leftField) {
      nextErrors.leftField = 'required';
    }
    if (!draft.rightField) {
      nextErrors.rightField = 'required';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    setSaving(true);
    try {
      await saveModelRela(
        buildRelaBody({
          id: mode === 'edit' ? baseline?.id : undefined,
          domainId,
          fromModelId: Number(draft.fromModelId),
          toModelId: Number(draft.toModelId),
          joinType: draft.joinType,
          leftField: draft.leftField,
          rightField: draft.rightField,
          operator: draft.operator,
        }),
      );
      reportAction('model.rela.save', 'success');
      message.success(t('model.rela.save.success'));
      await queryClient.invalidateQueries({ queryKey: ['model', 'relaList', domainId] });
      onClose();
    } catch (error) {
      reportAction('model.rela.save', 'fail');
      message.error(error instanceof Error ? error.message : t('model.rela.save.fail'));
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    if (mode !== 'edit' || baseline?.id == null || deleting) {
      return;
    }
    setDeleting(true);
    try {
      await deleteModelRela(baseline.id);
      reportAction('model.rela.delete', 'success');
      message.success(t('model.rela.delete.success'));
      await queryClient.invalidateQueries({ queryKey: ['model', 'relaList', domainId] });
      onClose();
    } catch {
      reportAction('model.rela.delete', 'fail');
      message.error(t('model.rela.delete.fail'));
    } finally {
      setDeleting(false);
    }
  };

  const content = (
    <>

        <div className="s2-rela-drawer-head">
          <h2 className="s2-acct-title">{mode === 'create' ? t('model.rela.title.create') : t('model.rela.title.edit')}</h2>
          <button type="button" className="s2-acct-close" aria-label={t('database.action.cancel')} disabled={saving} onClick={onClose}>×</button>
        </div>
        <div className="s2-rela-drawer-body">

        <div className="s2-field">
          <label className="s2-field-label" htmlFor="model-rela-source">{t('model.rela.source')}</label>
          <select
            id="model-rela-source"
            className="s2-input"
            data-testid="model-rela-source"
            value={draft.fromModelId}
            disabled={mode === 'edit'}
            onChange={(event) => setDraft({ ...draft, fromModelId: event.target.value, leftField: '' })}
          >
            <option value="">--</option>
            {models.map((model) => (
              <option key={model.id} value={String(model.id)}>{model.name || String(model.id)}</option>
            ))}
          </select>
        </div>

        <div className="s2-rela-arrow" aria-hidden="true">↓</div>
        <div className="s2-field">
          <label className="s2-field-label" htmlFor="model-rela-target">{t('model.rela.target')}</label>
          <select
            id="model-rela-target"
            className="s2-input"
            data-testid="model-rela-target"
            value={draft.toModelId}
            disabled={mode === 'edit'}
            onChange={(event) => setDraft({ ...draft, toModelId: event.target.value, rightField: '' })}
          >
            <option value="">--</option>
            {models.map((model) => (
              <option key={model.id} value={String(model.id)}>{model.name || String(model.id)}</option>
            ))}
          </select>
        </div>




        <div className="s2-rela-cond">
        <div className="s2-field">
          <label className="s2-field-label" htmlFor="model-rela-left">{t('model.rela.leftField')}</label>
          <select
            id="model-rela-left"
            className="s2-input"
            data-testid="model-rela-left"
            value={draft.leftField}
            onChange={(event) => setDraft({ ...draft, leftField: event.target.value })}
          >
            <option value="">{draft.fromModelId && fromFields.length === 0 ? t('model.rela.identifiers.empty') : t('model.rela.field.placeholder')}</option>
            {fromFields.map((field) => (
              <option key={field} value={field}>{field}</option>
            ))}
          </select>
          {errors.leftField && <p className="s2-field-error">{t('model.rela.leftField.required')}</p>}
        </div>
        <div className="s2-field">
          <label className="s2-field-label" htmlFor="model-rela-operator">{t('model.rela.operator')}</label>
          <select
            id="model-rela-operator"
            className="s2-input"
            data-testid="model-rela-operator"
            value={draft.operator}
            onChange={(event) => setDraft({ ...draft, operator: event.target.value })}
          >
            {RELA_OPERATORS.map((operator) => (
              <option key={operator} value={operator}>{operator}</option>
            ))}
          </select>
        </div>
        <div className="s2-field">
          <label className="s2-field-label" htmlFor="model-rela-right">{t('model.rela.rightField')}</label>
          <select
            id="model-rela-right"
            className="s2-input"
            data-testid="model-rela-right"
            value={draft.rightField}
            onChange={(event) => setDraft({ ...draft, rightField: event.target.value })}
          >
            <option value="">{draft.toModelId && toFields.length === 0 ? t('model.rela.identifiers.empty') : t('model.rela.field.placeholder')}</option>
            {toFields.map((field) => (
              <option key={field} value={field}>{field}</option>
            ))}
          </select>
          {errors.rightField && <p className="s2-field-error">{t('model.rela.rightField.required')}</p>}
        </div>
        </div>
        <div className="s2-field">
          <label className="s2-field-label" htmlFor="model-rela-join">{t('model.rela.joinType')}</label>
          <div className="s2-segmented" data-testid="model-rela-join" role="group" aria-label={t('model.rela.joinType')}>
            {RELA_JOIN_TYPES.map((joinType) => (
              <button
                key={joinType}
                type="button"
                className={draft.joinType === joinType ? 's2-segmented-item s2-segmented-active' : 's2-segmented-item'}
                onClick={() => setDraft({ ...draft, joinType })}
              >
                {joinType}
              </button>
            ))}
          </div>
        </div>

        </div>
        <div className="s2-rela-drawer-foot">
          {mode === 'edit' && !confirmDelete && (
            <button
              type="button"
              className="s2-link s2-link-danger s2-rela-delete"
              data-testid="model-relation-delete"
              onClick={() => setConfirmDelete(true)}
            >
              {t('model.action.delete')}
            </button>
          )}
          <button
            type="button"
            className="s2-btn s2-btn-secondary s2-btn-sm"
            data-testid="model-relation-close"
            disabled={saving}
            onClick={onClose}
          >
            {t('database.action.cancel')}
          </button>
          <button
            type="button"
            className="s2-btn s2-btn-sm"
            data-testid="model-relation-save"
            disabled={saving}
            onClick={() => void submit()}
          >
            {saving ? t('model.wizard.saving') : t('database.action.confirm')}
          </button>
        </div>

        {confirmDelete && (
          <Modal
            open
            onClose={() => setConfirmDelete(false)}
            busy={deleting}
            ariaLabel={t('model.rela.delete.title')}
            testId="model-relation-delete-modal"
          >
            <div className="s2-modal-body">
              <p className="s2-sql-title">{t('model.rela.delete.title')}</p>
              <p className="s2-json-hint">{t('model.rela.delete.body')}</p>
              <div className="s2-editor-foot">
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="model-relation-delete-cancel"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                >
                  {t('database.action.cancel')}
                </button>
                <button
                  type="button"
                  className="s2-btn s2-btn-danger"
                  data-testid="model-relation-delete-confirm"
                  disabled={deleting}
                  onClick={() => void doDelete()}
                >
                  {deleting ? t('database.action.deleting') : t('database.action.confirm')}
                </button>
              </div>
            </div>
          </Modal>
        )}
    </>
  );
  if (inline) {
    return (
      <div className="s2-rela-inline" data-testid="model-relation-drawer" role="dialog" aria-label={mode === 'create' ? t('model.rela.title.create') : t('model.rela.title.edit')}>
        {content}
      </div>
    );
  }
  return (
    <div className="s2-drawer-mask" data-testid="model-relation-drawer">
      <aside className="s2-drawer" role="dialog" aria-modal="true" aria-label={mode === 'create' ? t('model.rela.title.create') : t('model.rela.title.edit')}>
        {content}
      </aside>
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default ModelRelationDrawer;
