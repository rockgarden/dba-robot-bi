// 工具配置页签(切片 p3-3,任务包 §1):左工具卡片列表(Ⓝ:类型/名称/绑定/示例数)
// + 右行内编辑台(Ⓞ,qa 同款布局);类型按 getToolTypes 契约渲染(不硬编码),
// 历史未知类型卡片只读透传;删除两步确认;新增=编辑台新建态;工具变更并入整包版本管道。
// 状态由详情页持有,本组件是受控视图;非 admin 只读(签字点 1)。
import { useMemo, useState } from 'react';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNAgent } from '../../shared/i18n/zh-CN-agent';
import { Segmented } from '../../shared/ui/segmented';
import type { DataSetTreeNode, PluginOption } from './api';
import type { DatasetToolDraft, ToolDraft } from './tools-logic';

// p3-3:本页签文案随懒加载 chunk 懒注册,不进首屏 bundle(总账 270KB 红线)。
registerMessages(zhCNAgent);

/** 工具编辑补丁(按所选工具类型取相关键;type 切换由详情页重置类型专属字段)。 */
export type ToolPatch = {
  type?: 'DATASET' | 'PLUGIN';
  name?: string;
  dataSetIds?: number[];
  exampleQuestions?: string[];
  plugins?: number[];
};

export type AgentToolsTabProps = {
  editable: boolean;
  isCreate: boolean;
  saving: boolean;
  tools: ToolDraft[];
  toolTypes: Record<string, string>;
  dataSetNodes: DataSetTreeNode[];
  plugins: PluginOption[];
  selectedToolId: string | null;
  onSelectTool: (id: string) => void;
  onCreate: () => void;
  onPatch: (id: string, patch: ToolPatch) => void;
  onDelete: (id: string) => void;
  onSaveCreate: () => void;
  toolsDirty?: boolean;
  versionedDirtyCount?: number;
  onResetTool?: (id: string) => void;
  onConvertTool?: (id: string) => void;
  onSaveCandidate?: () => void;
  onSaveVersionActivate?: () => void;
};

/** 数据集树平铺(递归保序;DOMAIN 渲染为分组头,DATASET 为选项;测试导出)。 */
export type FlatDataSetNode = { type: 'DOMAIN' | 'DATASET'; id: number; name: string };

