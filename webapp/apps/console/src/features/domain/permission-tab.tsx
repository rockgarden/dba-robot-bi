// 权限管理页签(切片 p4a-1;mockup §3.2 ④ 双卡布局;修正 legacy PermissionAdminForm
// onValuesChange 即改即存+全量 spread 缺陷:P3-3 同款显式保存+dirty 徽标,保存体白名单
// 恰十键在 domain-logic.permissionBody;isOpen 公开开关联动隐藏 viewers/viewOrgs;
// 人员多选 getUserList 本地过滤+组织树多选 getOrganizationTree——P3-3 契约复用)。
import { useMemo, useState } from 'react';
import { t } from '../../shared/i18n';
import type { Organization, UserItem } from './api';
import type { DomainPermDraft } from './domain-logic';

export type DomainPermissionTabProps = {
  editable: boolean;
  saving: boolean;
  draft: DomainPermDraft;
  users: UserItem[];
  orgTree: Organization[];
  dirty: boolean;
  onPatch: (patch: Partial<DomainPermDraft>) => void;
  onSave: () => void;
};

/** 组织树平铺(递归保序,depth 控制缩进层级;P3-3 flattenOrgTree 同款实现)。 */
function flattenOrgTree(nodes: Organization[], depth = 0): { id: number | string; name: string; depth: number }[] {
  const out: { id: number | string; name: string; depth: number }[] = [];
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

/** 人员多选(getUserList 本地过滤:name/displayName 包含关键字;P3-3 同款;P4a-2 编辑台复用)。 */
export function PersonPicker(props: {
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
        placeholder={t('domain.perm.person.search')}
        aria-label={`${label} ${t('domain.perm.person.search')}`}
        value={keyword}
        disabled={disabled}
        onChange={(event) => setKeyword(event.target.value)}
      />
      <div className="s2-perm-picker">
        {visible.length === 0 ? (
          <span className="s2-hint">{t('domain.perm.person.empty')}</span>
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

export function DomainPermissionTab(props: DomainPermissionTabProps) {
  const { editable, saving, draft, users, orgTree, dirty, onPatch, onSave } = props;
  const flatOrgs = useMemo(() => flattenOrgTree(orgTree), [orgTree]);
  const open = draft.isOpen === 1;

  const toggle = (key: 'admins' | 'adminOrgs' | 'viewers' | 'viewOrgs', value: string, checked: boolean, legacyName?: string) => {
    const cleaned = draft[key].filter((item) => item !== value && (legacyName === undefined || item !== legacyName));
    const next = checked ? [...cleaned, value] : cleaned;
    onPatch({ [key]: next } as Partial<DomainPermDraft>);
  };

  const orgPicker = (key: 'adminOrgs' | 'viewOrgs', label: string, testId: string) => (
    <div className="s2-field" data-testid={testId}>
      <span className="s2-field-label">{label}</span>
      <div className="s2-perm-picker">
        {flatOrgs.length === 0 ? (
          <span className="s2-hint">{t('domain.perm.person.empty')}</span>
        ) : (
          flatOrgs.map((org) => {
            const orgId = String(org.id);
            const checked = draft[key].includes(orgId) || draft[key].includes(org.name);
            return (
              <label key={orgId} className="s2-field-check" style={org.depth > 0 ? { paddingLeft: org.depth * 16 } : undefined}>
                <input
                  type="checkbox"
                  aria-label={org.name}
                  data-testid={`${testId}-opt-${org.id}`}
                  disabled={!editable}
                  checked={checked}
                  onChange={(event) => toggle(key, orgId, event.target.checked, org.name)}
                />
                <span className="s2-field-label">{org.name}</span>
              </label>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="s2-perm-main s2-dataset-tab" data-testid="domain-permission-tab">
      {!editable && <p className="s2-hint">{t('domain.perm.readonly')}</p>}

      <div className="s2-perm-grid-2">
        <section className="s2-card s2-perm-panel" data-testid="domain-perm-card-admin">
          <div className="s2-perm-panel-head">
            <div className="s2-perm-panel-title-wrap">
              <span className="s2-perm-bar s2-perm-bar-primary" aria-hidden="true" />
              <h3 className="s2-perm-panel-title">{t('domain.perm.card.admin')}</h3>
            </div>
            <span className="s2-badge s2-badge-muted">{t('domain.perm.card.adminBadge')}</span>
          </div>
          <div className="s2-perm-panel-body">
            <p className="s2-hint">{t('domain.perm.hint')}</p>
            <PersonPicker
              label={t('domain.perm.field.admins')}
              users={users}
              selected={draft.admins}
              disabled={!editable}
              testId="domain-perm-admins"
              onToggle={(name, checked) => toggle('admins', name, checked)}
            />
            {orgPicker('adminOrgs', t('domain.perm.field.adminOrgs'), 'domain-perm-admin-orgs')}
          </div>
        </section>

        <section className="s2-card s2-perm-panel" data-testid="domain-perm-card-access">
          <div className="s2-perm-panel-head">
            <div className="s2-perm-panel-title-wrap">
              <span className="s2-perm-bar s2-perm-bar-success" aria-hidden="true" />
              <h3 className="s2-perm-panel-title">{t('domain.perm.card.access')}</h3>
              <span className={`s2-badge ${open ? 's2-badge-success' : 's2-badge-primary'}`}>
                {open ? t('domain.perm.scope.open') : t('domain.perm.scope.restricted')}
              </span>
            </div>
            <label className="s2-field-check" data-testid="domain-perm-open">
              <input
                type="checkbox"
                className="s2-toggle"
                aria-label={t('domain.perm.field.isOpen')}
                disabled={!editable}
                checked={open}
                onChange={(event) => onPatch({ isOpen: event.target.checked ? 1 : 0 })}
              />
              <span className="s2-field-label">{t('domain.perm.field.isOpen')}</span>
            </label>
          </div>
          <div className="s2-perm-panel-body">
            {open ? (
              <div className="s2-perm-open-banner" role="status">
                {t('domain.perm.isOpen.hint')}
              </div>
            ) : (
              <>
                <p className="s2-hint">{t('domain.perm.isOpen.hint')}</p>
                <PersonPicker
                  label={t('domain.perm.field.viewers')}
                  users={users}
                  selected={draft.viewers}
                  disabled={!editable}
                  testId="domain-perm-viewers"
                  onToggle={(name, checked) => toggle('viewers', name, checked)}
                />
                {orgPicker('viewOrgs', t('domain.perm.field.viewOrgs'), 'domain-perm-view-orgs')}
              </>
            )}
          </div>
        </section>
      </div>

      {editable && (
        <div className="s2-card s2-perm-savebar">
          <div className="s2-perm-savebar-left">
            <span className="s2-qa-title">{t('domain.perm.title')}</span>
            {dirty && (
              <span className="s2-badge s2-badge-warning" data-testid="domain-perm-dirty">
                {t('domain.perm.dirty.tag')}
              </span>
            )}
          </div>
          <button
            type="button"
            className="s2-btn"
            data-testid="domain-perm-save"
            disabled={saving || !dirty}
            onClick={onSave}
          >
            {saving ? t('domain.perm.saving') : t('domain.perm.save')}
          </button>
        </div>
      )}
    </div>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default DomainPermissionTab;
