// 问答配置页签(切片 p3-2,任务包 §1):横向流水线(四阶段+分支旁路)+ 场景卡片 + 全宽编辑器
// + 批量设置模型 + 依赖提示三套(ⒶⒷⒸⒻⒺ Mockup 锚点;纯 s2-* 样式零 antd 组件,沿 P2-1 决策)。
// 状态全部由详情页持有(草稿/基线/保存流),本组件是受控视图;非 admin 只读(签字点 3)。
import { useMemo, useState } from 'react';
import { t } from '../../shared/i18n';
import { reportAction } from '../telemetry/telemetry';
import {
  CHAT_APP_BRANCH_GROUPS,
  CHAT_APP_PIPELINE_GROUPS,
  DEFAULT_CHAT_APP_LABELS,
  formatPipelineStageNumber,
  getPromptVariableTips,
  isPlannerScene,
} from './qa-pipeline';
import {
  getSmallTalkDependencyStatus,
  isCorrectorMissingModel,
  isMemoryReviewMissingModel,
} from './qa-dependency';
import type { ChatAppDraft, QaDraft } from './version-logic';
import type { AgentLlmOption } from './api';

/** 场景清单项(模板 ∪ 现配置键;label=服务端 name→兜底 DEFAULT_CHAT_APP_LABELS)。 */
export type QaScenario = {
  appKey: string;
  label: string;
  description: string;
  defaultPrompt: string;
};

export type AgentQaTabProps = {
  editable: boolean;
  isCreate: boolean;
  saving: boolean;
  draft: QaDraft;
  scenarios: QaScenario[];
  llmOptions: AgentLlmOption[];
  dirtyKeys: string[];
  loadedFromVersion?: number;
  onPatchApp: (appKey: string, patch: Partial<ChatAppDraft>) => void;
  onBatchApply: (modelId: number, scope: 'enabled' | 'all') => void;
  onPlannerPreset: () => void;
  onResetVersioned: () => void;
  onSaveActivate: () => void;
};

const INTERCEPT_KEYS = new Set(['INTENT_ANALYSIS', 'QUERY_PLANNER']);
/** chatModelId 可清空(留空继承)的场景;其余必选(沿旧版 allowClear 清单)。 */
const INHERIT_MODEL_KEYS = new Set([
  'INTENT_ANALYSIS',
  'QUERY_CLARIFICATION',
  'QUERY_DECOMPOSE',
  'QUERY_DECOMPOSE_NECESSITY',
  'SMALL_TALK',
]);

/** 场景排序:S2SQL_PARSER 置顶(旧版 queryModelTypeList 语义),其余保持模板序。 */
export function orderScenarios(scenarios: QaScenario[]): QaScenario[] {
  const index = scenarios.findIndex((item) => item.appKey === 'S2SQL_PARSER');
  if (index <= 0) {
    return scenarios;
  }
  const parser = scenarios[index]!;
  return [parser, ...scenarios.slice(0, index), ...scenarios.slice(index + 1)];
}

