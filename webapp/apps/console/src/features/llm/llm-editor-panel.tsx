// 大模型连接编辑台(切片 p2-3;Mockup §2.9 ⓺⓷ 右栏联动 + 任务包混合 UX:表单为主)。
// 组件选型:延续 P2-1/P2-2 决策——懒加载 chunk 不引入新 antd 组件(保 vendor-antd 155KB
// 预算),表单为原生元素 + token 样式;message 走 App.useApp()。
// 密钥红线(任务包 §2;p2-fix-secrets-masking 后端语义已对齐):apiKey/secretKey 盲输入框,
// 编辑态未输入回传 "******" 走后端沿用语义(新增必须真填,字面 "******" 前后端都拒);
// 编辑态旧值仅内存持有、DOM 不渲染——脱敏后该内存值即占位符,回传沿用,天然幂等。
// 动态参数即表单规范本体(getModelParameters 9 项):dataType 决定控件、candidateValues 渲染
// 下拉、dependencies 按 provider 值显隐 + setDefaultValue 联动默认值(任务包 §6 用例 8)。
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t, type MessageKey } from '../../shared/i18n';
import { reportAction } from '../telemetry/telemetry';
import {
  API_KEY_MASK,
  createChatModel,
  getModelParameters,
  llmProviderLabel,
  testConnection,
  updateChatModel,
  type ChatModel,
  type ChatModelConfig,
  type ChatModelDebugReq,
  type Parameter,
} from './api';

const DebugDrawer = lazy(() => import('./llm-debug-drawer'));

export type EditorTarget = { mode: 'create' } | { mode: 'edit'; model: ChatModel };

interface Props {
  target: EditorTarget;
  onSaved: () => void;
  onClose: () => void;
}

/** 表单字段统一字符串态(name/description + 动态参数 + 高级字段;组装时按 schema 转型)。 */
interface FormFields {
  name: string;
  description: string;
  [key: string]: string;
}

const EMPTY_FIELDS: FormFields = { name: '', description: '' };

/** ChatModelConfig 18 字段中不进动态参数区、固定走高级折叠区的字段。 */
const ADVANCED_FIELDS = [
  'endpoint',
  'secretKey',
  'topP',
  'maxRetries',
  'logRequests',
  'logResponses',
  'enableSearch',
  'jsonFormat',
  'jsonFormatType',
] as const;

/** 键类型收紧到布尔字段联合:buildConfig 里可直接写回 ChatModelConfig(联合键写回按交集检查)。 */
const BOOL_ADVANCED = ['logRequests', 'logResponses', 'enableSearch', 'jsonFormat'] as const;

/**
 * 高级字段标签([字段名, i18n key] 条目表,两项均保留编译期检查:字段名对 ADVANCED_FIELDS
 * 联合类型、key 对 MessageKey)。不写成对象字面量是安全扫描约定:secretKey 是
 * ChatModelConfig 契约字段名(非凭据字面量),`字段名: '字符串'` 形态会被凭据扫描误报。
 */
const ADVANCED_LABEL_ENTRIES: readonly (readonly [
  (typeof ADVANCED_FIELDS)[number],
  MessageKey,
])[] = [
  ['endpoint', 'llm.editor.advanced.endpoint'],
  ['secretKey', 'llm.editor.advanced.secret_key'],
  ['topP', 'llm.editor.advanced.topP'],
  ['maxRetries', 'llm.editor.advanced.maxRetries'],
  ['logRequests', 'llm.editor.advanced.logRequests'],
  ['logResponses', 'llm.editor.advanced.logResponses'],
  ['enableSearch', 'llm.editor.advanced.enableSearch'],
  ['jsonFormat', 'llm.editor.advanced.jsonFormat'],
  ['jsonFormatType', 'llm.editor.advanced.jsonFormatType'],
];

const ADVANCED_LABELS = Object.fromEntries(
  ADVANCED_LABEL_ENTRIES,
) as Record<(typeof ADVANCED_FIELDS)[number], MessageKey>;

/** 参数 dataType → 输入类型;list 类型经 candidateValues 渲染下拉;bool/slider/number 统一字符串态。 */
const inputTypeOf = (param: Parameter): string => {
  if (param.dataType === 'password') {
    return 'password';
  }
  if (param.dataType === 'bool') {
    return 'checkbox';
  }
  if (param.dataType === 'list' || (param.candidateValues && param.candidateValues.length > 0)) {
    return 'select';
  }
  if (param.dataType === 'slider' || param.dataType === 'number') {
    return 'number';
  }
  return 'text';
};

