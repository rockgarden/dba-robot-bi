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

  const renderCard = (tool: ToolDraft) => {
    const active = tool.id === selectedToolId;
    const isUnknown = 'unknown' in tool;
    const binding =
      tool.type === 'DATASET' && !isUnknown
        ? resolveDataSetNames(tool.dataSetIds, flat).join('、')
        : tool.type === 'PLUGIN' && !isUnknown
          ? (pluginById.get(tool.plugins[0]!) ?? (tool.plugins[0] !== undefined ? `#${tool.plugins[0]}` : ''))
          : '';
    return (
      <div
        key={tool.id}
        className={active ? 's2-tools-card s2-tools-card-active s2-selected' : 's2-tools-card'}
        data-testid={`agent-tools-card-${tool.id}`}
        role="button"
        tabIndex={0}
        onClick={() => onSelectTool(tool.id)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) {
            return;
          }
          if (event.key === 'Enter' || event.key === ' ') {
            if (event.key === ' ') {
              event.preventDefault();
            }
            onSelectTool(tool.id);
          }
        }}
      >
        <div className="s2-tools-card-head">
          <div className="s2-tools-card-title-wrap">
            <span className={`s2-badge ${isUnknown ? 's2-badge-warning' : 's2-badge-primary'}`}>
              {isUnknown ? tool.type : (toolTypes[tool.type] ?? tool.type)}
            </span>
            <span className="s2-tools-card-name">{tool.name || t('agent.tools.card.unnamed')}</span>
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
                  <button
                    type="button"
                    className="s2-link"
                    onClick={() => setPendingDeleteId(null)}
                  >
                    {t('database.action.cancel')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="s2-link s2-link-danger"
                  aria-label={`${t('agent.tools.delete.label')} ${tool.name || tool.id}`}
                  onClick={() => setPendingDeleteId(tool.id)}
                >
                  {t('agent.tools.delete.label')}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="s2-tools-card-meta">
          {binding && <span className="s2-badge s2-badge-muted">{binding}</span>}
          {!isUnknown && tool.type === 'DATASET' && (
            <span className="s2-badge s2-badge-muted">
              {t('agent.tools.card.examples', { n: tool.exampleQuestions.length })}
            </span>
          )}
          {isUnknown && (
            <span className="s2-badge s2-badge-warning">{t('agent.tools.card.unknown')}</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="s2-tools" data-testid="agent-tools-tab">
      {!editable && <p className="s2-hint">{t('agent.tools.readonly')}</p>}
      <div className="s2-card s2-tools-bar">
        <div className="s2-tools-bar-title">
          <h2 className="s2-qa-title">{t('agent.tools.title')}</h2>
          <span className="s2-badge s2-badge-primary">
            {t('agent.tools.count', { n: String(tools.length) })}
          </span>
          <p className="s2-hint">{t('agent.tools.hint')}</p>
        </div>
        <div className="s2-qa-filters">
          <Segmented
            value={typeFilter}
            onChange={setTypeFilter}
            ariaLabel={t('agent.tools.filter.label')}
            size="sm"
            options={[
              { value: '', label: t('agent.tools.filter.all') },
              ...typeEntries.map(([key, label]) => ({ value: key, label })),
            ]}
          />
          {editable && (
            <button type="button" className="s2-btn" onClick={onCreate}>
              {t('agent.tools.create')}
            </button>
          )}
        </div>
      </div>

      <div className="s2-tools-workbench">
        <div className="s2-tools-grid">
          {visibleTools.length === 0 ? (
            <p className="s2-hint" data-testid="agent-tools-empty">
              {tools.length === 0 ? t('agent.tools.empty') : t('agent.tools.filter.empty')}
            </p>
          ) : (
            visibleTools.map(renderCard)
          )}
        </div>

        <div className="s2-qa-editor s2-tools-editor" data-testid="agent-tools-editor">
          {selected ? (
            'unknown' in selected ? (
              <>
                <div className="s2-qa-editor-head">
                  <div>
                    <div className="s2-qa-editor-title">
                      <span>{selected.name || t('agent.tools.card.unnamed')}</span>
                      <span className="s2-qa-appkey">{selected.type}</span>
                      <span className="s2-badge s2-badge-warn">{t('agent.tools.unknown.tag')}</span>
                    </div>
                  </div>
                </div>
                <p className="s2-hint">{t('agent.tools.unknown.hint')}</p>
              </>
            ) : knownSelected ? (
              <>
                <div className="s2-qa-editor-head">
                  <div>
                    <div className="s2-qa-editor-title">
                      <span>{selected.name || t('agent.tools.editor.new')}</span>
                      <span className="s2-qa-appkey">{toolTypes[selected.type] ?? selected.type}</span>
                    </div>
                    <p className="s2-hint">{t('agent.tools.editor.hint')}</p>
                  </div>
                </div>

                <label className="s2-field">
                  <span className="s2-field-label">{t('agent.tools.field.type')}</span>
                  <select
                    className="s2-input"
                    aria-label={t('agent.tools.field.type')}
                    value={selected.type}
                    disabled={!editable || saving}
                    onChange={(event) => {
                      const nextType = event.target.value === 'PLUGIN' ? 'PLUGIN' : 'DATASET';
                      // 类型切换重置另一类型的专属字段(防残留字段静默入体)
                      patchSelected(
                        nextType === 'DATASET'
                          ? { type: 'DATASET', plugins: [] }
                          : { type: 'PLUGIN', dataSetIds: [], exampleQuestions: [] },
                      );
                    }}
                  >
                    {typeEntries.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="s2-field">
                  <span className="s2-field-label">{t('agent.tools.field.name')}</span>
                  <input
                    className="s2-input"
                    aria-label={t('agent.tools.field.name')}
                    value={selected.name}
                    disabled={!editable || saving}
                    onChange={(event) => patchSelected({ name: event.target.value })}
                  />
                </label>

                {selected.type === 'DATASET' ? (
                  <>
                    <div className="s2-field">
                      <span className="s2-field-label">{t('agent.tools.field.datasets')}</span>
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
                            <span>{t('agent.tools.dataset.default')}</span>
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
                                      <span>{node.name}</span>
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
                        <div className="s2-field-row" key={index}>
                          <span className="s2-example-index">{index + 1}.</span>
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
                            className="s2-link s2-link-danger"
                            disabled={!editable || saving}
                            onClick={() =>
                              patchSelected({
                                exampleQuestions: selected.exampleQuestions.filter((_, i) => i !== index),
                              })
                            }
                          >
                            {t('agent.editor.example.remove')}
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="s2-dashed-btn"
                        disabled={!editable || saving}
                        onClick={() => patchSelected({ exampleQuestions: [...selected.exampleQuestions, ''] })}
                      >
                        {t('agent.editor.example.add')}
                      </button>
                    </div>
                  </>
                ) : (
                  <label className="s2-field">
                    <span className="s2-field-label">{t('agent.tools.field.plugin')}</span>
                    <select
                      className="s2-input"
                      aria-label={t('agent.tools.field.plugin')}
                      value={selected.plugins[0] ?? ''}
                      disabled={!editable || saving}
                      onChange={(event) => {
                        const pluginId = Number(event.target.value);
                        // 旧版 ToolModal 语义:选中插件即以插件名填工具名(ToolModal.tsx:176-181)
                        patchSelected({
                          plugins: Number.isFinite(pluginId) && event.target.value !== '' ? [pluginId] : [],
                          ...(event.target.value !== ''
                            ? { name: pluginById.get(pluginId) ?? selected.name }
                            : {}),
                        });
                      }}
                    >
                      <option value="">{t('agent.tools.plugin.placeholder')}</option>
                      {plugins.map((plugin) => (
                        <option key={plugin.id} value={plugin.id ?? ''}>
                          {plugin.name ?? `#${plugin.id}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {isCreate && editable && (
                  <div className="s2-editor-foot">
                    <button type="button" className="s2-btn" disabled={saving} onClick={onSaveCreate}>
                      {saving ? t('agent.editor.saving') : t('agent.qa.create.save')}
                    </button>
                  </div>
                )}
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
