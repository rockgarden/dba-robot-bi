// VA-F28 权限页：成员 chip 输入 + 组织按钮选择器，显式保存、保存后即时生效（决策 6）。
import { useMemo, useRef, useState } from 'react';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNAgent } from '../../shared/i18n/zh-CN-agent';
import type { Organization, UserItem } from './api';
import type { PermDraft } from './permission';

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

export type FlatOrgNode = { id: number | string; name: string; depth: number };

export function flattenOrgTree(nodes: Organization[], depth = 0): FlatOrgNode[] {
  const out: FlatOrgNode[] = [];
  for (const node of nodes) {
    if (node.id !== undefined) out.push({ id: node.id, name: node.name ?? `#${node.id}`, depth });
    if (node.subOrganizations?.length) out.push(...flattenOrgTree(node.subOrganizations, depth + 1));
  }
  return out;
}

function MemberChipInput(props: {
  label: string;
  users: UserItem[];
  selected: string[];
  disabled: boolean;
  testId: string;
  onChange: (next: string[]) => void;
}) {
  const { label, users, selected, disabled, testId, onChange } = props;
  const [keyword, setKeyword] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const byName = useMemo(() => new Map(users.map((user) => [user.name ?? '', user])), [users]);
  const candidates = users.filter((user) => {
    if (!user.name || selected.includes(user.name)) return false;
    if (!keyword) return true;
    return `${user.name}${user.displayName ?? ''}`.toLowerCase().includes(keyword.toLowerCase());
  }).slice(0, 8);
  const add = (name: string) => {
    if (!selected.includes(name)) onChange([...selected, name]);
    setKeyword('');
    setHighlight(0);
    inputRef.current?.focus();
  };
  return (
    <div className="s2-field s2-perm-field" data-testid={testId}>
      <span className="s2-field-label">{label}</span>
      <div className="s2-perm-chip-input" onClick={() => inputRef.current?.focus()}>
        {selected.map((name) => {
          const known = byName.has(name);
          const display = byName.get(name)?.displayName || name;
          return (
            <span key={name} className={`s2-perm-member-chip${known ? '' : ' s2-perm-member-chip-unknown'}`} title={known ? name : t('agent.perm.member.unknown')}>
              <span className="s2-perm-member-avatar" aria-hidden="true">{display.slice(0, 1).toUpperCase()}</span>
              <span>{display}</span>
              {!known && <span>{t('agent.perm.member.unknown')}</span>}
              <button
                type="button"
                aria-label={`${t('database.action.delete')} ${display}`}
                disabled={disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  onChange(selected.filter((item) => item !== name));
                }}
              >
                ✕
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          type="search"
          placeholder={t('agent.perm.member.placeholder')}
          aria-label={`${label} ${t('agent.perm.person.search')}`}
          aria-expanded={open}
          value={keyword}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onChange={(event) => {
            setKeyword(event.target.value);
            setOpen(true);
            setHighlight(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              setHighlight((prev) => Math.min(prev + 1, Math.max(candidates.length - 1, 0)));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setHighlight((prev) => Math.max(prev - 1, 0));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              const candidate = candidates[highlight];
              if (candidate?.name) add(candidate.name);
            } else if (event.key === 'Backspace' && !keyword && selected.length > 0) {
              onChange(selected.slice(0, -1));
            } else if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        {open && !disabled && candidates.length > 0 && (
          <div className="s2-perm-member-dropdown" role="listbox" aria-label={label}>
            {candidates.map((user, index) => (
              <button
                key={user.name}
                type="button"
                role="option"
                aria-selected={index === highlight}
                className={index === highlight ? 's2-perm-member-option s2-perm-member-option-active' : 's2-perm-member-option'}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => user.name && add(user.name)}
              >
                <span className="s2-perm-member-avatar" aria-hidden="true">{(user.displayName || user.name || '').slice(0, 1).toUpperCase()}</span>
                <span>{user.displayName || user.name}</span>
                <span className="s2-perm-member-account">{user.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function OrgSelector(props: {
  label: string;
  hint: string;
  orgs: FlatOrgNode[];
  selected: string[];
  disabled: boolean;
  testId: string;
  onToggle: (id: string, checked: boolean, legacyName: string) => void;
}) {
  const { label, hint, orgs, selected, disabled, testId, onToggle } = props;
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const visible = orgs.filter((node) => !keyword || node.name.toLowerCase().includes(keyword.toLowerCase()));
  const selectedNodes = orgs.filter((node) => selected.includes(String(node.id)) || selected.includes(node.name));
  const unknownSelected = selected.filter((item) => !orgs.some((node) => String(node.id) === item || node.name === item));
  return (
    <div className="s2-field s2-perm-field" data-testid={testId}>
      <span className="s2-basic-label-row">
        <span className="s2-field-label">{label}</span>
        <span className="s2-basic-count">{hint}</span>
      </span>
      <div className="s2-perm-org-selector">
        {selectedNodes.map((node) => (
          <button
            key={String(node.id)}
            type="button"
            className="s2-perm-org-chip s2-selected"
            disabled={disabled}
            aria-label={`${t('database.action.delete')} ${node.name}`}
            onClick={() => onToggle(String(node.id), false, node.name)}
          >
            ✓ {node.name} ✕
          </button>
        ))}
        {unknownSelected.map((item) => (
          <span key={item} className="s2-perm-org-chip s2-perm-org-chip-unknown">{item}</span>
        ))}
        <button
          type="button"
          className="s2-btn s2-btn-secondary s2-btn-sm"
          disabled={disabled}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {t('agent.perm.org.select')} ▾
        </button>
        {open && (
          <div className="s2-perm-org-popover">
            <input
              className="s2-input"
              type="search"
              placeholder={t('agent.perm.org.search')}
              aria-label={`${label} ${t('agent.perm.org.search')}`}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            <div className="s2-perm-org-tree">
              {visible.map((node) => {
                const orgId = String(node.id);
                const checked = selected.includes(orgId) || selected.includes(node.name);
                return (
                  <label key={orgId} className="s2-perm-org-row" style={{ paddingLeft: 8 + node.depth * 16 }}>
                    <input
                      type="checkbox"
                      aria-label={node.name}
                      disabled={disabled}
                      checked={checked}
                      onChange={(event) => onToggle(orgId, event.target.checked, node.name)}
                    />
                    <span>{node.name}</span>
                  </label>
                );
              })}
              {visible.length === 0 && <span className="s2-hint">{t('agent.perm.person.empty')}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function AgentPermissionTab(props: AgentPermissionTabProps) {
  const { editable, saving, draft, users, orgTree, dirty, onPatch, onSave } = props;
  const flatOrgs = useMemo(() => flattenOrgTree(orgTree), [orgTree]);
  const open = draft.isOpen === 1;
  const toggle = (key: 'adminOrgs' | 'viewOrgs', value: string, checked: boolean, legacyName: string) => {
    const cleaned = draft[key].filter((item) => item !== value && item !== legacyName);
    onPatch({ [key]: checked ? [...cleaned, value] : cleaned } as Partial<PermDraft>);
  };
  const userNameMap = useMemo(() => new Map(users.map((u) => [u.name ?? '', u.displayName || u.name || ''])), [users]);
  const orgNameMap = useMemo(() => new Map(flatOrgs.map((o) => [String(o.id), o.name])), [flatOrgs]);
  const summaryGroup = (title: string, members: string[], orgs: string[]) => (
    <div className="s2-perm-summary-group">
      <div className="s2-perm-summary-group-head">
        <span>{title}</span>
        <span>{t('agent.perm.overview.count', { n: members.length, m: orgs.length })}</span>
      </div>
      <div className="s2-perm-summary-chips">
        {members.length === 0 && orgs.length === 0 ? (
          <span className="s2-hint">{t('agent.perm.overview.none')}</span>
        ) : (
          <>
            {members.map((name) => <span key={name} className="s2-badge s2-badge-primary s2-perm-summary-member">{userNameMap.get(name) || name}</span>)}
            {orgs.map((org) => <span key={org} className="s2-badge s2-badge-muted s2-perm-summary-org">{orgNameMap.get(org) || org}</span>)}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="s2-perm" data-testid="agent-permission-tab">
      {!editable && <p className="s2-hint">{t('agent.perm.readonly')}</p>}
      <div className="s2-agent-perm-layout">
        <div className="s2-perm-main">
          <section className="s2-perm-agent-card">
            <div className="s2-perm-card-head">
              <span className="s2-perm-card-bar s2-perm-card-bar-primary" aria-hidden="true" />
              <h2>{t('agent.perm.card.manage')}</h2>
              <span className="s2-badge s2-badge-muted">{t('agent.perm.manage.instant')}</span>
              <span className="s2-perm-card-desc">{t('agent.perm.manage.desc')}</span>
            </div>
            <div className="s2-perm-card-body">
              <MemberChipInput
                label={t('agent.perm.field.admins')}
                users={users}
                selected={draft.admins}
                disabled={!editable || saving}
                testId="agent-perm-admins"
                onChange={(admins) => onPatch({ admins })}
              />
              <OrgSelector
                label={t('agent.perm.field.adminOrgs')}
                hint={t('agent.perm.org.hint')}
                orgs={flatOrgs}
                selected={draft.adminOrgs}
                disabled={!editable || saving}
                testId="agent-perm-admin-orgs"
                onToggle={(id, checked, name) => toggle('adminOrgs', id, checked, name)}
              />
            </div>
          </section>

          <section className="s2-perm-agent-card">
            <div className="s2-perm-card-head">
              <span className="s2-perm-card-bar s2-perm-card-bar-success" aria-hidden="true" />
              <h2>{t('agent.perm.card.access')}</h2>
              <span className={`s2-badge ${open ? 's2-badge-success' : 's2-badge-warning'}`}>
                {open ? t('agent.permSummary.open') : t('agent.perm.access.scoped')}
              </span>
              <span className="s2-perm-card-desc">{t('agent.perm.access.desc')}</span>
            </div>
            <div className="s2-perm-card-body">
              <div className="s2-perm-public-row">
                <div>
                  <div className="s2-perm-public-title">{t('agent.perm.field.isOpen')}</div>
                  <p>{t('agent.perm.isOpen.hint')}</p>
                </div>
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
              </div>
              {open ? (
                <div className="s2-perm-public-banner" role="status">{t('agent.perm.publicBanner')}</div>
              ) : (
                <>
                  <OrgSelector
                    label={t('agent.perm.field.viewOrgs')}
                    hint={t('agent.perm.org.hint')}
                    orgs={flatOrgs}
                    selected={draft.viewOrgs}
                    disabled={!editable || saving}
                    testId="agent-perm-view-orgs"
                    onToggle={(id, checked, name) => toggle('viewOrgs', id, checked, name)}
                  />
                  <MemberChipInput
                    label={t('agent.perm.field.viewers')}
                    users={users}
                    selected={draft.viewers}
                    disabled={!editable || saving}
                    testId="agent-perm-viewers"
                    onChange={(viewers) => onPatch({ viewers })}
                  />
                </>
              )}
            </div>
          </section>
        </div>

        <aside className="s2-perm-overview" data-testid="agent-perm-overview">
          <div className="s2-perm-card-head">
            <h3>{t('agent.perm.overview.title')}</h3>
            <span className={`s2-badge ${dirty ? 's2-badge-warning' : 's2-badge-success'}`}>
              {dirty ? t('agent.perm.dirty.tag') : t('agent.perm.overview.saved')}
            </span>
          </div>
          <div className="s2-perm-overview-body">
            <div className="s2-perm-policy-box">
              <span>{t('agent.perm.overview.policy')}</span>
              <strong>{open ? t('agent.permSummary.open') : t('agent.perm.access.scoped')}</strong>
            </div>
            {summaryGroup(t('agent.perm.card.manage'), draft.admins, draft.adminOrgs)}
            {summaryGroup(t('agent.perm.card.access'), open ? [] : draft.viewers, open ? [] : draft.viewOrgs)}
            <p className="s2-perm-overview-hint">{t('agent.perm.hint')}</p>
          </div>
          {editable && (
            <div className="s2-perm-overview-foot">
              <button type="button" className="s2-btn" data-testid="agent-perm-save" disabled={saving || !dirty} onClick={onSave}>
                {saving ? t('agent.editor.saving') : t('agent.perm.save')}
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export default AgentPermissionTab;