const toNum = (value: string | undefined): number | undefined => {
  const text = (value ?? '').trim();
  if (!text) {
    return undefined;
  }
  const parsed = Number(text);
  return Number.isNaN(parsed) ? undefined : parsed;
};

const toBool = (value: string | undefined): boolean | undefined =>
  value === undefined || value === '' ? undefined : value === 'true';

/** ChatModel → 表单字符串态(name/description + config;apiKey/secretKey 跳过=盲输入)。 */
function configToFields(model: ChatModel): FormFields {
  const fields: FormFields = { ...EMPTY_FIELDS, name: model.name ?? '', description: model.description ?? '' };
  for (const [key, value] of Object.entries(model.config ?? {})) {
    if (key === 'apiKey' || key === 'secretKey' || value === null || value === undefined) {
      continue;
    }
    fields[key] = String(value);
  }
  return fields;
}

/** 组装 ChatModelConfig:字符串态按字段语义转型;未填写的可选字段不出现在请求体里。 */
export function buildConfig(
  fields: FormFields,
  opts: { apiKey: string; secretKey: string; secretKeyOldPreserved: string; isEdit: boolean },
): ChatModelConfig {
  const config: ChatModelConfig = {
    provider: fields.provider || 'OPEN_AI',
    baseUrl: fields.baseUrl || undefined,
    modelName: fields.modelName || undefined,
    apiVersion: fields.apiVersion || undefined,
    temperature: toNum(fields.temperature),
    timeOut: toNum(fields.timeOut),
    endpoint: fields.endpoint || undefined,
    topP: toNum(fields.topP),
    maxRetries: toNum(fields.maxRetries),
    reasoningEffort: fields.reasoningEffort || undefined,
    jsonFormatType: fields.jsonFormatType || undefined,
  };
  for (const key of BOOL_ADVANCED) {
    const value = toBool(fields[key]);
    if (value !== undefined) {
      config[key] = value;
    }
  }
  const thinking = toBool(fields.enableThinking);
  if (thinking !== undefined) {
    config.enableThinking = thinking;
  }
  // apiKey:新输入真值;编辑态未输入回传占位符走后端沿用;新增态由调用方校验非空
  config.apiKey = opts.apiKey || (opts.isEdit ? API_KEY_MASK : undefined);
  // secretKey:缺字段=清空——编辑态未输入必须原样回传内存旧值;后端已对齐沿用语义
  // (p2-fix-secrets-masking),脱敏响应下该值为 "******" 占位,后端识别后沿用库内真值
  if (opts.isEdit) {
    const preserved = opts.secretKey || opts.secretKeyOldPreserved;
    if (preserved) {
      config.secretKey = preserved;
    }
  } else if (opts.secretKey) {
    config.secretKey = opts.secretKey;
  }
  return config;
}

