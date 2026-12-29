// 数源编辑台(切片 p2-2;Mockup §2.8 右栏联动 + §2.10 SQL 抽屉入口)。
// 组件选型:延续 P2-1 决策——懒加载 chunk 不引入新 antd 组件(保 vendor-antd 155KB 预算),
// 表单为原生元素 + token 样式;message 走 App.useApp()。
// 密码红线(任务包 §2;p2-fix-secrets-masking 更新语义):不回显、不持有旧密文;
// 编辑态留空 → 回传 "******" 占位(后端沿用库内密文)、新建态必填;不实现解密;
// 新密码经 password.ts 的后端兼容 ECB 加密。
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { TagInputBox } from '../../shared/ui/tag-input-box';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../shared/i18n';
import { reportAction } from '../telemetry/telemetry';
import {
  getDatabaseCandidateUsers,
  getDatabaseDetail,
  getDatabaseParameters,
  saveDatabase,
  testConnect,
  type DatabaseReq,
  type DatabaseResp,
} from './api';
import { encryptPassword } from './password';
import { PASSWORD_MASK } from './constants';

const SqlDrawer = lazy(() => import('./database-sql-drawer'));

export type EditorTarget = { mode: 'create' } | { mode: 'edit'; id: number };

interface Props {
  target: EditorTarget;
  connections?: Array<{ id?: number; name?: string; type?: string }>;
  onSaved: () => void;
  onClose: () => void;
}

/** 表单字段集(密码独立管理,不进本对象)。 */
interface FormFields {
  name: string;
  type: string;
  host: string;
  port: string;
  version: string;
  username: string;
  database: string;
  schema: string;
  url: string;
  description: string;
  [key: string]: string; // 动态参数字段
}

const EMPTY_FIELDS: FormFields = {
  name: '',
  type: '',
  host: '',
  port: '',
  version: '',
  username: '',
  database: '',
  schema: '',
  url: '',
  description: '',
};

/** 核心字段集:动态参数里同名的不再渲染(值由核心表单承载;密码独立管理,也属核心)。 */
const CORE_KEYS = new Set([...Object.keys(EMPTY_FIELDS), 'password']);

function buildFieldsFromDetail(detail: DatabaseResp): FormFields {
  const nextFields: FormFields = {
    ...EMPTY_FIELDS,
    name: detail.name ?? '',
    type: detail.type ?? '',
    host: detail.host ?? '',
    port: detail.port ?? '',
    version: detail.version ?? '',
    username: detail.username ?? '',
    database: detail.database ?? '',
    schema: detail.schema ?? '',
    url: detail.url ?? '',
    description: detail.description ?? '',
  };
  const detailRecord = detail as Record<string, unknown>;
  for (const [key, value] of Object.entries(detailRecord)) {
    if (
      key === 'password' ||
      key in EMPTY_FIELDS ||
      value === null ||
      value === undefined ||
      typeof value === 'object'
    ) {
      continue;
    }
    nextFields[key] = String(value);
  }
  return nextFields;
}