export function flattenDataSetTree(nodes: DataSetTreeNode[]): FlatDataSetNode[] {
  const out: FlatDataSetNode[] = [];
  const walk = (list: DataSetTreeNode[]) => {
    for (const node of list) {
      const type = node.type === 'DATASET' ? 'DATASET' : 'DOMAIN';
      out.push({ type, id: node.id, name: node.name });
      if (node.children && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return out;
}

/** 绑定数据集 id → 名称(未知 id 保留 #id 透出,防绑定悬空不可见)。 */
export function resolveDataSetNames(ids: number[], flat: FlatDataSetNode[]): string[] {
  const byId = new Map(flat.filter((node) => node.type === 'DATASET').map((node) => [node.id, node.name]));
  return ids.map((id) => byId.get(id) ?? `#${id}`);
}

export function AgentToolsTab(props: AgentToolsTabProps) {
  const {
    editable,
    isCreate,
    saving,
    tools,
    toolTypes,
    dataSetNodes,
    plugins,
    selectedToolId,
    onSelectTool,
    onCreate,
    onPatch,
    onDelete,
    onSaveCreate,
    toolsDirty = false,
    versionedDirtyCount = 0,
    onResetTool,
    onConvertTool,
    onSaveCandidate,
    onSaveVersionActivate,
  } = props;
  const [typeFilter, setTypeFilter] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const flat = useMemo(() => flattenDataSetTree(dataSetNodes), [dataSetNodes]);
  const pluginById = useMemo(() => new Map(plugins.map((plugin) => [plugin.id, plugin.name ?? `#${plugin.id}`])), [plugins]);
  const typeEntries = useMemo(() => Object.entries(toolTypes), [toolTypes]);

  const visibleTools = tools.filter((tool) => {
    if (!typeFilter) {
      return true;
    }
    return tool.type === typeFilter;
  });
  const selected = tools.find((tool) => tool.id === selectedToolId) ?? null;
  const knownSelected = selected && !('unknown' in selected) ? selected : null;

  const patchSelected = (patch: ToolPatch) => {
    if (selected) {
      onPatch(selected.id, patch);
    }
  };

  const typeLabel = (tool: ToolDraft) =>
    'unknown' in tool
      ? tool.type === 'NL2SQL_RULE'
        ? '规则Text2SQL'
        : tool.type
      : tool.type === 'DATASET'
        ? t('agent.tools.type.dataset')
        : t('agent.tools.type.plugin');

  const renderCard = (tool: ToolDraft) => {
    const active = tool.id === selectedToolId;
    const isUnknown = 'unknown' in tool;
    const datasetIds = isUnknown
      ? Array.isArray(tool.raw.dataSetIds)
        ? tool.raw.dataSetIds.map(Number).filter(Number.isFinite)
        : []
      : tool.type === 'DATASET'
        ? tool.dataSetIds
        : [];
    const pluginIds = !isUnknown && tool.type === 'PLUGIN' ? tool.plugins : [];
    return (
      <div
        key={tool.id}
        className={active ? 's2-tools-card s2-tools-card-active' : 's2-tools-card'}
        data-testid={`agent-tools-card-${tool.id}`}
        role="button"
        tabIndex={0}
        onClick={() => onSelectTool(tool.id)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            if (event.key === ' ') event.preventDefault();
            onSelectTool(tool.id);
          }
        }}
      >
        <div className="s2-tools-card-head">
          <span className="s2-tools-card-icon" aria-hidden="true">
            {tool.type === 'PLUGIN' ? '◈' : isUnknown ? '△' : '▦'}
          </span>
          <div className="s2-tools-card-title-wrap">
            <span className="s2-tools-card-name">{tool.name || t('agent.tools.card.unnamed')}</span>
            <span className="s2-tools-card-type">{typeLabel(tool)}</span>
          </div>
          {editable && (
            <div className="s2-tools-card-actions" onClick={(event) => event.stopPropagation()}>
              {pendingDeleteId === tool.id ? (
                <>
                  <button
                    type="button"
                    className="s2-link s2-link-danger"
                    data-testid={`agent-tools-delete-confirm-${tool.id}`}
                    onClick={() => {
                      setPendingDeleteId(null);
                      onDelete(tool.id);
                    }}
                  >
                    {t('agent.tools.delete.confirm')}
                  </button>
                  <button type="button" className="s2-link" onClick={() => setPendingDeleteId(null)}>
                    {t('database.action.cancel')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="s2-tools-delete-icon"
                  aria-label={`${t('agent.tools.delete.label')} ${tool.name || tool.id}`}
                  title={t('agent.tools.delete.label')}
                  onClick={() => setPendingDeleteId(tool.id)}
                >
                  ✕
                </button>
              )}
            </div>
          )}
        </div>
        <div className="s2-tools-card-meta">
          {resolveDataSetNames(datasetIds, flat).map((name) => (
            <span key={name} className="s2-badge s2-badge-primary s2-tools-chip">{name}</span>
          ))}
          {pluginIds.map((id) => (
            <span key={id} className="s2-badge s2-badge-warning s2-tools-chip">
              {pluginById.get(id) ?? `#${id}`}
            </span>
          ))}
          {!isUnknown && tool.type === 'DATASET' && tool.exampleQuestions.length > 0 && (
            <span className="s2-badge s2-badge-muted s2-tools-chip">
              {t('agent.tools.examplesCount', { n: tool.exampleQuestions.length })}
            </span>
          )}
          {isUnknown && <span className="s2-badge s2-badge-warning s2-tools-chip">{t('agent.tools.card.unknown')}</span>}
        </div>
      </div>
    );
  };

  return (
    <div className="s2-tools" data-testid="agent-tools-tab">
      {!editable && <p className="s2-hint">{t('agent.tools.readonly')}</p>}
      <div className="s2-tools-workbench">
        <div className="s2-tools-left">
          <div className="s2-card s2-tools-bar">
            <div className="s2-tools-bar-title">
              <div className="s2-tools-bar-title-row">
                <h2 className="s2-tools-title">{t('agent.tools.title')}</h2>
                <span className="s2-badge s2-badge-primary">
                  {t('agent.tools.count', { n: String(tools.length) })}
                </span>
              </div>
              <p className="s2-tools-hint">{t('agent.tools.hint')}</p>
            </div>
            <div className="s2-tools-bar-actions">
              <Segmented
                value={typeFilter}
                onChange={setTypeFilter}
                ariaLabel={t('agent.tools.filter.label')}
                options={[
                  { value: '', label: t('agent.tools.filter.all') },
                  { value: 'DATASET', label: t('agent.tools.filter.dataset') },
                  { value: 'PLUGIN', label: t('agent.tools.filter.plugin') },
                ]}
              />
              {editable && (
                <button type="button" className="s2-btn s2-tools-create" onClick={onCreate}>
                  ＋ {t('agent.tools.create')}
                </button>
              )}
            </div>
          </div>
          <div className="s2-tools-grid">
          {visibleTools.length === 0 ? (
            <p className="s2-hint" data-testid="agent-tools-empty">
              {tools.length === 0 ? t('agent.tools.empty') : t('agent.tools.filter.empty')}
            </p>
          ) : (
            visibleTools.map(renderCard)
          )}
          </div>
        </div>

        <div className="s2-tools-editor" data-testid="agent-tools-editor">
          {selected ? (
            'unknown' in selected ? (
              <>
                <div className="s2-tools-editor-head">
                  <span className="s2-badge s2-badge-warning s2-tools-editor-badge">{t('agent.tools.editor.historyBadge')}</span>
                  <h3>{selected.name || t('agent.tools.card.unnamed')}</h3>
                  {editable && (
                    <button type="button" className="s2-tools-editor-delete" onClick={() => setPendingDeleteId(selected.id)}>
                      {t('agent.tools.delete.label')}
                    </button>
                  )}
                </div>
                <div className="s2-tools-editor-body">
                  <p className="s2-tools-unknown-hint">{t('agent.tools.unknown.hint')}</p>
                  <div className="s2-field">
                    <span className="s2-field-label">{t('agent.tools.field.type')}</span>
                    <input className="s2-input s2-input-lg" value={`${typeLabel(selected)} (${selected.type})`} disabled readOnly />
                  </div>
                  {editable && (
                    <button type="button" className="s2-btn s2-btn-secondary" disabled={saving} onClick={() => onConvertTool?.(selected.id)}>
                      {t('agent.tools.convert')}
                    </button>
                  )}
                </div>
                <div className="s2-tools-editor-foot">
                  <span>{toolsDirty ? t('agent.tools.footer.pending') : t('agent.tools.footer.saved')}</span>
                  <button type="button" className="s2-btn s2-btn-secondary" disabled={!toolsDirty || saving} onClick={() => onResetTool?.(selected.id)}>{t('agent.tools.reset')}</button>
                  <button type="button" className="s2-btn" disabled={versionedDirtyCount === 0 || saving} onClick={onSaveVersionActivate}>{t('agent.qa.versionbar.activate')}</button>
                </div>
              </>
            ) : knownSelected ? (
              <>
                <div className="s2-tools-editor-head">
                  <span className="s2-badge s2-badge-primary s2-tools-editor-badge">{t('agent.tools.editor.badge')}</span>
                  <h3>{selected.name || t('agent.tools.editor.new')}</h3>
                  {editable && (
                    <button type="button" className="s2-tools-editor-delete" onClick={() => setPendingDeleteId(selected.id)}>
                      {t('agent.tools.delete.label')}
                    </button>
                  )}
                </div>
                <div className="s2-tools-editor-body">
                <label className="s2-field">
                  <span className="s2-field-label"><span className="s2-required" aria-hidden="true">*</span>{t('agent.tools.field.type')}</span>
                  <select
                    className="s2-input s2-input-lg"
                    aria-label={t('agent.tools.field.type')}
                    value={selected.type}
                    disabled={!editable || saving}
                    onChange={(event) => {
                      const nextType = event.target.value === 'PLUGIN' ? 'PLUGIN' : 'DATASET';
                      // 类型切换重置另一类型的专属字段(防残留字段静默入体)
                      patchSelected(
                        nextType === 'DATASET'
                          ? { type: 'DATASET', dataSetIds: [], exampleQuestions: [], plugins: [] }
                          : { type: 'PLUGIN', plugins: [], dataSetIds: [], exampleQuestions: [] },
                      );
                    }}
                  >
                    {typeEntries
                      .filter(([key]) => key === 'DATASET' || key === 'PLUGIN')
                      .map(([key, label]) => (
                        <option key={key} value={key}>
                          {label} ({key})
                        </option>
                      ))}
                  </select>
                </label>

                <label className="s2-field">
                  <span className="s2-field-label">{t('agent.tools.field.name')}</span>
                  <input
                    className="s2-input s2-input-lg"
                    aria-label={t('agent.tools.field.name')}
                    value={selected.name}
                    disabled={!editable || saving}
                    onChange={(event) => patchSelected({ name: event.target.value })}
                  />
                </label>

                {selected.type === 'DATASET' ? (
                  <>
                    <div className="s2-field">
                      <span className="s2-basic-label-row"><span className="s2-field-label">{t('agent.tools.field.datasets')}</span><span className="s2-basic-count">{t('agent.tools.picker.hint')}</span></span>
                      <div className="s2-plugin-ds-pool" data-testid="agent-tools-ds-list">
                        <div className="s2-plugin-ds-chips">
                          <label
                            className={`s2-plugin-ds-chip${selected.dataSetIds.includes(-1) ? ' s2-selected' : ''}`}
                          >
                            <input
                              type="checkbox"
                              className="s2-plugin-ds-chip-input"
                              aria-label={t('agent.tools.dataset.default')}
                              disabled={!editable || saving}
                              checked={selected.dataSetIds.includes(-1)}
                              onChange={(event) =>
                                patchSelected({
                                  dataSetIds: event.target.checked
                                    ? [-1, ...selected.dataSetIds]
                                    : selected.dataSetIds.filter((id) => id !== -1),
                                })
                              }
                            />
                            <span>{selected.dataSetIds.includes(-1) ? `✓ ${t('agent.tools.dataset.default')}` : t('agent.tools.dataset.default')}</span>
                          </label>
                        </div>
                        {(() => {
                          const groups: Array<{ key: string; name?: string; items: FlatDataSetNode[] }> = [];
                          for (const node of flat) {
                            if (node.type === 'DOMAIN') {
                              groups.push({ key: `domain-${node.id}`, name: node.name, items: [] });
                            } else {
                              let current = groups[groups.length - 1];
                              if (!current) {
                                current = { key: 'ungrouped', items: [] };
                                groups.push(current);
                              }
                              current.items.push(node);
                            }
                          }
                          return groups
                            .filter((group) => group.items.length > 0)
                            .map((group) => (
                            <div key={group.key} className="s2-plugin-ds-group">
                              {group.name && <div className="s2-plugin-ds-domain">{group.name}</div>}
                              <div className="s2-plugin-ds-chips">
                                {group.items.map((node) => {
                                  const checked = selected.dataSetIds.includes(node.id);
                                  return (
                                    <label
                                      key={node.id}
                                      className={`s2-plugin-ds-chip${checked ? ' s2-selected' : ''}`}
                                    >
                                      <input
                                        type="checkbox"
                                        className="s2-plugin-ds-chip-input"
                                        aria-label={node.name}
                                        disabled={!editable || saving}
                                        checked={checked}
                                        onChange={(event) =>
                                          patchSelected({
                                            dataSetIds: event.target.checked
                                              ? [...selected.dataSetIds, node.id]
                                              : selected.dataSetIds.filter((id) => id !== node.id),
                                          })
                                        }
                                      />
                                      <span>{checked ? `✓ ${node.name}` : node.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          ));
                        })()}
                      </div>
                    </div>
                    <div className="s2-field">
                      <span className="s2-field-label">{t('agent.tools.field.examples')}</span>
                      {(selected as DatasetToolDraft).exampleQuestions.map((question, index) => (
                        <div className="s2-tools-example-row" key={index}>
                          <input
                            className="s2-input"
                            value={question}
                            placeholder={t('agent.tools.example.placeholder')}
                            aria-label={t('agent.editor.example.aria', { n: index + 1 })}
                            disabled={!editable || saving}
                            onChange={(event) => {
                              const next = [...selected.exampleQuestions];
                              next[index] = event.target.value;
                              patchSelected({ exampleQuestions: next });
                            }}
                          />
                          <button
                            type="button"
                            className="s2-basic-example-remove"
                            aria-label={t('agent.editor.example.remove')}
                            title={t('agent.editor.example.remove')}
                            disabled={!editable || saving}
                            onClick={() =>
                              patchSelected({
                                exampleQuestions: selected.exampleQuestions.filter((_, i) => i !== index),
                              })
                            }
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="s2-dashed-btn"
                        disabled={!editable || saving}
                        onClick={() => patchSelected({ exampleQuestions: [...selected.exampleQuestions, ''] })}
                      >
                        ＋ {t('agent.editor.example.add')}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="s2-field">
                    <span className="s2-basic-label-row">
                      <span className="s2-field-label">{t('agent.tools.field.plugin')}</span>
                      <span className="s2-basic-count">{t('agent.tools.picker.hint')}</span>
                    </span>
                    <div className="s2-plugin-ds-pool" data-testid="agent-tools-plugin-list">
                      <div className="s2-plugin-ds-chips">
                        {plugins.map((plugin) => {
                          const pluginId = plugin.id ?? -1;
                          const checked = selected.plugins.includes(pluginId);
                          const label = plugin.name ?? `#${plugin.id}`;
                          return (
                            <label key={pluginId} className={`s2-plugin-ds-chip${checked ? ' s2-selected' : ''}`}>
                              <input
                                type="checkbox"
                                className="s2-plugin-ds-chip-input"
                                aria-label={label}
                                disabled={!editable || saving}
                                checked={checked}
                                onChange={(event) =>
                                  patchSelected({
                                    plugins: event.target.checked
                                      ? [...selected.plugins, pluginId]
                                      : selected.plugins.filter((id) => id !== pluginId),
                                    ...(event.target.checked && !selected.name ? { name: label } : {}),
                                  })
                                }
                              />
                              <span>{checked ? `✓ ${label}` : label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                </div>
                <div className="s2-tools-editor-foot">
                  <span>{toolsDirty ? t('agent.tools.footer.pending') : t('agent.tools.footer.saved')}</span>
                  {isCreate ? (
                    <button type="button" className="s2-btn" disabled={saving || !editable} onClick={onSaveCreate}>
                      {saving ? t('agent.editor.saving') : t('agent.qa.create.save')}
                    </button>
                  ) : (
                    <>
                      <button type="button" className="s2-btn s2-btn-secondary" disabled={!toolsDirty || saving} onClick={() => onResetTool?.(selected.id)}>
                        {t('agent.tools.reset')}
                      </button>
                      <button type="button" className="s2-btn s2-btn-secondary" disabled={versionedDirtyCount === 0 || saving} onClick={onSaveCandidate}>
                        {t('agent.qa.versionbar.candidate')}
                      </button>
                      <button type="button" className="s2-btn" disabled={versionedDirtyCount === 0 || saving} onClick={onSaveVersionActivate}>
                        {t('agent.qa.versionbar.activate')}
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : null
          ) : (
            <p className="s2-hint">{t('agent.tools.editor.selectHint')}</p>
          )}
        </div>
      </div>
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default AgentToolsTab;