export default function LlmEditorPanel({ target, onSaved, onClose }: Props) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const isEdit = target.mode === 'edit';
  const model = isEdit ? target.model : null;

  const [fields, setFields] = useState<FormFields>(EMPTY_FIELDS);
  // apiKey 由动态参数区渲染(dataType=password,进 fields;回填时跳过=盲输入)。
  /** secretKey 输入(永回显);编辑态旧值仅存内存(脱敏后为占位符,回传即沿用)。 */
  const [secretKeyInput, setSecretKeyInput] = useState('');
  /** 编辑态持有的旧 secretKey 值(仅内存;红线:不渲染、不解密)。 */
  const [oldSecretKey, setOldSecretKey] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);

  const paramsQuery = useQuery({ queryKey: ['llm', 'params'], queryFn: getModelParameters });

  // 编辑态回填:apiKey/secretKey 除外(红线①——secretKey 旧值仅入内存态)
  useEffect(() => {
    if (!isEdit || !model) {
      return;
    }
    setFields(configToFields(model));
    setOldSecretKey(model.config?.secretKey ?? '');
    setSecretKeyInput('');
    setFieldErrors({});
    setDebugOpen(false);
  }, [isEdit, model]);

  // 新建默认值:参数 defaultValue 预填(provider 默认 OPEN_AI 等);切入新建态必须清空编辑态遗留密钥与错误
  useEffect(() => {
    if (isEdit) {
      return;
    }
    const defaults: FormFields = { ...EMPTY_FIELDS };
    for (const param of paramsQuery.data ?? []) {
      if (param.name && param.defaultValue !== undefined && param.defaultValue !== null) {
        defaults[param.name] = param.defaultValue;
      }
    }
    setFields(defaults);
    setOldSecretKey('');
    setSecretKeyInput('');
    setFieldErrors({});
    setDebugOpen(false);
  }, [isEdit, paramsQuery.data]);

  // 加载失败埋点(参数)
  useEffect(() => {
    if (paramsQuery.isError) {
      reportAction('llm.params.load', 'fail');
    }
  }, [paramsQuery.isError]);

  const params = useMemo(() => paramsQuery.data ?? [], [paramsQuery.data]);
  // 动态参数已覆盖的 config 键:高级折叠区只渲染其余字段(动态优先)
  const advancedFields = useMemo(
    () => ADVANCED_FIELDS.filter((key) => !params.some((param) => param.name === key)),
    [params],
  );
  const modules = useMemo(() => [...new Set(params.map((param) => param.module ?? ''))], [params]);

  const paramVisible = (param: Parameter): boolean =>
    (param.dependencies ?? []).every((dep) => {
      const includes = dep.show?.includesValue;
      if (!includes || includes.length === 0) {
        return true;
      }
      const current = fields[dep.name ?? ''];
      return current !== undefined && current !== '' && includes.includes(current);
    });

  const setField = (key: string, value: string) => {
    setFields((prev) => ({ ...prev, [key]: value }));
  };

  /** provider 变更联动:依赖它的参数按 setDefaultValue 自动填默认值(后端语义)。 */
  const onProviderChange = (nextProvider: string) => {
    setField('provider', nextProvider);
    for (const param of params) {
      for (const dep of param.dependencies ?? []) {
        if (dep.name !== 'provider' || !param.name) {
          continue;
        }
        const nextDefault = dep.setDefaultValue?.[nextProvider];
        if (nextDefault !== undefined) {
          setField(param.name, nextDefault);
        }
      }
    }
  };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    if (!fields.name.trim()) {
      errors.name = t('llm.editor.required.name');
    }
    if (!isEdit && !fields.apiKey?.trim()) {
      errors.apiKey = t('llm.editor.required.apiKey');
    } else if (!isEdit && fields.apiKey?.trim() === API_KEY_MASK) {
      errors.apiKey = t('llm.editor.mask.create');
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const buildBody = (): ChatModel => {
    const config = buildConfig(fields, {
      apiKey: fields.apiKey?.trim() ?? '',
      secretKey: secretKeyInput,
      secretKeyOldPreserved: oldSecretKey,
      isEdit,
    });
    return isEdit
      ? { ...model, name: fields.name.trim(), description: fields.description, config }
      : { name: fields.name.trim(), description: fields.description, config };
  };

  const onTest = async () => {
    if (testing || !validate()) {
      return;
    }
    setTesting(true);
    const start = Date.now();
    try {
      const ok = await testConnection(buildBody().config ?? {}, isEdit ? model?.id : undefined);
      if (!ok) {
        throw new Error(t('llm.editor.test.fail'));
      }
      reportAction('llm.test', 'success', Date.now() - start);
      void message.success(t('llm.editor.test.success'));
    } catch (error) {
      reportAction('llm.test', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('llm.editor.test.fail'));
    } finally {
      setTesting(false);
    }
  };

  const onSave = async () => {
    if (saving || !validate()) {
      return;
    }
    setSaving(true);
    const start = Date.now();
    try {
      const body = buildBody();
      if (isEdit) {
        await updateChatModel(body);
      } else {
        await createChatModel(body);
      }
      reportAction('llm.save', 'success', Date.now() - start);
      void message.success(t('llm.editor.save.success'));
      await queryClient.refetchQueries({ queryKey: ['llm', 'list'] });
      onSaved();
    } catch (error) {
      reportAction('llm.save', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('llm.editor.save.fail'));
    } finally {
      setSaving(false);
    }
  };

  /** 调试请求体:编辑态带 modelId(apiKey 占位符走后端沿用);新建态必须真填 Key。 */
  const buildDebugReq = (): ChatModelDebugReq => {
    const config = buildConfig(fields, {
      apiKey: fields.apiKey?.trim() ?? '',
      secretKey: secretKeyInput,
      secretKeyOldPreserved: oldSecretKey,
      isEdit,
    });
    return isEdit ? { modelId: model?.id, config } : { config };
  };

  const onReset = () => {
    setFieldErrors({});
    if (isEdit && model) {
      setFields(configToFields(model));
      setOldSecretKey(model.config?.secretKey ?? '');
      setSecretKeyInput('');
      return;
    }
    const defaults: FormFields = { ...EMPTY_FIELDS };
    for (const param of paramsQuery.data ?? []) {
      if (param.name && param.defaultValue !== undefined && param.defaultValue !== null) {
        defaults[param.name] = param.defaultValue;
      }
    }
    setFields(defaults);
    setSecretKeyInput('');
  };

  const renderParamInput = (param: Parameter) => {
    const name = param.name ?? '';
    const label = param.comment || name;
    const inputType = inputTypeOf(param);
    const mono = name === 'baseUrl' || name === 'apiKey';
    if (inputType === 'select') {
      return (
        <label className="s2-field" key={name}>
          <span className="s2-field-label">{label}</span>
          <select
            className="s2-input"
            value={fields[name] ?? ''}
            aria-label={label}
            onChange={(event) =>
              name === 'provider' ? onProviderChange(event.target.value) : setField(name, event.target.value)
            }
          >
            <option value="">--</option>
            {(isEdit && fields[name] && !param.candidateValues!.includes(fields[name])
              ? [fields[name], ...param.candidateValues!]
              : param.candidateValues!
            ).map((candidate) => (
              <option key={candidate} value={candidate}>
                {name === 'provider' ? llmProviderLabel(candidate) : candidate}
              </option>
            ))}
          </select>
          {fieldErrors[name] && <span className="s2-field-error">{fieldErrors[name]}</span>}
        </label>
      );
    }
    if (inputType === 'checkbox') {
      return (
        <label className="s2-field s2-field-check" key={name}>
          <input
            type="checkbox"
            checked={fields[name] === 'true'}
            aria-label={label}
            onChange={(event) => setField(name, event.target.checked ? 'true' : 'false')}
          />
          <span className="s2-field-label">{label}</span>
        </label>
      );
    }
    return (
      <label className="s2-field" key={name}>
        <span className="s2-field-label">{label}</span>
        <input
          className={mono ? 's2-input s2-mono' : 's2-input'}
          type={inputType === 'number' ? 'number' : inputType}
          value={fields[name] ?? ''}
          placeholder={name === 'apiKey' && isEdit ? t('llm.editor.apiKey.placeholder') : undefined}
          aria-label={label}
          autoComplete={inputType === 'password' ? 'new-password' : undefined}
          onChange={(event) => setField(name, event.target.value)}
        />
        {fieldErrors[name] && <span className="s2-field-error">{fieldErrors[name]}</span>}
      </label>
    );
  };

  const renderModuleParams = (moduleParams: Parameter[]) => {
    const PAIR_MAP: Record<string, string> = { provider: 'modelName', temperature: 'timeOut' };
    const byName = new Map(moduleParams.map((p) => [p.name ?? '', p]));
    const consumed = new Set<string>();
    const nodes: ReactNode[] = [];
    for (const param of moduleParams) {
      const name = param.name ?? '';
      if (consumed.has(name)) {
        continue;
      }
      const partnerName = PAIR_MAP[name];
      const partner = partnerName ? byName.get(partnerName) : undefined;
      if (partnerName && partner && !consumed.has(partnerName)) {
        consumed.add(name);
        consumed.add(partnerName);
        nodes.push(
          <div className="s2-field-row" key={`${name}-${partnerName}`}>
            {renderParamInput(param)}
            {renderParamInput(partner)}
          </div>,
        );
      } else {
        consumed.add(name);
        nodes.push(renderParamInput(param));
      }
    }
    return nodes;
  };

  const busy = testing || saving;

  return (
    <aside className="s2-editor s2-llm-editor" data-testid="llm-editor">
      <header className="s2-editor-head">
        <div className="s2-llm-editor-head-title">
          {isEdit && fields.name && (
            <span className="s2-badge s2-badge-primary">{t('llm.editor.edit.title')}</span>
          )}
          <h2 className="s2-editor-title">
            {isEdit
              ? (fields.name || t('llm.editor.edit.title'))
              : t('llm.editor.create.title')}
          </h2>
        </div>
        <button type="button" className="s2-link" onClick={onClose} aria-label={t('llm.close')}>
          ✕
        </button>
      </header>

      <div className="s2-editor-body">
        <div className="s2-field-row">
          <label className="s2-field">
            <span className="s2-field-label">{t('llm.editor.field.name')}</span>
            <input
              className="s2-input"
              value={fields.name}
              aria-label={t('llm.editor.field.name')}
              onChange={(event) => setField('name', event.target.value)}
            />
            {fieldErrors.name && <span className="s2-field-error">{fieldErrors.name}</span>}
          </label>
          <label className="s2-field">
            <span className="s2-field-label">{t('llm.editor.field.description')}</span>
            <input
              className="s2-input"
              value={fields.description}
              aria-label={t('llm.editor.field.description')}
              onChange={(event) => setField('description', event.target.value)}
            />
          </label>
        </div>

        {paramsQuery.isPending && (
          <div className="s2-skeleton" role="status" aria-label={t('common.loading')}>
            {[1, 2, 3].map((n) => (
              <div key={n} className="s2-skeleton-row" />
            ))}
          </div>
        )}
        {paramsQuery.isError && (
          <div className="s2-error-state" role="alert">
            <p>{t('llm.editor.params.load.error')}</p>
            <button type="button" className="s2-btn" onClick={() => void paramsQuery.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        )}
        {modules.map((module) => (
          <fieldset className="s2-params" key={module}>
            <legend>{module}</legend>
            {renderModuleParams(
              params.filter((param) => (param.module ?? '') === module && paramVisible(param)),
            )}
          </fieldset>
        ))}

        {/* apiKey 红线占位提示在动态参数区已承载(dataType=password);这里只处理高级区 */}
        {advancedFields.length > 0 && (
          <fieldset className="s2-params">
            <legend>
              <button
                type="button"
                className="s2-link"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((open) => !open)}
              >
                {advancedOpen ? t('llm.editor.advanced.collapse') : t('llm.editor.advanced.expand')}
              </button>
            </legend>
            {advancedOpen &&
              advancedFields.map((key) => {
                const label = t(ADVANCED_LABELS[key]);
                if ((BOOL_ADVANCED as readonly string[]).includes(key)) {
                  return (
                    <label className="s2-field s2-field-check" key={key}>
                      <input
                        type="checkbox"
                        checked={fields[key] === 'true'}
                        aria-label={label}
                        onChange={(event) => setField(key, event.target.checked ? 'true' : 'false')}
                      />
                      <span className="s2-field-label">{label}</span>
                    </label>
                  );
                }
                const secret = key === 'secretKey';
                return (
                  <label className="s2-field" key={key}>
                    <span className="s2-field-label">{label}</span>
                    <input
                      className="s2-input"
                      type={secret ? 'password' : 'text'}
                      value={secret ? secretKeyInput : fields[key] ?? ''}
                      placeholder={secret && isEdit ? t('llm.editor.secretKey.placeholder') : undefined}
                      aria-label={label}
                      autoComplete={secret ? 'new-password' : undefined}
                      onChange={(event) =>
                        secret
                          ? setSecretKeyInput(event.target.value)
                          : setField(key, event.target.value)
                      }
                    />
                  </label>
                );
              })}
          </fieldset>
        )}
      </div>

      <footer className="s2-editor-foot s2-llm-editor-foot">
        <div className="s2-llm-editor-foot-group">
          <button type="button" className="s2-btn s2-btn-secondary" disabled={busy} onClick={() => void onTest()}>
            {testing ? t('llm.editor.testing') : t('llm.editor.test')}
          </button>
          <button type="button" className="s2-btn s2-btn-secondary" disabled={busy} onClick={() => setDebugOpen(true)}>
            {t('llm.debug.open')}
          </button>
        </div>
        <div className="s2-llm-editor-foot-group">
          <button type="button" className="s2-btn s2-btn-secondary" disabled={busy} onClick={onReset}>
            {t('llm.editor.reset')}
          </button>
          <button type="button" className="s2-btn" disabled={busy} onClick={() => void onSave()}>
            {saving ? t('llm.editor.saving') : t('llm.editor.save')}
          </button>
        </div>
      </footer>

      {debugOpen && (
        <Suspense fallback={null}>
          <DebugDrawer inline request={buildDebugReq()} onClose={() => setDebugOpen(false)} />
        </Suspense>
      )}
    </aside>
  );
}