export default function DatabaseEditorPanel({ target, connections, onSaved, onClose }: Props) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const [fields, setFields] = useState<FormFields>(EMPTY_FIELDS);
  const [admins, setAdmins] = useState<string[]>([]);
  const [viewers, setViewers] = useState<string[]>([]);
  const [passwordInput, setPasswordInput] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sqlOpen, setSqlOpen] = useState(false);
  const [resetSeq, setResetSeq] = useState(0);
  // 编辑基线(backend-fix-plan B1-2 一致性守卫的前端镜像):留空沿用密码时改
  // type/url/username 会被后端拒,提前在前端拦截并聚焦密码框
  const baselineRef = useRef<{ type: string; username: string; url: string } | null>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  const isEdit = target.mode === 'edit';
  const editId = target.mode === 'edit' ? target.id : null;
  const detailQuery = useQuery({
    queryKey: ['database', 'detail', editId],
    queryFn: () => getDatabaseDetail((target as { id: number }).id),
    enabled: isEdit,
  });
  const paramsQuery = useQuery({ queryKey: ['database', 'params'], queryFn: getDatabaseParameters });
  const usersQuery = useQuery({
    queryKey: ['database', 'candidateUsers'],
    queryFn: getDatabaseCandidateUsers,
    staleTime: 60_000,
  });
  const userOptions = useMemo(
    () =>
      (usersQuery.data ?? [])
        .filter((u): u is { name: string; displayName?: string } => Boolean(u.name))
        .map((u) => ({
          value: u.name,
          label: u.displayName ? `${u.displayName} (${u.name})` : u.name,
        })),
    [usersQuery.data],
  );

  // 切换新建/不同数源行时立即重置表单与密码基线，避免加载中或失败态残留上一数源字段
  useEffect(() => {
    setFields(EMPTY_FIELDS);
    setAdmins([]);
    setViewers([]);
    setPasswordInput('');
    setFieldErrors({});
    setSqlOpen(false);
    baselineRef.current = null;
  }, [isEdit, editId]);

  const applyDetail = useCallback((detail: DatabaseResp) => {
    setFields(buildFieldsFromDetail(detail));
    setAdmins(detail.admins ?? []);
    setViewers(detail.viewers ?? []);
    setPasswordInput('');
    setFieldErrors({});
    baselineRef.current = {
      type: detail.type ?? '',
      username: detail.username ?? '',
      url: detail.url ?? '',
    };
  }, []);

  // 详情回填:密码除外(红线①);响应里的密码字段(脱敏后为占位符)一律不进内存/DOM
  useEffect(() => {
    const detail = detailQuery.data;
    if (!isEdit || !detail) {
      return;
    }
    applyDetail(detail);
  }, [isEdit, detailQuery.data, applyDetail]);

  const onReset = () => {
    setResetSeq((n) => n + 1);
    if (isEdit && detailQuery.data) {
      applyDetail(detailQuery.data);
      return;
    }
    setFields(EMPTY_FIELDS);
    setAdmins([]);
    setViewers([]);
    setPasswordInput('');
    setFieldErrors({});
  };

  // 加载失败埋点(详情)
  useEffect(() => {
    if (detailQuery.isError) {
      reportAction('database.detail.load', 'fail');
    }
  }, [detailQuery.isError]);

  const typeOptions = useMemo(() => Object.keys(paramsQuery.data ?? {}), [paramsQuery.data]);
  // 动态参数与核心字段同名的不重复渲染(url/username 等已由核心表单承载,值随 buildBody 上送)
  const dynamicParams = useMemo(
    () =>
      (paramsQuery.data?.[fields.type] ?? []).filter(
        (param) => param.name !== undefined && !CORE_KEYS.has(param.name),
      ),
    [paramsQuery.data, fields.type],
  );

  const setField = (key: string, value: string) => {
    setFields((prev) => ({ ...prev, [key]: value }));
  };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    const requiredCore: Array<[string, string]> = [
      ['name', t('database.editor.field.name')],
      ['type', t('database.editor.field.type')],
    ];
    for (const [key, label] of requiredCore) {
      if (!fields[key]?.trim()) {
        errors[key] = t('database.editor.required', { name: label });
      }
    }
    // 新建必须真值密码(后端对新建空密码直接拒;编辑态留空走后端沿用语义)
    if (!isEdit && !passwordInput.trim()) {
      errors.password = t('database.editor.required', {
        name: t('database.editor.field.password'),
      });
    }
    // B1-2 一致性守卫镜像:编辑态留空沿用 + type/url/username 相对基线变更
    // → 后端会拒(「旧密码+新地址」外带通道),前端提前拦截并聚焦密码框;
    // 输入新密码则走显式改密路径,允许变更连接信息
    if (isEdit && !passwordInput.trim()) {
      const baseline = baselineRef.current;
      if (baseline
          && (fields.url !== baseline.url
            || fields.username !== baseline.username
            || fields.type !== baseline.type)) {
        errors.password = t('database.editor.password.reenter');
        passwordInputRef.current?.focus();
      }
    }
    for (const param of dynamicParams) {
      const name = param.name ?? '';
      if (param.require && !fields[name]?.trim()) {
        errors[name] = param.comment || name;
      }
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  /** 组装请求体。密码:新输入 → 加密;编辑态留空 → "******" 占位(后端沿用库内密文);
   * 新建态经必填校验才会到这里。 */
  const buildBody = (): DatabaseReq => {
    const core: DatabaseReq = {
      name: fields.name.trim(),
      type: fields.type,
      host: fields.host,
      port: fields.port,
      version: fields.version,
      username: fields.username,
      database: fields.database,
      schema: fields.schema,
      url: fields.url,
      description: fields.description,
    };
    if (admins.length > 0 || (isEdit && detailQuery.data?.admins !== undefined)) {
      core.admins = admins;
    }
    if (viewers.length > 0 || (isEdit && detailQuery.data?.viewers !== undefined)) {
      core.viewers = viewers;
    }
    const bodyRecord = core as Record<string, unknown>;
    for (const param of dynamicParams) {
      const name = param.name;
      if (name && name !== 'password' && fields[name] !== undefined && fields[name] !== '') {
        bodyRecord[name] = fields[name];
      }
    }
    if (isEdit) {
      const detail = detailQuery.data;
      core.id = (target as { id: number }).id;
      if (detail && detail.isOpen !== undefined) {
        core.isOpen = detail.isOpen;
      }
      // p2-fix-secrets-masking:前端不再持有旧密文,留空语义改由占位符 + 后端沿用承接
      core.password = passwordInput ? encryptPassword(passwordInput) : PASSWORD_MASK;
    } else if (passwordInput) {
      core.password = encryptPassword(passwordInput);
    }
    return core;
  };

  const onTest = async () => {
    if (testing || !validate()) {
      return;
    }
    setTesting(true);
    const start = Date.now();
    try {
      const ok = await testConnect(buildBody());
      if (!ok) {
        throw new Error(t('database.editor.test.fail'));
      }
      reportAction('database.test', 'success', Date.now() - start);
      void message.success(t('database.editor.test.success'));
    } catch (error) {
      reportAction('database.test', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('database.editor.test.fail'));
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
      await saveDatabase(buildBody());
      reportAction('database.save', 'success', Date.now() - start);
      void message.success(t('database.editor.save.success'));
      if (editId !== null) {
        void queryClient.invalidateQueries({ queryKey: ['database', 'detail', editId] });
      }
      await queryClient.refetchQueries({ queryKey: ['database', 'list'] });
      onSaved();
    } catch (error) {
      reportAction('database.save', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('database.editor.save.fail'));
    } finally {
      setSaving(false);
    }
  };

  const renderInput = (
    key: string,
    label: string,
    opts: { type?: string; placeholder?: string; error?: string; mono?: boolean } = {},
  ) => (
    <label className="s2-field">
      <span className="s2-field-label">{label}</span>
      <input
        className={opts.mono ? 's2-input s2-mono' : 's2-input'}
        type={opts.type ?? 'text'}
        value={fields[key] ?? ''}
        placeholder={opts.placeholder}
        aria-label={label}
        onChange={(event) => setField(key, event.target.value)}
      />
      {opts.error && <span className="s2-field-error">{opts.error}</span>}
    </label>
  );

  const busy = testing || saving || (isEdit && (detailQuery.isPending || detailQuery.isError));

  return (
    <aside className="s2-editor s2-db-editor" data-testid="database-editor">
      <header className="s2-editor-head">
        <div className="s2-db-editor-head-title">
          {isEdit && fields.name && (
            <span className="s2-badge s2-badge-primary">{t('database.editor.edit.title')}</span>
          )}
          <h2 className="s2-editor-title">
            {isEdit
              ? (fields.name || t('database.editor.edit.title'))
              : t('database.editor.create.title')}
          </h2>
        </div>
        <button type="button" className="s2-link" onClick={onClose} aria-label={t('database.sql.close')}>
          ✕
        </button>
      </header>

      {isEdit && detailQuery.isPending && (
        <div className="s2-skeleton" role="status" aria-label={t('common.loading')}>
          {[1, 2, 3].map((n) => (
            <div key={n} className="s2-skeleton-row" />
          ))}
        </div>
      )}
      {isEdit && detailQuery.isError && (
        <div className="s2-error-state" role="alert">
          <p>{t('database.editor.detail.load.error')}</p>
          <button type="button" className="s2-btn" onClick={() => void detailQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {(detailQuery.data || !isEdit) && (
        <>
          <div className="s2-editor-body">
            <div className="s2-field-row">
              {renderInput('name', t('database.editor.field.name'), {
                error: fieldErrors.name,
              })}
              <label className="s2-field">
                <span className="s2-field-label">{t('database.editor.field.type')}</span>
                <select
                  className="s2-input"
                  value={fields.type}
                  aria-label={t('database.editor.field.type')}
                  onChange={(event) => setField('type', event.target.value)}
                >
                  <option value="">--</option>
                  {(isEdit && fields.type && !typeOptions.includes(fields.type)
                    ? [fields.type, ...typeOptions]
                    : typeOptions
                  ).map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
                {fieldErrors.type && <span className="s2-field-error">{fieldErrors.type}</span>}
              </label>
            </div>

            <div className="s2-db-row-3">
              {renderInput('host', t('database.editor.field.host'))}
              {renderInput('port', t('database.editor.field.port'))}
              {renderInput('version', t('database.editor.field.version'))}
            </div>

            <div className="s2-field-row">
              {renderInput('database', t('database.editor.field.database'))}
              {renderInput('schema', t('database.editor.field.schema'))}
            </div>

            {renderInput('url', t('database.editor.field.url'), { mono: true })}

            <div className="s2-field-row">
              {renderInput('username', t('database.editor.field.username'))}
              {/* 密码:永不回显;placeholder 提示留空保原 */}
              <label className="s2-field">
                <span className="s2-field-label">{t('database.editor.field.password')}</span>
                <input
                  className="s2-input"
                  type="password"
                  value={passwordInput}
                  placeholder={isEdit ? t('database.editor.password.placeholder') : ''}
                  aria-label={t('database.editor.field.password')}
                  autoComplete="new-password"
                  ref={passwordInputRef}
                  onChange={(event) => setPasswordInput(event.target.value)}
                />
                {fieldErrors.password && (
                  <span className="s2-field-error">{fieldErrors.password}</span>
                )}
              </label>
            </div>

            {renderInput('description', t('database.editor.field.description'))}

            <div className="s2-field">
              <span className="s2-field-label">{t('database.editor.field.admins')}</span>
              <TagInputBox
                key={`admins-${editId ?? 'new'}-${resetSeq}`}
                values={admins}
                onChange={setAdmins}
                options={userOptions}
                placeholder={t('database.editor.admins.placeholder')}
                ariaLabel={t('database.editor.field.admins')}
              />
            </div>

            <div className="s2-field">
              <span className="s2-field-label">{t('database.editor.field.viewers')}</span>
              <TagInputBox
                key={`viewers-${editId ?? 'new'}-${resetSeq}`}
                values={viewers}
                onChange={setViewers}
                options={userOptions}
                placeholder={t('database.editor.viewers.placeholder')}
                ariaLabel={t('database.editor.field.viewers')}
              />
            </div>

            {dynamicParams.length > 0 && (
              <fieldset className="s2-params">
                <legend>{t('database.editor.params.title')}</legend>
                {dynamicParams.map((param) => {
                  const name = param.name ?? '';
                  const label = param.comment || name;
                  return (
                    <label className="s2-field" key={name}>
                      <span className="s2-field-label">{label}{param.require ? ' *' : ''}</span>
                      <input
                        className="s2-input"
                        value={fields[name] ?? ''}
                        placeholder={param.placeholder}
                        aria-label={label}
                        onChange={(event) => setField(name, event.target.value)}
                      />
                      {fieldErrors[name] && (
                        <span className="s2-field-error">{fieldErrors[name]}</span>
                      )}
                    </label>
                  );
                })}
              </fieldset>
            )}
          </div>

          <footer className="s2-editor-foot s2-db-editor-foot">
            <div className="s2-db-editor-foot-group">
              {isEdit && (
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  onClick={() => setSqlOpen(true)}
                >
                  {t('database.sql.open')}
                </button>
              )}
              <button type="button" className="s2-btn s2-btn-secondary" disabled={busy} onClick={() => void onTest()}>
                {testing ? t('database.editor.testing') : t('database.editor.test')}
              </button>
            </div>
            <div className="s2-db-editor-foot-group">
              <button type="button" className="s2-btn s2-btn-secondary" disabled={busy} onClick={onReset}>
                {t('database.editor.reset')}
              </button>
              <button type="button" className="s2-btn" disabled={busy} onClick={() => void onSave()}>
                {saving ? t('database.editor.saving') : t('database.editor.save')}
              </button>
            </div>
          </footer>
        </>
      )}

      {sqlOpen && isEdit && (
        <Suspense fallback={null}>
          <SqlDrawer
            id={(target as { id: number }).id}
            connections={connections}
            onClose={() => setSqlOpen(false)}
          />
        </Suspense>
      )}
    </aside>
  );
}
