// 插件行内编辑台(p3-4 任务包 §1,mockup §2.6 ⓷ 替代旧版 422 行弹窗;受控视图,
// 草稿状态由列表页持有,切行直接丢弃——签字点 4)。
// 字段契约:两类型均显示调用地址且必填(mockup「WEB_PAGE 隐藏地址」不采纳);参数行
// 恰后端 ParamOption 语义(key/维度/自定义);历史 NL2SQL_LLM 只读透传(签字点 3)。
import { useEffect, useMemo, useState } from 'react';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNPlugin } from '../../shared/i18n/zh-CN-plugin';
import type { DataSetDimension, DataSetTreeNode } from './api';
import { getDataSetSchema } from './api';
import {
  EDITABLE_PLUGIN_TYPES,
  PARSE_MODE_EMBEDDING,
  PARSE_MODE_FUNCTION_CALL,
  PLUGIN_TYPE_LEGACY,
  flattenDataSetTree,
  validateDraft,
} from './plugin-logic';
import type { PluginDraft, PluginEditorMode } from './plugin-logic';

// 本页文案随懒加载 chunk 懒注册,不进首屏 bundle(总账 270KB 红线)。
registerMessages(zhCNPlugin);

export type PluginEditorPanelProps = {
  mode: PluginEditorMode;
  editable?: boolean;
  saving: boolean;
  draft: PluginDraft;
  dataSetNodes: DataSetTreeNode[];
  onPatch: (patch: Partial<PluginDraft>) => void;
  onSave: () => void;
  onReset: () => void;
  onDelete: () => void;
};