export function AgentQaTab(props: AgentQaTabProps) {
  const {
    editable,
    isCreate,
    saving,
    draft,
    scenarios,
    llmOptions,
    dirtyKeys,
    loadedFromVersion,
    onPatchApp,
    onBatchApply,
    onPlannerPreset,
    onResetVersioned,
    onSaveActivate,
  } = props;
  const [selected, setSelected] = useState<string>(() => {
    const ordered = orderScenarios(scenarios);
    return ordered[0]?.appKey ?? '';
  });
  const [keyword, setKeyword] = useState('');
  const [onlyEnabled, setOnlyEnabled] = useState(false);
  const [branchesOpen, setBranchesOpen] = useState(false);

  const orderedScenarios = useMemo(() => orderScenarios(scenarios), [scenarios]);
  const byKey = useMemo(() => {
    const map = new Map<string, QaScenario>();
    for (const item of orderedScenarios) {
      map.set(item.appKey, item);
    }
    return map;
  }, [orderedScenarios]);

  const config = draft.chatAppConfig;
  const selectedScene = byKey.get(selected) ?? orderedScenarios[0];
  const selectedApp: ChatAppDraft | undefined = selectedScene
    ? config[selectedScene.appKey]
    : undefined;
  const smallTalk = getSmallTalkDependencyStatus(config);

  const visibleScenes = (appKeys: string[]) =>
    appKeys
      .map((key) => byKey.get(key))
      .filter((scene): scene is QaScenario => Boolean(scene))
      .filter((scene) => {
        if (onlyEnabled && !config[scene.appKey]?.enable) {
          return false;
        }
        if (keyword && !`${scene.label}${scene.appKey}`.toLowerCase().includes(keyword.toLowerCase())) {
          return false;
        }
        return true;
      });

  const patchPrompt = (appKey: string, prompt: string) => onPatchApp(appKey, { prompt });

  const renderSceneCard = (scene: QaScenario) => {
    const isDirty = dirtyKeys.includes(scene.appKey);
    const warns: string[] = [];
    if (scene.appKey === 'SMALL_TALK' && smallTalk.hasDependencyIssue) {
      warns.push(smallTalk.warningText);
    }
    if (isCorrectorMissingModel(scene.appKey, config)) {
      warns.push(t('agent.qa.corrector.noModel.desc'));
    }
    if (isMemoryReviewMissingModel(scene.appKey, config)) {
      warns.push(t('agent.qa.memoryReview.noModel.desc'));
    }
    const active =
      selected === scene.appKey ||
      (scene.appKey === 'QUERY_PLANNER' &&
        ['INTENT_ANALYSIS', 'QUERY_CLARIFICATION', 'QUERY_DECOMPOSE_NECESSITY', 'QUERY_DECOMPOSE'].includes(selected));
    const hasCustomPrompt = !isPlannerScene(scene.appKey) && Boolean(config[scene.appKey]?.prompt?.trim());
    return (
      <div
        key={scene.appKey}
        className={active ? 's2-qa-scene s2-qa-scene-active s2-selected' : 's2-qa-scene'}
        data-testid={`agent-qa-scene-${scene.appKey}`}
        role="button"
        tabIndex={0}
        onClick={() => setSelected(scene.appKey)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            setSelected(scene.appKey);
          }
        }}
      >
        <div className="s2-qa-scene-name">
          {isDirty && (
            <span className="s2-qa-dirty-dot" title={t('agent.qa.dirty.dot')} aria-label={t('agent.qa.dirty.dot')} />
          )}
          <span>{scene.label}</span>
          {hasCustomPrompt && (
            <span className="s2-badge s2-badge-accent">{t('agent.qa.chip.custom')}</span>
          )}
          {warns.length > 0 && (
            <span className="s2-qa-warn" role="img" aria-label={warns[0]} title={warns[0]}>
              ⚠
            </span>
          )}
        </div>
        <input
          type="checkbox"
          className="s2-toggle"
          role="switch"
          aria-label={`${scene.label} ${t('agent.qa.field.enable')}`}
          checked={Boolean(config[scene.appKey]?.enable)}
          disabled={!editable || saving}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => onPatchApp(scene.appKey, { enable: event.target.checked })}
        />
      </div>
    );
  };

  const renderStage = (group: (typeof CHAT_APP_PIPELINE_GROUPS)[number], index: number) => {
    const scenes = visibleScenes(group.appKeys);
    if (scenes.length === 0) {
      return null;
    }
    const plannerScene = scenes.find((scene) => scene.appKey === 'QUERY_PLANNER');
    const advancedOfPlanner = group.appKeys.filter((key) => key !== 'QUERY_PLANNER' && byKey.has(key));
    const hasDecomposePair =
      group.appKeys.includes('QUERY_DECOMPOSE') && group.appKeys.includes('QUERY_DECOMPOSE_NECESSITY');
    const stageActive = group.appKeys.includes(selected);
    const stageEnabled = scenes.filter((scene) => config[scene.appKey]?.enable).length;
    return (
      <section className={stageActive ? 's2-qa-stage s2-qa-stage-active' : 's2-qa-stage'} key={group.title}>
        <div className="s2-qa-stage-head">
          <span className="s2-qa-stage-num">{formatPipelineStageNumber(index)}</span>
          <div className="s2-qa-stage-meta">
            <div className="s2-qa-stage-title-row">
              <div className="s2-qa-stage-title">{group.title}</div>
              <span className="s2-badge s2-badge-muted">
                {stageEnabled}/{scenes.length}
              </span>
            </div>
            <div className="s2-qa-stage-desc">{group.description}</div>
          </div>
        </div>
        {plannerScene ? (
          <div className="s2-qa-stage-scenes">
            {renderSceneCard(plannerScene)}
            <div className="s2-qa-advanced">
              <span className="s2-hint">{t('agent.qa.planner.advancedHint')}</span>
              {advancedOfPlanner.map((key) => (
                <button
                  key={key}
                  type="button"
                  className="s2-link"
                  onClick={() => setSelected(key)}
                >
                  {dirtyKeys.includes(key) ? '● ' : ''}
                  {byKey.get(key)?.label ?? DEFAULT_CHAT_APP_LABELS[key] ?? key}
                  {t('agent.qa.planner.advancedSuffix')}
                </button>
              ))}
            </div>
          </div>
        ) : hasDecomposePair && scenes.some((scene) => scene.appKey === 'QUERY_DECOMPOSE') ? (
          <div className="s2-qa-stage-scenes">
            {scenes
              .filter((scene) => scene.appKey === 'QUERY_DECOMPOSE')
              .map(renderSceneCard)}
            <div className="s2-qa-advanced">
              <span className="s2-hint">{t('agent.qa.decompose.advancedHint')}</span>
              <button
                type="button"
                className="s2-link"
                onClick={() => setSelected('QUERY_DECOMPOSE_NECESSITY')}
              >
                {dirtyKeys.includes('QUERY_DECOMPOSE_NECESSITY') ? '● ' : ''}
                {t('agent.qa.decompose.advanced')}
              </button>
            </div>
          </div>
        ) : (
          <div className="s2-qa-stage-scenes">{scenes.map(renderSceneCard)}</div>
        )}
      </section>
    );
  };

  const branchScenes = CHAT_APP_BRANCH_GROUPS.flatMap((group) => visibleScenes(group.appKeys));
  const otherScenes = visibleScenes(
    orderedScenarios
      .map((scene) => scene.appKey)
      .filter(
        (key) =>
          !CHAT_APP_PIPELINE_GROUPS.some((group) => group.appKeys.includes(key)) &&
          !CHAT_APP_BRANCH_GROUPS.some((group) => group.appKeys.includes(key)),
      ),
  );
  const selectedTips = selectedScene ? getPromptVariableTips(selectedScene.appKey) : [];
  const promptFollowSystem = !selectedApp?.prompt.trim();

  return (
    <div className="s2-qa" data-testid="agent-qa-tab">
      {!editable && <p className="s2-hint">{t('agent.qa.readonly')}</p>}

      <div className="s2-qa-batchbar">
        <span className="s2-qa-batch-label">{t('agent.qa.batch.label')}</span>
        <BatchModelSelect
          llmOptions={llmOptions}
          disabled={!editable || saving}
          onApply={(modelId, scope) => {
            reportAction('agent.batch_model', 'success');
            onBatchApply(modelId, scope);
          }}
        />
      </div>

      {(loadedFromVersion !== undefined || dirtyKeys.length > 0) && editable && (
        <div className="s2-qa-notice" role="status">
          <span>
            {loadedFromVersion !== undefined && t('agent.qa.loaded', { version: loadedFromVersion })}
            {dirtyKeys.length > 0 &&
              t('agent.qa.dirty.notice', { count: dirtyKeys.length, scenes: dirtyKeys.length })}
          </span>
          <button type="button" className="s2-link" onClick={onResetVersioned}>
            {t('agent.qa.undo')}
          </button>
        </div>
      )}

      <div className="s2-qa-vertical">
        <section className="s2-card s2-qa-stepper-card">
          <div className="s2-qa-toolbar">
            <div>
              <h2 className="s2-qa-title">{t('agent.qa.pipeline.title')}</h2>
              <p className="s2-hint">{t('agent.qa.pipeline.hint')}</p>
            </div>
            <div className="s2-qa-filters">
              <div className="s2-qa-legend" aria-hidden="true">
                <span className="s2-qa-legend-item">
                  <span className="s2-qa-dot s2-qa-dot-on" />
                  {t('agent.qa.legend.enabled')}
                </span>
                <span className="s2-qa-legend-item">
                  <span className="s2-qa-dot s2-qa-dot-off" />
                  {t('agent.qa.legend.disabled')}
                </span>
                <span className="s2-badge s2-badge-accent">{t('agent.qa.legend.custom')}</span>
              </div>
              <input
                className="s2-input s2-qa-search"
                type="search"
                placeholder={t('agent.qa.search.placeholder')}
                aria-label={t('agent.qa.search.placeholder')}
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
              <label className="s2-field-check">
                <input
                  type="checkbox"
                  checked={onlyEnabled}
                  disabled={!editable}
                  aria-label={t('agent.qa.search.onlyEnabled')}
                  onChange={(event) => setOnlyEnabled(event.target.checked)}
                />
                <span className="s2-field-label">{t('agent.qa.search.onlyEnabled')}</span>
              </label>
            </div>
          </div>

          <div className="s2-qa-stepper">
            {CHAT_APP_PIPELINE_GROUPS.map((group, index) => renderStage(group, index))}
          </div>

          <div className="s2-qa-branches">
            <div className="s2-qa-branches-head">
              <button
                type="button"
                className="s2-link s2-qa-branches-toggle"
                aria-expanded={branchesOpen}
                onClick={() => setBranchesOpen((prev) => !prev)}
              >
                {branchesOpen ? '▾' : '▸'} {t('agent.qa.pipeline.branches')}
              </button>
              {!branchesOpen && (
                <span className="s2-hint">
                  {t('agent.qa.branches.summary', {
                    enabled: branchScenes.filter((scene) => config[scene.appKey]?.enable).length,
                    total: branchScenes.length + otherScenes.length,
                  })}
                </span>
              )}
            </div>
            {branchesOpen && (
              <div className="s2-qa-branches-grid">
                {CHAT_APP_BRANCH_GROUPS.map((group) => {
                  const scenes = visibleScenes(group.appKeys);
                  if (scenes.length === 0) {
                    return null;
                  }
                  return (
                    <section className="s2-qa-stage" key={group.title}>
                      <div className="s2-qa-stage-title">{group.title}</div>
                      <div className="s2-qa-stage-desc">{group.description}</div>
                      <div className="s2-qa-stage-scenes">{scenes.map(renderSceneCard)}</div>
                    </section>
                  );
                })}
                {otherScenes.length > 0 && (
                  <section className="s2-qa-stage">
                    <div className="s2-qa-stage-title">{t('agent.qa.pipeline.other')}</div>
                    <div className="s2-qa-stage-scenes">{otherScenes.map(renderSceneCard)}</div>
                  </section>
                )}
              </div>
            )}
          </div>
        </section>

        <div className="s2-qa-editor" data-testid="agent-qa-editor">
          {selectedScene && selectedApp ? (
            <>
              <div className="s2-qa-editor-head">
                <span className="s2-qa-stage-num">
                  {(() => {
                    const groupIndex = CHAT_APP_PIPELINE_GROUPS.findIndex((group) =>
                      group.appKeys.includes(selectedScene.appKey),
                    );
                    return groupIndex >= 0 ? formatPipelineStageNumber(groupIndex) : '·';
                  })()}
                </span>
                <div>
                  <div className="s2-qa-editor-title">
                    <span>{selectedScene.label}</span>
                    <span className="s2-qa-appkey">{selectedScene.appKey}</span>
                    {dirtyKeys.includes(selectedScene.appKey) && (
                      <span className="s2-badge s2-badge-warn">{t('agent.qa.dirty.tag')}</span>
                    )}
                  </div>
                  <p className="s2-hint">{selectedScene.description}</p>
                </div>
              </div>

              {selectedScene.appKey === 'SMALL_TALK' && smallTalk.smallTalkEnabled && (
                <div
                  className={smallTalk.hasDependencyIssue ? 's2-qa-alert-warn' : 's2-qa-alert-info'}
                  role="status"
                >
                  <p>{smallTalk.hasDependencyIssue ? t('agent.qa.dependency.notReady') : t('agent.qa.dependency.ready')}</p>
                  {smallTalk.hasDependencyIssue && <p className="s2-hint">{smallTalk.warningText}</p>}
                  {editable && (smallTalk.missingPlanner || smallTalk.missingIntercept) && (
                    <div className="s2-qa-alert-actions">
                      <button type="button" className="s2-btn" onClick={onPlannerPreset} data-testid="agent-qa-planner-preset">
                        {t('agent.qa.dependency.enable')}
                      </button>
                      <button type="button" className="s2-link" onClick={() => setSelected('QUERY_PLANNER')}>
                        {t('agent.qa.dependency.goto')}
                      </button>
                    </div>
                  )}
                </div>
              )}
              {isCorrectorMissingModel(selectedScene.appKey, config) && (
                <div className="s2-qa-alert-warn" role="status">
                  <p>{t('agent.qa.corrector.noModel')}</p>
                  <p className="s2-hint">{t('agent.qa.corrector.noModel.desc')}</p>
                </div>
              )}
              {isMemoryReviewMissingModel(selectedScene.appKey, config) && (
                <div className="s2-qa-alert-warn" role="status">
                  <p>{t('agent.qa.corrector.noModel')}</p>
                  <p className="s2-hint">{t('agent.qa.memoryReview.noModel.desc')}</p>
                </div>
              )}

              {INTERCEPT_KEYS.has(selectedScene.appKey) && (
                <label className="s2-field-check">
                  <input
                    type="checkbox"
                    className="s2-toggle"
                    role="switch"
                    checked={selectedApp.intercept === true}
                    disabled={!editable || saving}
                    aria-label={t('agent.qa.field.intercept')}
                    onChange={(event) => onPatchApp(selectedScene.appKey, { intercept: event.target.checked })}
                  />
                  <span className="s2-field-label">{t('agent.qa.field.intercept')}</span>
                </label>
              )}
              {selectedScene.appKey === 'DATA_INTERPRETER' && (
                <label className="s2-field">
                  <span className="s2-field-label">{t('agent.qa.field.resultCorrection')}</span>
                  <select
                    className="s2-input"
                    aria-label={t('agent.qa.field.resultCorrection')}
                    value={
                      selectedApp.resultCorrectionEnabled === true
                        ? 'ENABLED'
                        : selectedApp.resultCorrectionEnabled === false
                          ? 'DISABLED'
                          : 'FOLLOW_GLOBAL'
                    }
                    disabled={!editable || saving}
                    onChange={(event) =>
                      onPatchApp(selectedScene.appKey, {
                        resultCorrectionEnabled:
                          event.target.value === 'ENABLED'
                            ? true
                            : event.target.value === 'DISABLED'
                              ? false
                              : null,
                      })
                    }
                  >
                    <option value="FOLLOW_GLOBAL">{t('agent.qa.field.rc.follow')}</option>
                    <option value="ENABLED">{t('agent.qa.field.rc.enabled')}</option>
                    <option value="DISABLED">{t('agent.qa.field.rc.disabled')}</option>
                  </select>
                </label>
              )}
              {selectedScene.appKey === 'QUERY_DECOMPOSE_NECESSITY' && (
                <label className="s2-field-check">
                  <input
                    type="checkbox"
                    className="s2-toggle"
                    role="switch"
                    checked={selectedApp.enable}
                    disabled={!editable || saving}
                    aria-label={t('agent.qa.field.decomposeNecessity')}
                    onChange={(event) => onPatchApp(selectedScene.appKey, { enable: event.target.checked })}
                  />
                  <span className="s2-field-label">{t('agent.qa.field.decomposeNecessity')}</span>
                </label>
              )}

              <label className="s2-field">
                <span className="s2-field-label">{t('agent.qa.field.chatModel')}</span>
                <select
                  className="s2-input"
                  aria-label={`${selectedScene.label} ${t('agent.qa.field.chatModel')}`}
                  value={selectedApp.chatModelId ?? ''}
                  disabled={!editable || saving}
                  onChange={(event) =>
                    onPatchApp(selectedScene.appKey, {
                      chatModelId: event.target.value === '' ? null : Number(event.target.value),
                    })
                  }
                >
                  {INHERIT_MODEL_KEYS.has(selectedScene.appKey) && (
                    <option value="">{t('agent.qa.field.chatModel.inherit')}</option>
                  )}
                  {selectedApp.chatModelId !== null &&
                    !llmOptions.some((opt) => opt.id === selectedApp.chatModelId) && (
                      <option value={selectedApp.chatModelId}>
                        #{selectedApp.chatModelId}
                      </option>
                    )}
                  {llmOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.name ?? `#${opt.id}`}
                    </option>
                  ))}
                </select>
              </label>

              {selectedScene.appKey === 'S2SQL_PARSER' && (
                <>
                  <label className="s2-field">
                    <span className="s2-field-label">{t('agent.qa.field.sc')}</span>
                    <input
                      className="s2-input"
                      type="number"
                      min={1}
                      max={10}
                      step={1}
                      placeholder={t('agent.qa.field.temp.inherit')}
                      aria-label={t('agent.qa.field.sc')}
                      value={selectedApp.selfConsistencyNumber ?? ''}
                      disabled={!editable || saving}
                      onChange={(event) =>
                        onPatchApp(selectedScene.appKey, {
                          selfConsistencyNumber:
                            event.target.value === '' ? null : Math.trunc(Number(event.target.value)),
                        })
                      }
                    />
                  </label>
                  {(selectedApp.selfConsistencyNumber ?? 0) > 1 && (
                    <p className="s2-qa-sc-hint" role="note">
                      {t('agent.qa.field.scHint', { n: selectedApp.selfConsistencyNumber ?? 0 })}
                    </p>
                  )}
                  <label className="s2-field">
                    <span className="s2-field-label">{t('agent.qa.field.temp')}</span>
                    <input
                      className="s2-input"
                      type="number"
                      min={0}
                      max={1}
                      step={0.1}
                      placeholder={t('agent.qa.field.temp.inherit')}
                      aria-label={t('agent.qa.field.temp')}
                      value={selectedApp.temperature ?? ''}
                      disabled={!editable || saving}
                      onChange={(event) =>
                        onPatchApp(selectedScene.appKey, {
                          temperature: event.target.value === '' ? null : Number(event.target.value),
                        })
                      }
                    />
                  </label>
                </>
              )}

              {!isPlannerScene(selectedScene.appKey) && (
                <div className="s2-field">
                  <div className="s2-qa-prompt-toolbar">
                    <span className="s2-field-label">{t('agent.qa.prompt.label')}</span>
                    <span className={promptFollowSystem ? 's2-qa-prompt-tag-follow' : 's2-qa-prompt-tag-custom'}>
                      {promptFollowSystem ? t('agent.qa.prompt.follow') : t('agent.qa.prompt.customized')}
                    </span>
                    {editable && !promptFollowSystem && (
                      <button
                        type="button"
                        className="s2-link"
                        onClick={() => patchPrompt(selectedScene.appKey, '')}
                      >
                        {t('agent.qa.prompt.reset')}
                      </button>
                    )}
                    {editable && promptFollowSystem && selectedScene.defaultPrompt && (
                      <button
                        type="button"
                        className="s2-link"
                        onClick={() => patchPrompt(selectedScene.appKey, selectedScene.defaultPrompt)}
                      >
                        {t('agent.qa.prompt.loadTemplate')}
                      </button>
                    )}
                  </div>
                  <textarea
                    className="s2-input s2-textarea"
                    rows={10}
                    placeholder={t('agent.qa.prompt.followHint')}
                    aria-label={`${selectedScene.label} ${t('agent.qa.prompt.label')}`}
                    value={selectedApp.prompt}
                    disabled={!editable || saving}
                    onChange={(event) => patchPrompt(selectedScene.appKey, event.target.value)}
                  />
                  <details className="s2-qa-tips">
                    <summary>{t('agent.qa.prompt.variables')}</summary>
                    {selectedTips.map((tip) => (
                      <div key={tip}>{tip}</div>
                    ))}
                  </details>
                </div>
              )}

              {isCreate && editable && (
                <div className="s2-editor-foot">
                  <button
                    type="button"
                    className="s2-btn"
                    disabled={saving}
                    onClick={onSaveActivate}
                  >
                    {saving ? t('agent.editor.saving') : t('agent.qa.create.save')}
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="s2-hint">{t('agent.qa.editor.selectHint')}</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** 批量设置模型条(Ⓤ):选模型→应用到已启用/全部;纯客户端改草稿(任务包 §0.b-6)。 */
function BatchModelSelect(props: {
  llmOptions: AgentLlmOption[];
  disabled: boolean;
  onApply: (modelId: number, scope: 'enabled' | 'all') => void;
}) {
  const { llmOptions, disabled, onApply } = props;
  const [modelId, setModelId] = useState('');
  const parsed = modelId === '' ? null : Number(modelId);
  return (
    <div className="s2-qa-batch-controls">
      <select
        className="s2-input"
        aria-label={t('agent.qa.batch.placeholder')}
        value={modelId}
        disabled={disabled}
        onChange={(event) => setModelId(event.target.value)}
      >
        <option value="">{t('agent.qa.batch.placeholder')}</option>
        {llmOptions.map((opt) => (
          <option key={opt.id} value={opt.id ?? ''}>
            {opt.name ?? `#${opt.id}`}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="s2-btn s2-btn-secondary"
        disabled={disabled || parsed === null}
        onClick={() => parsed !== null && onApply(parsed, 'enabled')}
      >
        {t('agent.qa.batch.enabled')}
      </button>
      <button
        type="button"
        className="s2-btn s2-btn-secondary"
        disabled={disabled || parsed === null}
        onClick={() => parsed !== null && onApply(parsed, 'all')}
      >
        {t('agent.qa.batch.all')}
      </button>
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default AgentQaTab;
