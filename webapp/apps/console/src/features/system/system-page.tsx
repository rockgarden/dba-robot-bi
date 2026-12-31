// 系统设置页(切片 p5-3;功能对照表 #17 本体;legacy 真源 pages/System/index.tsx)。
// superAdmin 门控在 router loader(非超管抛 401 → 壳 errorElement 401 分流,任务包签字点 5)。
// 组件零 antd(原生控件+手写 s2-system-*);message 走 App.useApp。
// 真机红线:/system 只开不提交——保存按钮在 standalone 上 0 点击(任务包 §5)。
import { Fragment, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { FloatingSaveBar } from '../../shared/ui/floating-save-bar';
import { PageHeader } from '../../shared/ui/page-header';
import { Switch } from '../../shared/ui/switch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNLoginSystem } from '../../shared/i18n/zh-CN-login-system';
import { ApiError } from '../../shared/api/client';
import { Modal } from '../../shared/ui/modal';
import { useUnsavedGuard } from '../../shared/ui/use-unsaved-guard';
import { getUserList } from '../shell/api';
import { reportAction } from '../telemetry/telemetry';
import { getSystemConfig, saveSystemAdmins, saveSystemConfig } from './api';
import type { ConfigParameter } from './api';
import {
  buildSaveBody,
  cascadedDefaults,
  countDirtyByModule,
  groupByModule,
  initFormState,
  isLegacyNotRecommended,
  isVisible,
  listOptions,
  matchesParameterFilter,
  showSelfConsistencyTip,
  sliderBounds,
  validateRequired,
} from './system-logic';

registerMessages(zhCNLoginSystem);

/**
 * 模块展示元数据(P3 对齐 mockup SYS_MODULES:锚点/区卡的图标、分组与说明)。
 * key=后端 module 原值(common/*Config.java MODULE_NAME),未收录模块回退默认图标、
 * 无分组说明——后端新增模块时页面不破相。
 */
const SYSTEM_MODULE_META: Record<string, { group: string; icon: string; desc: string }> = {
  对话模型配置: { group: '模型与向量', icon: '💬', desc: '平台默认对话大模型的接入参数' },
  嵌入模型配置: { group: '模型与向量', icon: '🧬', desc: '用于指标、维度及维度值语义召回的向量化模型' },
  向量数据库配置: { group: '模型与向量', icon: '🗄️', desc: '存储与检索向量的数据库' },
  语义解析配置: { group: '问答链路', icon: '🧠', desc: 'Text2SQL 生成、意图识别与数据集路由的全局默认值' },
  Mapper相关配置: { group: '问答链路', icon: '🧭', desc: 'Schema 映射探测的召回数量与相似度阈值' },
  语义翻译配置: { group: '问答链路', icon: '🔁', desc: 'S2SQL 翻译为物理 SQL 时的规则' },
  查询执行配置: { group: '问答链路', icon: '⚙️', desc: '基于执行结果的 SQL 自动修正' },
};
const MODULE_FALLBACK_META = { group: '', icon: '📋', desc: '' };
const moduleMeta = (module: string) => SYSTEM_MODULE_META[module] ?? MODULE_FALLBACK_META;
/** 锚点分组展示序(未知分组按首现顺序排在其后)。 */
const MODULE_GROUP_ORDER = ['模型与向量', '问答链路'];

export default function SystemPage() {
  const message = useMessage();
  const queryClient = useQueryClient();
  const configQuery = useQuery({ queryKey: ['system', 'config'], queryFn: getSystemConfig });
  const config = configQuery.data;

  const [values, setValues] = useState<Record<string, string>>({});
  const [baselineValues, setBaselineValues] = useState<Record<string, string>>({});
  const [admins, setAdmins] = useState<string[]>([]);
  const [baselineAdmins, setBaselineAdmins] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [onlyDirty, setOnlyDirty] = useState(false);
  const [showKey, setShowKey] = useState(true);

  // 回填一次(legacy setInitData);保存后 invalidate 重拉不改写已 hydrated 表单
  useEffect(() => {
    if (config && !hydrated) {
      const state = initFormState(config);
      setValues(state.values);
      setBaselineValues(state.values);
      setAdmins(state.admins);
      setBaselineAdmins(state.admins);
      setHydrated(true);
    }
  }, [config, hydrated]);

  const adminsDirty = useMemo(
    () =>
      hydrated &&
      (admins.length !== baselineAdmins.length ||
        admins.some((name, index) => name !== baselineAdmins[index])),
    [hydrated, admins, baselineAdmins],
  );

  const dirtyItems = useMemo(() => {
    if (!hydrated) {
      return [];
    }
    const names: string[] = [];
    if (adminsDirty) {
      names.push(t('system.admins'));
    }
    for (const item of config?.parameters ?? []) {
      if (!isVisible(item, values)) {
        continue;
      }
      if ((values[item.name] ?? '') !== (baselineValues[item.name] ?? '')) {
        names.push(item.comment || item.name);
      }
    }
    return names;
  }, [hydrated, adminsDirty, config, values, baselineValues]);

  const dirty = dirtyItems.length > 0;
  const prevDirtyRef = useRef(false);
  useEffect(() => {
    if (prevDirtyRef.current && !dirty && onlyDirty) {
      setOnlyDirty(false);
    }
    prevDirtyRef.current = dirty;
  }, [dirty, onlyDirty]);
  const dirtySummary = useMemo(() => {
    if (dirtyItems.length <= 3) {
      return dirtyItems.join('、');
    }
    return t('system.savebar.summaryMore', { names: dirtyItems.slice(0, 3).join('、') });
  }, [dirtyItems]);

  const onDiscard = () => {
    setValues(baselineValues);
    setAdmins(baselineAdmins);
    setFieldErrors({});
    setOnlyDirty(false);
  };

  const unsaved = useUnsavedGuard(dirty);

  const groups = useMemo(
    () => (config ? groupByModule(config.parameters ?? []) : []),
    [config],
  );
  const dirtyByModule = useMemo(
    () => countDirtyByModule(groups, values, baselineValues),
    [groups, values, baselineValues],
  );
  const filterActive = Boolean(keyword.trim() || onlyDirty);
  const visibleGroups = useMemo(() => {
    const mapped = groups.map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          isVisible(item, values) &&
          matchesParameterFilter(item, {
            keyword,
            onlyDirty,
            currentValue: values[item.name],
            baselineValue: baselineValues[item.name],
          }),
      ),
    }));
    return filterActive ? mapped.filter((group) => group.items.length > 0) : mapped;
  }, [groups, values, baselineValues, keyword, onlyDirty, filterActive]);
  /** 锚点分组标题序(按固定序,未收录分组按首现序追加在尾部)。 */
  const navGroups = useMemo(() => {
    const seen: string[] = [];
    for (const group of visibleGroups) {
      const name = moduleMeta(group.module).group;
      if (name && !seen.includes(name)) {
        seen.push(name);
      }
    }
    return seen.sort((a, b) => {
      const ia = MODULE_GROUP_ORDER.indexOf(a);
      const ib = MODULE_GROUP_ORDER.indexOf(b);
      return (ia === -1 ? MODULE_GROUP_ORDER.length : ia) - (ib === -1 ? MODULE_GROUP_ORDER.length : ib);
    });
  }, [visibleGroups]);

  const setValue = (name: string, value: string) => {
    setValues((prev) => {
      const next = { ...prev, [name]: value };
      // 级联默认值(legacy onValuesChange → excuteDepConfig,仅用户变更时写入)
      return { ...next, ...cascadedDefaults(name, config?.parameters ?? [], next) };
    });
  };

  const onSave = async () => {
    if (!config) {
      return;
    }
    const errors = validateRequired(config.parameters ?? [], values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      message.error(t('system.save.invalid'));
      return;
    }
    const adminsChanged =
      admins.length !== baselineAdmins.length ||
      admins.some((name, index) => name !== baselineAdmins[index]);
    if (adminsChanged && admins.length === 0) {
      message.error(t('system.admins.placeholder'));
      return;
    }
    setSaving(true);
    try {
      await saveSystemConfig(buildSaveBody(config, values, admins));
      setBaselineValues(values);
      void queryClient.invalidateQueries({ queryKey: ['system', 'config'] });
      if (adminsChanged) {
        await saveSystemAdmins(admins);
        setBaselineAdmins(admins);
        await queryClient.invalidateQueries({ queryKey: ['agent', 'currentUser'] });
      }
      reportAction('system.save', 'success');
      message.success(t('system.save.success'));
    } catch (error) {
      reportAction('system.save', 'fail');
      message.error(error instanceof ApiError ? error.message : t('system.save.fail'));
    } finally {
      setSaving(false);
    }
  };

  if (configQuery.isLoading) {
    return (
      <div className="s2-system">
        <p className="s2-system-state">{t('system.loading')}</p>
      </div>
    );
  }
  if (!config) {
    return (
      <div className="s2-system">
        <p className="s2-system-state s2-system-state-error">{t('system.load.fail')}</p>
      </div>
    );
  }

  return (
    <div className="s2-system">
      <PageHeader
        title={t('system.title')}
        badge={<span className="s2-badge s2-badge-primary">{t('system.badge.global')}</span>}
        subtitle={t('system.subtitle')}
        actions={
          <div className="s2-system-toolbar">
            <input
              className="s2-input s2-search-narrow"
              type="search"
              data-testid="system-search"
              placeholder={t('system.filter.search')}
              aria-label={t('system.filter.search')}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            <label className={`s2-system-toggle-chip${onlyDirty ? ' s2-selected' : ''}`}>
              <input
                type="checkbox"
                data-testid="system-only-dirty"
                checked={onlyDirty}
                onChange={(event) => setOnlyDirty(event.target.checked)}
              />
              <span>{t('system.filter.onlyDirty')}</span>
            </label>
            <label className={`s2-system-toggle-chip${showKey ? ' s2-selected' : ''}`}>
              <input
                type="checkbox"
                data-testid="system-show-key"
                checked={showKey}
                onChange={(event) => setShowKey(event.target.checked)}
              />
              <span>{t('system.filter.showKey')}</span>
            </label>
            <button
              type="button"
              className="s2-btn"
              data-testid="system-save"
              disabled={saving}
              onClick={() => void onSave()}
            >
              {t('system.save')}
            </button>
          </div>
        }
      />

      <div className="s2-system-layout">
        <aside className="s2-system-anchor" data-testid="system-anchor" aria-label={t('system.nav.title')}>
          <div className="s2-system-anchor-group">{t('system.nav.group.general')}</div>
          {(!onlyDirty || adminsDirty) && (
            <a
              href="#system-admins"
              className="s2-system-anchor-link"
              onClick={(event) => {
                event.preventDefault();
                document.getElementById('system-admins')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              <span className="s2-system-anchor-label">
                <span className="s2-system-anchor-icon" aria-hidden="true">
                  👤
                </span>
                {t('system.admins')}
              </span>
              {adminsDirty && <span className="s2-system-anchor-dot" aria-hidden="true" />}
            </a>
          )}
          {navGroups.map((groupName) => (
            <Fragment key={groupName}>
              <div className="s2-system-anchor-group">{groupName}</div>
              {visibleGroups
                .filter((group) => moduleMeta(group.module).group === groupName)
                .map((group) => {
                  const modDirty = dirtyByModule.get(group.module) ?? 0;
                  return (
                    <a
                      key={group.module}
                      href={`#system-module-${group.module}`}
                      className="s2-system-anchor-link"
                      onClick={(event) => {
                        event.preventDefault();
                        document
                          .getElementById(`system-module-${group.module}`)
                          ?.scrollIntoView({ behavior: 'smooth' });
                      }}
                    >
                      <span className="s2-system-anchor-label">
                        <span className="s2-system-anchor-icon" aria-hidden="true">
                          {moduleMeta(group.module).icon}
                        </span>
                        {group.module}
                      </span>
                      <span className="s2-system-anchor-meta">
                        {modDirty > 0 ? (
                          <span className="s2-badge s2-badge-primary">
                            {t('system.nav.dirtyCount', { n: String(modDirty) })}
                          </span>
                        ) : (
                          <span className="s2-hint">{group.items.length}</span>
                        )}
                      </span>
                    </a>
                  );
                })}
            </Fragment>
          ))}
          {visibleGroups
            .filter((group) => !moduleMeta(group.module).group)
            .map((group) => {
              const modDirty = dirtyByModule.get(group.module) ?? 0;
              return (
                <a
                  key={group.module}
                  href={`#system-module-${group.module}`}
                  className="s2-system-anchor-link"
                  onClick={(event) => {
                    event.preventDefault();
                    document
                      .getElementById(`system-module-${group.module}`)
                      ?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  <span className="s2-system-anchor-label">
                    <span className="s2-system-anchor-icon" aria-hidden="true">
                      {moduleMeta(group.module).icon}
                    </span>
                    {group.module}
                  </span>
                  <span className="s2-system-anchor-meta">
                    {modDirty > 0 ? (
                      <span className="s2-badge s2-badge-primary">
                        {t('system.nav.dirtyCount', { n: String(modDirty) })}
                      </span>
                    ) : (
                      <span className="s2-hint">{group.items.length}</span>
                    )}
                  </span>
                </a>
              );
            })}
        </aside>

        <div className="s2-system-main">
          {(!onlyDirty || adminsDirty) && (
            <section
              className={`s2-system-card${adminsDirty ? ' s2-system-row-dirty' : ''}`}
              id="system-admins"
            >
              <AdminsField value={admins} dirty={adminsDirty} onChange={setAdmins} />
            </section>
          )}
          {visibleGroups.map((group) => {
            const meta = moduleMeta(group.module);
            const modDirty = dirtyByModule.get(group.module) ?? 0;
            return (
              <section
                key={group.module}
                className="s2-system-card s2-system-group"
                id={`system-module-${group.module}`}
                data-testid="system-group"
              >
                <div className="s2-system-group-head">
                  <span className="s2-system-group-icon" aria-hidden="true">
                    {meta.icon}
                  </span>
                  <div className="s2-system-group-title-wrap">
                    <h3 className="s2-system-group-title">{group.module}</h3>
                    {meta.desc && <p className="s2-system-group-desc">{meta.desc}</p>}
                  </div>
                  <div className="s2-system-group-meta">
                    {modDirty > 0 && (
                      <span className="s2-badge s2-badge-primary">
                        {t('system.group.dirtyCount', { n: String(modDirty) })}
                      </span>
                    )}
                    <span className="s2-badge s2-badge-muted">
                      {t('system.group.itemCount', { n: String(group.items.length) })}
                    </span>
                  </div>
                </div>
                {group.items.map((item) => (
                  <SystemField
                    key={item.name}
                    item={item}
                    value={values[item.name] ?? ''}
                    dirty={(values[item.name] ?? '') !== (baselineValues[item.name] ?? '')}
                    error={fieldErrors[item.name]}
                    showKey={showKey}
                    onChange={setValue}
                  />
                ))}
              </section>
            );
          })}
          {filterActive && visibleGroups.length === 0 && !(onlyDirty && adminsDirty) && (
            <div className="s2-system-card s2-system-state">
              <p>{t('system.filter.empty')}</p>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                onClick={() => {
                  setKeyword('');
                  setOnlyDirty(false);
                }}
              >
                {t('system.filter.clear')}
              </button>
            </div>
          )}
        </div>
      </div>

      <FloatingSaveBar
        visible={dirty}
        testId="system-floating-savebar"
        title={t('system.savebar.title', { n: String(dirtyItems.length) })}
        summary={dirtySummary}
        actions={
          <>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              aria-pressed={onlyDirty}
              onClick={() => setOnlyDirty((prev) => !prev)}
            >
              {t('system.filter.onlyDirty')}
            </button>
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              disabled={saving}
              onClick={onDiscard}
            >
              {t('system.savebar.discard')}
            </button>
            <button
              type="button"
              className="s2-btn"
              disabled={saving}
              onClick={() => void onSave()}
            >
              {t('system.save')}
            </button>
          </>
        }
      />
      {unsaved.blockerNode}
      {unsaved.blocked && (
        <Modal open onClose={unsaved.stay} ariaLabel={t('system.leave.title')} testId="system-leave-modal">
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('system.leave.title')}</p>
            <p className="s2-json-hint">{t('system.leave.body')}</p>
            <div className="s2-editor-foot">
              <button type="button" className="s2-btn s2-btn-secondary" onClick={unsaved.stay}>
                {t('system.leave.stay')}
              </button>
              <button type="button" className="s2-btn s2-btn-danger" onClick={unsaved.proceed}>
                {t('system.leave.discard')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 管理员多选(legacy SelectTMEPerson 等价:数据源 getUserList,搜索+复选+已选 chips 可移除)。 */
function AdminsField({
  value,
  dirty,
  onChange,
}: {
  value: string[];
  dirty: boolean;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const usersQuery = useQuery({ queryKey: ['shell', 'userList', ''], queryFn: () => getUserList() });

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const users = usersQuery.data ?? [];
  const keyword = search.trim();
  const filtered = keyword
    ? users.filter(
        (user) => user.name.includes(keyword) || (user.displayName ?? '').includes(keyword),
      )
    : users;
  const selectedSet = new Set(value);

  return (
    <div className="s2-field s2-system-field" ref={wrapRef}>
      <div className="s2-system-admins-head">
        <div className="s2-system-admins-title-wrap">
          <span className="s2-system-admins-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </span>
          <div>
            <label className="s2-field-label s2-system-admins-label">{t('system.admins')}</label>
            <p className="s2-system-field-desc">{t('system.admins.subtitle')}</p>
          </div>
        </div>
        {dirty && <span className="s2-badge s2-badge-primary">{t('system.dirty.tag')}</span>}
      </div>
      <div className="s2-system-admins" data-testid="system-admins">
        <button
          type="button"
          className="s2-system-admins-trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          data-testid="system-admins-trigger"
          onClick={() => setOpen((prev) => !prev)}
        >
          {value.length === 0 ? (
            <span className="s2-system-admins-placeholder">{t('system.admins.placeholder')}</span>
          ) : (
            <span className="s2-system-admins-chips">
              {value.map((name) => (
                <span key={name} className="s2-system-chip">
                  {name}
                  <button
                    type="button"
                    className="s2-system-chip-x"
                    aria-label={`${t('system.admins.remove')} ${name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onChange(value.filter((item) => item !== name));
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </span>
          )}
          <span className="s2-system-admins-caret" aria-hidden="true">
            ▾
          </span>
        </button>
        {open && (
          <div className="s2-system-admins-panel" role="listbox" data-testid="system-admins-panel">
            <input
              className="s2-input s2-system-admins-search"
              type="text"
              value={search}
              placeholder={t('system.admins.search')}
              onChange={(event) => setSearch(event.target.value)}
            />
            <div className="s2-system-admins-list">
              {filtered.map((user) => (
                <button
                  type="button"
                  key={user.id}
                  role="option"
                  aria-selected={selectedSet.has(user.name)}
                  className={`s2-system-admins-option${selectedSet.has(user.name) ? ' s2-system-admins-option-on' : ''}`}
                  onClick={() =>
                    onChange(
                      selectedSet.has(user.name)
                        ? value.filter((item) => item !== user.name)
                        : [...value, user.name],
                    )
                  }
                >
                  <span className="s2-system-admins-check" aria-hidden="true">
                    {selectedSet.has(user.name) ? '✓' : ''}
                  </span>
                  {user.name}
                  {user.displayName ? `（${user.displayName}）` : ''}
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="s2-system-admins-empty">{t('system.admins.empty')}</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** 单参数字段渲染(genneratorFormItemList 七类 dataType 等价;label=comment,description 挂 title)。 */
function SystemField({
  item,
  value,
  dirty,
  error,
  showKey,
  onChange,
}: {
  item: ConfigParameter;
  value: string;
  dirty: boolean;
  error?: string;
  showKey: boolean;
  onChange: (name: string, value: string) => void;
}) {
  const [reveal, setReveal] = useState(false);
  const testid = `system-field-${item.name}`;
  const placeholder = item.placeholder || undefined;

  let control: ReactElement;
  switch (item.dataType) {
    case 'string':
      control = (
        <input
          className="s2-input"
          type={item.name === 'password' ? 'password' : 'text'}
          value={value}
          placeholder={placeholder}
          data-testid={testid}
          onChange={(event) => onChange(item.name, event.target.value)}
        />
      );
      break;
    case 'password': {
      // legacy visibilityToggle 除 apiKey 外可切换
      const toggleable = item.name !== 'apiKey';
      control = (
        <span className="s2-system-password">
          <input
            className="s2-input"
            type={reveal && toggleable ? 'text' : 'password'}
            value={value}
            placeholder={placeholder}
            data-testid={testid}
            onChange={(event) => onChange(item.name, event.target.value)}
          />
          {toggleable && (
            <button
              type="button"
              className="s2-btn s2-btn-secondary s2-system-password-toggle"
              data-testid={`${testid}-toggle`}
              onClick={() => setReveal((prev) => !prev)}
            >
              {reveal ? t('system.password.hide') : t('system.password.show')}
            </button>
          )}
        </span>
      );
      break;
    }
    case 'longText':
      control = (
        <textarea
          className="s2-textarea"
          rows={4}
          value={value}
          placeholder={placeholder}
          data-testid={testid}
          onChange={(event) => onChange(item.name, event.target.value)}
        />
      );
      break;
    case 'number':
      // DisabledWheelNumberInput 等价:滚轮失焦防误滚
      control = (
        <input
          className="s2-input"
          type="number"
          step="1"
          value={value}
          placeholder={placeholder}
          data-testid={testid}
          onWheel={(event) => event.currentTarget.blur()}
          onChange={(event) => onChange(item.name, event.target.value)}
        />
      );
      break;
    case 'slider': {
      const bounds = sliderBounds(item);
      control = (
        <span className="s2-system-slider">
          <input
            type="range"
            min={bounds.min}
            max={bounds.max}
            step={bounds.step}
            value={Number(value) || bounds.min}
            data-testid={testid}
            onChange={(event) => onChange(item.name, event.target.value)}
          />
          <span className="s2-system-slider-marks" aria-hidden="true">
            <span>{item.sliderConfig?.start?.text || t('system.slider.low')}</span>
            <span>{item.sliderConfig?.end?.text || t('system.slider.high')}</span>
          </span>
        </span>
      );
      break;
    }
    case 'bool':
      // wire 值恒字符串 'true'/'false'(legacy getValueFromEvent/getValueProps 映射)
      control = (
        <Switch
          checked={value === 'true'}
          ariaLabel={item.comment || item.name}
          testId={testid}
          onChange={(checked) => onChange(item.name, checked ? 'true' : 'false')}
        />
      );
      break;
    case 'list':
      control = (
        <select
          className="s2-input s2-select"
          value={value}
          data-testid={testid}
          onChange={(event) => onChange(item.name, event.target.value)}
        >
          {listOptions(item).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
      break;
    default:
      control = (
        <input
          className="s2-input"
          type="text"
          value={value}
          placeholder={placeholder}
          data-testid={testid}
          onChange={(event) => onChange(item.name, event.target.value)}
        />
      );
  }

  const isSensitive = item.dataType === 'password' || /password|apikey|secret/i.test(item.name);
  const defaultVal =
    !isSensitive && item.defaultValue !== undefined && item.defaultValue !== null && String(item.defaultValue) !== ''
      ? String(item.defaultValue)
      : null;

  return (
    <div className={`s2-field s2-system-field s2-system-row${dirty ? ' s2-system-row-dirty' : ''}`}>
      <div className="s2-system-field-main">
        <div className="s2-system-field-head">
          <label className="s2-field-label">
            {item.comment}
            {item.require ? (
              <span className="s2-field-required" aria-hidden="true">
                *
              </span>
            ) : null}
            {isLegacyNotRecommended(item.name) ? (
              <span className="s2-system-tag-legacy">{t('system.bool.legacyTag')}</span>
            ) : null}
          </label>
          {dirty && <span className="s2-badge s2-badge-primary">{t('system.dirty.tag')}</span>}
        </div>
        {item.description && <p className="s2-system-field-desc">{item.description}</p>}
        {/* Key 独立成行(P3 对齐 mockup sysRowHtml:key 与默认值以弱化 mono 行呈现,不挤标题行) */}
        {showKey && <code className="s2-mono s2-system-key-line">{item.name}</code>}
      </div>
      <div className="s2-system-field-side">
        {control}
        {defaultVal !== null && (
          <div className="s2-system-field-meta">
            <span className="s2-hint">{t('system.field.default', { value: defaultVal })}</span>
            {value !== defaultVal && (
              <button
                type="button"
                className="s2-link"
                onClick={() => onChange(item.name, defaultVal)}
              >
                {t('system.field.resetDefault')}
              </button>
            )}
          </div>
        )}
      </div>
      {showSelfConsistencyTip(item, value) && (
        <p className="s2-system-tip" data-testid="system-self-consistency-tip">
          {t('system.selfConsistency.tip', { count: String(Number(value)) })}
        </p>
      )}
      {error && <p className="s2-field-error">{t('system.field.required', { comment: error })}</p>}
    </div>
  );
}
