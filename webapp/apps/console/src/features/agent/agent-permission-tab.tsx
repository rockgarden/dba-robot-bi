// 权限管理页签(切片 p3-3,任务包 §1):显式「保存权限」按钮 + dirty 徽标(修正旧版
// onValuesChange 自动保存缺陷,签字点 4);isOpen 公开开关联动隐藏 viewOrgs/viewers;
// 人员多选(getUserList 本地过滤)+ 组织树多选(getOrganizationTree);保存体恰六键。
import { useMemo, useState } from 'react';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNAgent } from '../../shared/i18n/zh-CN-agent';
import type { Organization, UserItem } from './api';
import type { PermDraft } from './permission';

// p3-3:本页签文案随懒加载 chunk 懒注册,不进首屏 bundle(总账 270KB 红线)。
registerMessages(zhCNAgent);

export type AgentPermissionTabProps = {
  editable: boolean;
  saving: boolean;
  draft: PermDraft;
  users: UserItem[];
  orgTree: Organization[];
  dirty: boolean;
  onPatch: (patch: Partial<PermDraft>) => void;
  onSave: () => void;
};

/** 组织树平铺(递归保序,depth 控制缩进层级;测试导出)。 */
export type FlatOrgNode = { id: number | string; name: string; depth: number };

export function flattenOrgTree(nodes: Organization[], depth = 0): FlatOrgNode[] {
  const out: FlatOrgNode[] = [];
  for (const node of nodes) {
    if (node.id !== undefined) {
      out.push({ id: node.id, name: node.name ?? `#${node.id}`, depth });
    }
    if (node.subOrganizations && node.subOrganizations.length > 0) {
      out.push(...flattenOrgTree(node.subOrganizations, depth + 1));
    }
  }
  return out;
}

/** 人员多选(getUserList 本地过滤:name/displayName 包含关键字)。 */
function PersonPicker(props: {
  label: string;
  users: UserItem[];
  selected: string[];
  disabled: boolean;
  testId: string;
  onToggle: (name: string, checked: boolean) => void;
}) {
  const { label, users, selected, disabled, testId, onToggle } = props;
  const [keyword, setKeyword] = useState('');
  const visible = users.filter((user) => {
    if (!keyword) {
      return true;
    }
    return `${user.name ?? ''}${user.displayName ?? ''}`.toLowerCase().includes(keyword.toLowerCase());
  });
  return (
    <div className="s2-field" data-testid={testId}>
      <span className="s2-field-label">{label}</span>
      <input
        className="s2-input s2-qa-search"
        type="search"
        placeholder={t('agent.perm.person.search')}
        aria-label={`${label} ${t('agent.perm.person.search')}`}
        value={keyword}
        disabled={disabled}
        onChange={(event) => setKeyword(event.target.value)}
      />
      <div className="s2-perm-picker">
        {visible.length === 0 ? (
          <span className="s2-hint">{t('agent.perm.person.empty')}</span>
        ) : (
          visible.map((user) => (
            <label key={user.name} className="s2-field-check">
              <input
                type="checkbox"
                aria-label={user.displayName || user.name}
                disabled={disabled || !user.name}
                checked={Boolean(user.name && selected.includes(user.name))}
                onChange={(event) => user.name && onToggle(user.name, event.target.checked)}
              />
              <span className="s2-field-label">{user.displayName || user.name}</span>
            </label>
          ))
        )}
      </div>
    </div>
  );
}