export function PluginEditorPanel(props: PluginEditorPanelProps) {
  const { mode, editable = true, saving, draft, dataSetNodes, onPatch, onSave, onReset, onDelete } = props;
  /** 必填校验在保存尝试后显示(不抢焦点)。 */
  const [attempted, setAttempted] = useState(false);
  /** SEMANTIC 参数维度联动缓存(dataSetId → dimensions;与旧版 updateDimensionList 同语义)。 */
  const [dimensionCache, setDimensionCache] = useState<Record<number, DataSetDimension[]>>({});
  const [dsQuery, setDsQuery] = useState('');

  const readOnly = mode === 'legacy' || (mode === 'edit' && !editable);
  const disabled = readOnly || saving;

  const flat = useMemo(() => flattenDataSetTree(dataSetNodes), [dataSetNodes]);
  /** SEMANTIC 参数的数据集选项=已绑定数据集(旧版 getDataSetList 语义)。 */
  const boundDataSets = useMemo(
    () => flat.filter((node) => node.type === 'DATASET' && draft.dataSetList.includes(node.id)),
    [flat, draft.dataSetList],
  );

  useEffect(() => {
    setAttempted(false);
    setDimensionCache({});
    setDsQuery('');
  }, [draft.id, mode]);

  useEffect(() => {
    const ids = new Set(
      draft.params
        .filter((row) => row.paramType === 'SEMANTIC' && row.dataSetId != null)
        .map((row) => row.dataSetId as number),
    );
    for (const id of ids) {
      if (dimensionCache[id] !== undefined) {
        continue;
      }
      getDataSetSchema(id)
        .then((res) => setDimensionCache((prev) => ({ ...prev, [id]: res.dimensions ?? [] })))
        .catch(() => setDimensionCache((prev) => ({ ...prev, [id]: [] })));
    }
  }, [draft.params, dimensionCache]);

  const errors = attempted ? validateDraft(draft) : {};
  const patchParam = (index: number, patch: Partial<PluginDraft['params'][number]>) => {
    const next = draft.params.map((row, i) => (i === index ? { ...row, ...patch } : row));
    onPatch({ params: next });
  };

  return (
    <section className="s2-card s2-plugin-editor-card" data-testid="plugin-editor">
      <div className="s2-plugin-ed-head">
        <div className="s2-plugin-ed-head-left">
          <span className={`s2-badge s2-plugin-parse-badge ${mode === 'create' ? 's2-badge-success' : 's2-badge-primary'}`}>
            {mode === 'create'
              ? t('plugin.editor.new')
              : mode === 'legacy'
                ? t('plugin.editor.legacy')
                : t('plugin.editor.edit')}
          </span>
          <h3 className="s2-plugin-ed-title">{draft.name || t('plugin.editor.unnamed')}</h3>
          {mode === 'legacy' && (
            <span className="s2-badge s2-badge-warning">{t('plugin.legacy.tag')}</span>
          )}
        </div>
        {mode !== 'create' && editable && (
          <button
            type="button"
            className="s2-link s2-link-danger"
            data-testid="plugin-editor-delete"
            disabled={saving}
            onClick={onDelete}
          >
            {t('plugin.editor.delete')}
          </button>
        )}
      </div>

      <div className="s2-plugin-ed-body">
        {mode === 'legacy' && <p className="s2-hint">{t('plugin.editor.legacyHint')}</p>}

        <label className="s2-field">
          <span className="s2-field-label">
            <span className="s2-field-required">*</span> {t('plugin.field.name')}
          </span>
          <input
            className="s2-input"
            aria-label={t('plugin.field.name')}
            data-testid="plugin-name-input"
            placeholder={t('plugin.name.placeholder')}
            value={draft.name}
            disabled={disabled}
            onChange={(event) => onPatch({ name: event.target.value })}
          />
          {errors.name && <span className="s2-field-error">{t('plugin.field.name.required')}</span>}
        </label>

        <div className="s2-plugin-ed-grid2">
          <div className="s2-field">
            <span className="s2-field-label">{t('plugin.field.type')}</span>
            <select
              className="s2-input"
              aria-label={t('plugin.editor.typeLabel')}
              value={EDITABLE_PLUGIN_TYPES.includes(draft.type as (typeof EDITABLE_PLUGIN_TYPES)[number]) ? draft.type : PLUGIN_TYPE_LEGACY}
              disabled={disabled}
              onChange={(event) => onPatch({ type: event.target.value })}
            >
              {EDITABLE_PLUGIN_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`plugin.type.${type}`)} ({type})
                </option>
              ))}
              {draft.type === PLUGIN_TYPE_LEGACY && <option value={PLUGIN_TYPE_LEGACY}>{PLUGIN_TYPE_LEGACY}</option>}
            </select>
          </div>

          <div className="s2-field">
            <span className="s2-field-label">{t('plugin.field.parseMode')}</span>
            <select
              className="s2-input"
              aria-label={t('plugin.editor.parseModeLabel')}
              value={draft.parseMode}
              disabled={disabled}
              onChange={(event) => onPatch({ parseMode: event.target.value })}
            >
              <option value={PARSE_MODE_FUNCTION_CALL}>{t('plugin.parse.FUNCTION_CALL')} (FUNCTION_CALL)</option>
              <option value={PARSE_MODE_EMBEDDING}>{t('plugin.parse.EMBEDDING_RECALL')} (EMBEDDING_RECALL)</option>
            </select>
          </div>
        </div>

      <label className="s2-field">
        <span className="s2-field-label">{t('plugin.field.pattern')}</span>
        <textarea
          className="s2-input"
          aria-label={t('plugin.field.pattern')}
          rows={2}
          placeholder={t('plugin.pattern.placeholder')}
          value={draft.pattern}
          disabled={disabled}
          onChange={(event) => onPatch({ pattern: event.target.value })}
        />
      </label>

      <label className="s2-field">
        <span className="s2-field-label">{t('plugin.field.functionName')}</span>
        <input
          className="s2-input"
          aria-label={t('plugin.field.functionName')}
          value={draft.functionName}
          disabled={disabled}
          onChange={(event) => onPatch({ functionName: event.target.value })}
        />
      </label>

      <div className="s2-field">
        <span className="s2-field-label">{t('plugin.field.examples')}</span>
        {draft.examples.map((example, index) => (
          <div className="s2-field-row" key={index} data-testid={`plugin-example-row-${index}`}>
            <span className="s2-example-index">{index + 1}.</span>
            <input
              className="s2-input"
              placeholder={t('plugin.example.placeholder')}
              aria-label={`${t('plugin.field.examples')} ${index + 1}`}
              value={example}
              disabled={disabled}
              onChange={(event) => {
                const next = [...draft.examples];
                next[index] = event.target.value;
                onPatch({ examples: next });
              }}
            />
            <button
              type="button"
              className="s2-plugin-row-remove"
              aria-label={`${t('plugin.example.remove')}  ${index + 1}`}
              disabled={disabled}
              onClick={() => onPatch({ examples: draft.examples.filter((_, i) => i !== index) })}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="s2-dashed-btn"
          data-testid="plugin-example-add"
          disabled={disabled}
          onClick={() => onPatch({ examples: [...draft.examples, ''] })}
        >
          ＋ {t('plugin.example.add')}
        </button>
      </div>

      <div className="s2-field">
        <div className="s2-plugin-label-row">
          <span className="s2-field-label">{t('plugin.field.datasets')}</span>
          <span className="s2-hint">{t('plugin.editor.datasetsHint')}</span>
        </div>
        <div className="s2-plugin-ds-pool" data-testid="plugin-ds-list">
          <div className="s2-plugin-ds-toolbar">
            <button
              type="button"
              aria-pressed={draft.dataSetList.includes(-1)}
              disabled={disabled}
              className={`s2-plugin-ds-chip${draft.dataSetList.includes(-1) ? ' s2-selected' : ''}`}
              onClick={() => {
                const checked = draft.dataSetList.includes(-1);
                onPatch({
                  dataSetList: checked
                    ? draft.dataSetList.filter((id) => id !== -1)
                    : [-1, ...draft.dataSetList],
                });
              }}
            >
              {draft.dataSetList.includes(-1) ? '✓ ' : ''}{t('plugin.dataset.default')}
            </button>
            <input
              className="s2-input s2-plugin-ds-search"
              type="search"
              placeholder={t('plugin.dataset.search')}
              aria-label={t('plugin.dataset.search')}
              value={dsQuery}
              disabled={disabled}
              onChange={(event) => setDsQuery(event.target.value)}
            />
            <span className="s2-plugin-ds-count">
              {t('plugin.dataset.selectedCount', { n: draft.dataSetList.filter((id) => id !== -1).length })}
            </span>
          </div>
          <div className="s2-plugin-ds-scroll">
          {(() => {
            const query = dsQuery.trim().toLowerCase();
            const groups: Array<{ key: string; name?: string; items: typeof flat }> = [];
            for (const node of flat) {
              if (node.type === 'DOMAIN') {
                groups.push({ key: `domain-${node.id}`, name: node.name, items: [] });
              } else {
                let current = groups[groups.length - 1];
                if (!current) {
                  current = { key: 'ungrouped', items: [] };
                  groups.push(current);
                }
                if (!query || (node.name ?? '').toLowerCase().includes(query) || (current.name ?? '').toLowerCase().includes(query)) {
                  current.items.push(node);
                }
              }
            }
            const visible = groups.filter((group) => group.items.length > 0);
            if (visible.length === 0) {
              return <p className="s2-plugin-ds-empty">{t('plugin.dataset.noMatch')}</p>;
            }
            return visible.map((group) => {
              const selectedInGroup = group.items.filter((node) => draft.dataSetList.includes(node.id)).length;
              return (
              <div key={group.key} className="s2-plugin-ds-group">
                {group.name && (
                  <div className="s2-plugin-ds-domain">
                    <span>{group.name}</span>
                    <span className="s2-plugin-ds-domain-meta">
                      {selectedInGroup > 0
                        ? t('plugin.dataset.groupSelected', { n: selectedInGroup, total: group.items.length })
                        : t('plugin.dataset.groupCount', { n: group.items.length })}
                    </span>
                  </div>
                )}
                <div className="s2-plugin-ds-chips">
                  {group.items.map((node) => {
                    const checked = draft.dataSetList.includes(node.id);
                    return (
                      <button
                        key={node.id}
                        type="button"
                        aria-pressed={checked}
                        disabled={disabled}
                        className={`s2-plugin-ds-chip${checked ? ' s2-selected' : ''}`}
                        onClick={() =>
                          onPatch({
                            dataSetList: checked
                              ? draft.dataSetList.filter((id) => id !== node.id)
                              : [...draft.dataSetList, node.id],
                          })
                        }
                      >
                        {checked ? '✓ ' : ''}{node.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              );
            });
          })()}
          </div>
        </div>
      </div>

      <label className="s2-field">
        <span className="s2-field-label">
          <span className="s2-field-required">*</span> {t('plugin.field.url')}
        </span>
        <input
          className="s2-input s2-mono"
          aria-label={t('plugin.field.url')}
          data-testid="plugin-url-input"
          placeholder={t('plugin.url.placeholder')}
          value={draft.url}
          disabled={disabled}
          onChange={(event) => onPatch({ url: event.target.value })}
        />
        {errors.url && <span className="s2-field-error">{t('plugin.field.url.required')}</span>}
      </label>

      <div className="s2-field">
        <div className="s2-plugin-label-row">
          <span className="s2-field-label">{t('plugin.field.params')}</span>
          <span className="s2-hint">{t('plugin.param.hint')}</span>
        </div>
        {draft.params.map((row, index) => (
          <div className="s2-field-row" key={index} data-testid={`plugin-param-row-${index}`}>
            <input
              className="s2-input"
              placeholder={t('plugin.param.key')}
              aria-label={`${t('plugin.param.key')} ${index + 1}`}
              value={row.key}
              disabled={disabled}
              onChange={(event) => patchParam(index, { key: event.target.value })}
            />
            <select
              className="s2-input"
              aria-label={`${t('plugin.field.params')} ${index + 1}`}
              value={row.paramType}
              disabled={disabled}
              onChange={(event) =>
                patchParam(index, {
                  paramType: event.target.value === 'SEMANTIC' ? 'SEMANTIC' : 'CUSTOM',
                })
              }
            >
              <option value="CUSTOM">{t('plugin.param.custom')}</option>
              <option value="SEMANTIC">{t('plugin.param.semantic')}</option>
            </select>
            {row.paramType === 'CUSTOM' ? (
              <input
                className="s2-input"
                placeholder={t('plugin.param.value')}
                aria-label={`${t('plugin.param.value')} ${index + 1}`}
                value={row.value}
                disabled={disabled}
                onChange={(event) => patchParam(index, { value: event.target.value })}
              />
            ) : (
              <>
                <select
                  className="s2-input"
                  aria-label={`${t('plugin.param.dataSet')} ${index + 1}`}
                  value={row.dataSetId ?? ''}
                  disabled={disabled}
                  onChange={(event) =>
                    patchParam(index, {
                      dataSetId: event.target.value === '' ? null : Number(event.target.value),
                      elementId: '',
                    })
                  }
                >
                  <option value="">{t('plugin.param.dataSet')}</option>
                  {boundDataSets.map((ds) => (
                    <option key={ds.id} value={ds.id}>
                      {ds.name}
                    </option>
                  ))}
                </select>
                <select
                  className="s2-input"
                  aria-label={`${t('plugin.param.dimension')} ${index + 1}`}
                  value={row.elementId}
                  disabled={disabled || row.dataSetId == null}
                  onChange={(event) => patchParam(index, { elementId: event.target.value })}
                >
                  <option value="">
                    {row.dataSetId == null ? t('plugin.param.dimension.hint') : t('plugin.param.dimension')}
                  </option>
                  {(dimensionCache[row.dataSetId ?? -1] ?? []).map((dim) => (
                    <option key={dim.id} value={String(dim.id)}>
                      {dim.name}
                    </option>
                  ))}
                </select>
              </>
            )}
            <button
              type="button"
              className="s2-plugin-row-remove"
              aria-label={`${t('plugin.param.remove')}  ${index + 1}`}
              disabled={disabled}
              onClick={() => onPatch({ params: draft.params.filter((_, i) => i !== index) })}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="s2-dashed-btn"
          data-testid="plugin-param-add"
          disabled={disabled}
          onClick={() =>
            onPatch({
              params: [...draft.params, { key: '', paramType: 'CUSTOM', value: '', dataSetId: null, elementId: '' }],
            })
          }
        >
          ＋ {t('plugin.param.add')}
        </button>
      </div>

      <label className="s2-field">
        <span className="s2-field-label">{t('plugin.field.height')}</span>
        <input
          className="s2-input"
          type="number"
          min={0}
          aria-label={t('plugin.field.height')}
          placeholder={t('plugin.height.placeholder')}
          value={draft.height}
          disabled={disabled}
          onChange={(event) => onPatch({ height: event.target.value })}
        />
      </label>

      </div>

      {!readOnly && (
        <div className="s2-plugin-ed-foot">
          <span className="s2-hint">{t('plugin.editor.instantHint')}</span>
          <div className="s2-plugin-ed-foot-actions">
            <button type="button" className="s2-btn s2-btn-secondary" data-testid="plugin-reset" disabled={saving} onClick={onReset}>
              {t('plugin.reset')}
            </button>
            <button
              type="button"
              className="s2-btn"
              data-testid="plugin-save"
              disabled={saving}
              onClick={() => {
                setAttempted(true);
                onSave();
              }}
            >
              {saving ? t('plugin.saving') : mode === 'create' ? t('plugin.create.confirm') : t('plugin.save')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default PluginEditorPanel;