export function AgentPermissionTab(props: AgentPermissionTabProps) {
  const { editable, saving, draft, users, orgTree, dirty, onPatch, onSave } = props;
  const flatOrgs = useMemo(() => flattenOrgTree(orgTree), [orgTree]);
  const open = draft.isOpen === 1;

  const toggle = (key: 'admins' | 'adminOrgs' | 'viewers' | 'viewOrgs', value: string, checked: boolean, legacyName?: string) => {
    const cleaned = draft[key].filter((item) => item !== value && (legacyName === undefined || item !== legacyName));
    const next = checked ? [...cleaned, value] : cleaned;
    onPatch({ [key]: next } as Partial<PermDraft>);
  };

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.name ?? '', u.displayName || u.name || ''])),
    [users],
  );
  const orgNameMap = useMemo(
    () => new Map(flatOrgs.map((o) => [String(o.id), o.name])),
    [flatOrgs],
  );

  return (
    <div className="s2-perm" data-testid="agent-permission-tab">
      {!editable && <p className="s2-hint">{t('agent.perm.readonly')}</p>}

      <div className="s2-agent-perm-layout">
        <div className="s2-perm-main">
          <section className="s2-card s2-basic-card">
            <div className="s2-agent-perm-card-head">
              <div className="s2-agent-perm-head-left">
                <h2 className="s2-basic-card-title">{t('agent.perm.card.manage')}</h2>
                <span className="s2-badge s2-badge-muted">{t('agent.perm.manage.instant')}</span>
              </div>
              <span className="s2-agent-perm-card-desc">{t('agent.perm.manage.desc')}</span>
            </div>
            <PersonPicker
              label={t('agent.perm.field.admins')}
              users={users}
              selected={draft.admins}
              disabled={!editable || saving}
              testId="agent-perm-admins"
              onToggle={(name, checked) => toggle('admins', name, checked)}
            />
            <div className="s2-field" data-testid="agent-perm-admin-orgs">
              <span className="s2-field-label">{t('agent.perm.field.adminOrgs')}</span>
              <div className="s2-perm-picker">
                {flatOrgs.map((node) => {
                  const orgId = String(node.id);
                  const checked = draft.adminOrgs.includes(orgId) || draft.adminOrgs.includes(node.name);
                  return (
                    <label key={orgId} className="s2-field-check" style={{ paddingLeft: node.depth * 16 }}>
                      <input
                        type="checkbox"
                        aria-label={node.name}
                        disabled={!editable || saving}
                        checked={checked}
                        onChange={(event) => toggle('adminOrgs', orgId, event.target.checked, node.name)}
                      />
                      <span className="s2-field-label">{node.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="s2-card s2-basic-card">
            <div className="s2-agent-perm-card-head">
              <h2 className="s2-basic-card-title s2-agent-perm-access-title">{t('agent.perm.card.access')}</h2>
              <label className="s2-field-check">
                <input
                  type="checkbox"
                  className="s2-toggle"
                  role="switch"
                  data-testid="agent-perm-open"
                  aria-label={t('agent.perm.field.isOpen')}
                  checked={open}
                  disabled={!editable || saving}
                  onChange={(event) => onPatch({ isOpen: event.target.checked ? 1 : 0 })}
                />
                <span className="s2-field-label">{t('agent.perm.field.isOpen')}</span>
              </label>
            </div>
            <p className="s2-hint">{t('agent.perm.isOpen.hint')}</p>

            {open ? (
              <div className="s2-agent-perm-public-banner" role="status">
                {t('agent.perm.publicBanner')}
              </div>
            ) : (
              <>
                <PersonPicker
                  label={t('agent.perm.field.viewers')}
                  users={users}
                  selected={draft.viewers}
                  disabled={!editable || saving}
                  testId="agent-perm-viewers"
                  onToggle={(name, checked) => toggle('viewers', name, checked)}
                />
                <div className="s2-field" data-testid="agent-perm-view-orgs">
                  <span className="s2-field-label">{t('agent.perm.field.viewOrgs')}</span>
                  <div className="s2-perm-picker">
                    {flatOrgs.map((node) => {
                      const orgId = String(node.id);
                      const checked = draft.viewOrgs.includes(orgId) || draft.viewOrgs.includes(node.name);
                      return (
                        <label key={orgId} className="s2-field-check" style={{ paddingLeft: node.depth * 16 }}>
                          <input
                            type="checkbox"
                            aria-label={node.name}
                            disabled={!editable || saving}
                            checked={checked}
                            onChange={(event) => toggle('viewOrgs', orgId, event.target.checked, node.name)}
                          />
                          <span className="s2-field-label">{node.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        <aside className="s2-card s2-agent-perm-overview" data-testid="agent-perm-overview">
          <div className="s2-agent-perm-card-head">
            <h3 className="s2-qa-title">{t('agent.perm.overview.title')}</h3>
            {dirty && <span className="s2-badge s2-badge-warning">{t('agent.perm.dirty.tag')}</span>}
          </div>
          <p className="s2-hint">{t('agent.perm.hint')}</p>

          <div className="s2-agent-perm-summary-row">
            <span className="s2-field-label">{t('agent.perm.overview.policy')}</span>
            <span className={`s2-badge ${open ? 's2-badge-success' : 's2-badge-primary'}`}>
              {open ? t('agent.permSummary.open') : t('agent.scope.restricted')}
            </span>
          </div>

          <div className="s2-field">
            <span className="s2-field-label">{t('agent.perm.field.admins')}</span>
            <div className="s2-agent-card-chips">
              {draft.admins.length === 0 && draft.adminOrgs.length === 0 ? (
                <span className="s2-hint">{t('agent.perm.overview.none')}</span>
              ) : (
                <>
                  {draft.admins.map((name) => (
                    <span key={name} className="s2-badge s2-badge-primary">
                      {userNameMap.get(name) || name}
                    </span>
                  ))}
                  {draft.adminOrgs.map((org) => (
                    <span key={org} className="s2-badge s2-badge-muted">
                      {orgNameMap.get(org) || org}
                    </span>
                  ))}
                </>
              )}
            </div>
          </div>

          {!open && (
            <div className="s2-field">
              <span className="s2-field-label">{t('agent.perm.field.viewers')}</span>
              <div className="s2-agent-card-chips">
                {draft.viewers.length === 0 && draft.viewOrgs.length === 0 ? (
                  <span className="s2-hint">{t('agent.perm.overview.none')}</span>
                ) : (
                  <>
                    {draft.viewers.map((name) => (
                      <span key={name} className="s2-badge s2-badge-success">
                        {userNameMap.get(name) || name}
                      </span>
                    ))}
                    {draft.viewOrgs.map((org) => (
                      <span key={org} className="s2-badge s2-badge-muted">
                        {orgNameMap.get(org) || org}
                      </span>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}

          {editable && (
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn"
                data-testid="agent-perm-save"
                disabled={saving || !dirty}
                onClick={onSave}
              >
                {saving ? t('agent.editor.saving') : t('agent.perm.save')}
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default AgentPermissionTab;
