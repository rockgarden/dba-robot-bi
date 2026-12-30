// 语义建模·模型详情·权限页签(切片 p4b-3;mockup smModelDetail 权限页签锚点——右卡
// 「行级权限(部门过滤)」为 mockup 规划态演示,不迁;行权限真实载体=授权模态 dimensionFilters)。
// 邀请成员卡=legacy PermissionAdminForm 修正版:onValuesChange 即改即存(AdminForm:83)改显式
// 保存+dirty 门禁(P4a-1 域权限同款修正),保存体=getModel 整行 spread+权限五字段(isOpen 归一
// 0|1)防整对象覆盖清空;资源授权表=legacy PermissionTable(queryGroup 四接口 GET queryGroup/
// POST createGroup|updateGroup|removeGroup,AUTH /api/auth/);授权组织列不迁(legacy 仅
// APP_TARGET=inner 显示,任务包签字点 4);授权模态=PermissionCreateDrawer 收口:基本信息+
// 列权限双清单(仅 sensitiveLevel=2 的维度/指标,bizName 数组)+行权限表达式。
// 人员多选/组织树复用 domain/permission-tab PersonPicker+P3-3 契约;提交态手写禁 useMutation。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNDomain } from '../../shared/i18n/zh-CN-domain';
import { zhCNModel } from '../../shared/i18n/zh-CN-model';
import { Modal } from '../../shared/ui/modal';
import { useUnsavedGuard } from '../../shared/ui/use-unsaved-guard';
import { reportAction } from '../telemetry/telemetry';
import { getUserList, getOrganizationTree, queryDimensionList, queryMetricList } from '../domain/api';
import type { Organization } from '../domain/api';
import { PersonPicker } from '../domain/permission-tab';
import { getModel, updateModel } from './api';
import type { AuthGroupRow } from './api';
import {
  createGroupAuth,
  queryGroupList,
  removeGroupAuth,
  updateGroupAuth,
} from './api';

// 模型域字典已随本模块注册(zh-CN-model;i18n 第五刀合并语义幂等,权限键第七刀追加)。
registerMessages(zhCNDomain);
registerMessages(zhCNModel);

/** 邀请成员草稿(isOpen 以 0|1 存储,后端 DomainReq 同款)。 */
type PermDraft = {
  admins: string[];
  adminOrgs: string[];
  viewers: string[];
  viewOrgs: string[];
  isOpen: number;
};

const asList = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

/** 授权模态草稿。 */
type GroupDraft = {
  name: string;
  authorizedUsers: string[];
  authorizedDepartmentIds: string[];
  dimensions: string[];
  metrics: string[];
  expr: string;
  exprDesc: string;
};

const emptyGroupDraft = (): GroupDraft => ({
  name: '',
  authorizedUsers: [],
  authorizedDepartmentIds: [],
  dimensions: [],
  metrics: [],
  expr: '',
  exprDesc: '',
});

export function ModelPermissionTab({ modelId, editable }: { modelId: number; editable: boolean }) {
  const message = useMessage();
  const queryClient = useQueryClient();

  // ---- 邀请成员卡(getModel 复用详情页缓存;显式保存)----
  const modelQuery = useQuery({
    queryKey: ['model', 'detail', modelId],
    queryFn: () => getModel(modelId),
  });
  const baseModel = modelQuery.data ?? null;

  const [permDraft, setPermDraft] = useState<PermDraft | null>(null);
  const [basePermSnapshot, setBasePermSnapshot] = useState('');
  useEffect(() => {
    if (baseModel && !permDraft) {
      const next: PermDraft = {
        admins: asList(baseModel.admins),
        adminOrgs: asList(baseModel.adminOrgs),
        viewers: asList(baseModel.viewers),
        viewOrgs: asList(baseModel.viewOrgs),
        isOpen: baseModel.isOpen ? 1 : 0,
      };
      setPermDraft(next);
      setBasePermSnapshot(JSON.stringify(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseModel]);
  const permDirty = permDraft != null && JSON.stringify(permDraft) !== basePermSnapshot;
  const unsaved = useUnsavedGuard(permDirty);

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: getUserList,
  });
  const orgQuery = useQuery({
    queryKey: ['organizations'],
    queryFn: getOrganizationTree,
  });
  const users = usersQuery.data ?? [];
  const orgTree = orgQuery.data ?? [];

  const [permSaving, setPermSaving] = useState(false);
  const savePerm = async () => {
    if (!permDraft || !baseModel || permSaving || !editable) {
      return;
    }
    setPermSaving(true);
    try {
      await updateModel({
        ...(baseModel as Record<string, unknown>),
        admins: permDraft.admins,
        adminOrgs: permDraft.adminOrgs,
        viewers: permDraft.viewers,
        viewOrgs: permDraft.viewOrgs,
        isOpen: permDraft.isOpen,
      });
      reportAction('permission.invite.save', 'success');
      message.success(t('model.permission.save.success'));
      setBasePermSnapshot(JSON.stringify(permDraft));
      await queryClient.invalidateQueries({ queryKey: ['model', 'detail', modelId] });
    } catch {
      reportAction('permission.invite.save', 'fail');
      message.error(t('model.permission.save.fail'));
    } finally {
      setPermSaving(false);
    }
  };

  // ---- 资源授权表 ----
  const groupQuery = useQuery({
    queryKey: ['model', 'authGroups', modelId],
    queryFn: () => queryGroupList(modelId),
  });
  useEffect(() => {
    if (groupQuery.isError) {
      reportAction('permission.group.load', 'fail');
    }
  }, [groupQuery.isError]);
  const groups = groupQuery.data ?? [];

  // 列权限名称映射清单源(全量 queryDimension/queryMetric;bizName→name)
  const dimensionQuery = useQuery({
    queryKey: ['dimension', 'list', modelId],
    queryFn: () => queryDimensionList(modelId),
  });
  const metricQuery = useQuery({
    queryKey: ['metric', 'listAll', modelId],
    queryFn: () => queryMetricList(modelId),
  });
  // useMemo 稳定引用(清单过滤 useMemo 依赖,否则每次渲染换新数组)
  const dimensionRows = useMemo(() => dimensionQuery.data?.list ?? [], [dimensionQuery.data]);
  const metricRows = useMemo(() => metricQuery.data?.list ?? [], [metricQuery.data]);

  const userLabel = (name: string) => {
    const found = users.find((user) => user.name === name);
    return found?.displayName || name;
  };
  /** 列权限渲染(authRules[0].dimensions/metrics bizName→维度/指标 name;legacy PermissionTable)。 */
  const permLabel = (row: AuthGroupRow) => {
    const rule = row.authRules?.[0];
    if (!rule) {
      return '-';
    }
    const dims = asList(rule.dimensions);
    const mets = asList(rule.metrics);
    const dimNames = dimensionRows
      .filter((item) => dims.includes(String(item.bizName)))
      .map((item) => item.name || String(item.bizName));
    const metNames = metricRows
      .filter((item) => mets.includes(String(item.bizName)))
      .map((item) => item.name || String(item.bizName));
    const words = [...dimNames, ...metNames].join(',');
    return words || '-';
  };

  // ---- 删除两步 ----
  const [deleteTarget, setDeleteTarget] = useState<AuthGroupRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!deleteTarget) {
      setDeleting(false);
    }
  }, [deleteTarget]);
  const doDelete = async () => {
    if (!deleteTarget?.groupId || deleting) {
      return;
    }
    setDeleting(true);
    try {
      await removeGroupAuth({ modelId, groupId: deleteTarget.groupId });
      reportAction('permission.group.remove', 'success');
      message.success(t('model.permission.remove.success'));
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['model', 'authGroups', modelId] });
    } catch {
      reportAction('permission.group.remove', 'fail');
      message.error(t('model.permission.remove.fail'));
    } finally {
      setDeleting(false);
    }
  };

  // ---- 授权模态(新建/编辑)----
  const [groupTarget, setGroupTarget] = useState<AuthGroupRow | 'new' | null>(null);
  const [groupDraft, setGroupDraft] = useState<GroupDraft>(emptyGroupDraft);
  const [groupSaving, setGroupSaving] = useState(false);
  const openGroup = (target: AuthGroupRow | 'new') => {
    if (target === 'new') {
      setGroupDraft(emptyGroupDraft());
    } else {
      const rule = target.authRules?.[0];
      setGroupDraft({
        name: target.name || '',
        authorizedUsers: asList(target.authorizedUsers),
        authorizedDepartmentIds: asList(target.authorizedDepartmentIds),
        dimensions: asList(rule?.dimensions),
        metrics: asList(rule?.metrics),
        // 行权限回填:数组包裹单条取 [0](legacy form.setFieldsValue dimensionFilters[0])
        expr: asList(target.dimensionFilters)[0] || '',
        exprDesc: target.dimensionFilterDescription || '',
      });
    }
    setGroupTarget(target);
  };

  /** 列权限清单勾选(仅敏感度=2 进列,legacy sourceList filter sensitiveLevel===2)。 */
  const sensitiveDims = useMemo(
    () => dimensionRows.filter((item) => item.sensitiveLevel === 2),
    [dimensionRows],
  );
  const sensitiveMets = useMemo(
    () => metricRows.filter((item) => item.sensitiveLevel === 2),
    [metricRows],
  );

  const saveGroup = async () => {
    if (!groupTarget || groupSaving || !editable) {
      return;
    }
    if (!groupDraft.name.trim()) {
      message.error(t('model.permission.group.name.required'));
      return;
    }
    const base = groupTarget === 'new' ? null : (groupTarget as AuthGroupRow);
    setGroupSaving(true);
    try {
      const body = {
        ...(base as Record<string, unknown> | null),
        ...(base?.groupId != null ? { groupId: base.groupId } : {}),
        modelId,
        name: groupDraft.name.trim(),
        authorizedUsers: groupDraft.authorizedUsers,
        authorizedDepartmentIds: groupDraft.authorizedDepartmentIds,
        dimensionFilters: [groupDraft.expr.trim()].filter((part) => part.length > 0),
        dimensionFilterDescription: groupDraft.exprDesc,
        authRules: [
          {
            dimensions: groupDraft.dimensions,
            metrics: groupDraft.metrics,
          },
        ],
      };
      if (base?.groupId != null) {
        await updateGroupAuth(body);
      } else {
        await createGroupAuth(body);
      }
      reportAction('permission.group.save', 'success');
      message.success(t('model.permission.save.success'));
      setGroupTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['model', 'authGroups', modelId] });
    } catch {
      reportAction('permission.group.save', 'fail');
      message.error(t('model.permission.save.fail'));
    } finally {
      setGroupSaving(false);
    }
  };

  /** 双清单勾选列(维度/指标两组;s2-check-list 先例)。 */
  const checkList = (
    kind: 'dimensions' | 'metrics',
    rows: { id?: number; name?: string; bizName?: string }[],
    testId: string,
  ) => (
    <div className="s2-field" data-testid={testId}>
      <span className="s2-field-label">
        {kind === 'dimensions' ? t('model.permission.group.dim.list') : t('model.permission.group.metric.list')}
      </span>
      <div className="s2-check-list">
        {rows.length === 0 ? (
          <span className="s2-hint">{t('model.permission.group.list.empty')}</span>
        ) : (
          rows.map((item) => {
            const key = String(item.bizName ?? item.id ?? '');
            const checked = groupDraft[kind].includes(key);
            return (
              <label key={key} className="s2-check-row">
                <input
                  type="checkbox"
                  data-testid={`${testId}-opt-${item.id ?? key}`}
                  disabled={!editable}
                  checked={checked}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...groupDraft[kind], key]
                      : groupDraft[kind].filter((existing) => existing !== key);
                    setGroupDraft({ ...groupDraft, [kind]: next });
                  }}
                />
                <span className="s2-field-label">{item.name || key}</span>
              </label>
            );
          })
        )}
      </div>
    </div>
  );

  /** 组织多选(P3-3 契约 getOrganizationTree;后端按组织 ID 字符串匹配,兼容历史名称回填)。 */
  const orgCheckList = (
    selected: string[],
    testId: string,
    onToggle: (orgId: string, checked: boolean, legacyName?: string) => void,
  ) => {
    const flat: { id: number | string; name: string; depth: number }[] = [];
    const walk = (nodes: Organization[], depth: number) => {
      for (const node of nodes) {
        if (node.id !== undefined) {
          flat.push({ id: node.id, name: node.name ?? `#${node.id}`, depth });
        }
        if (node.subOrganizations && node.subOrganizations.length > 0) {
          walk(node.subOrganizations, depth + 1);
        }
      }
    };
    walk(orgTree, 0);
    return (
      <div className="s2-field" data-testid={testId}>
        <span className="s2-field-label">{t('model.permission.group.field.orgs')}</span>
        <div className="s2-check-list">
          {flat.length === 0 ? (
            <span className="s2-hint">{t('model.permission.group.list.empty')}</span>
          ) : (
            flat.map((org) => {
              const orgId = String(org.id);
              const checked = selected.includes(orgId) || selected.includes(org.name);
              return (
                <label key={orgId} className="s2-check-row" style={org.depth > 0 ? { paddingLeft: org.depth * 16 } : undefined}>
                  <input
                    type="checkbox"
                    data-testid={`${testId}-opt-${org.id}`}
                    disabled={!editable}
                    checked={checked}
                    onChange={(event) => onToggle(orgId, event.target.checked, org.name)}
                  />
                  <span className="s2-field-label">{org.name}</span>
                </label>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const togglePerm = (
    key: 'admins' | 'adminOrgs' | 'viewers' | 'viewOrgs',
    value: string,
    checked: boolean,
    legacyName?: string,
  ) => {
    if (!permDraft) {
      return;
    }
    const cleaned = permDraft[key].filter(
      (item) => item !== value && (legacyName === undefined || item !== legacyName),
    );
    const next = checked ? [...cleaned, value] : cleaned;
    setPermDraft({ ...permDraft, [key]: next });
  };

  return (
    <section className="s2-dataset-tab" data-testid="permission-tab">
      {!editable && <p className="s2-hint">{t('model.permission.readonly')}</p>}

      {/* 邀请成员双列卡(显式保存修正) */}
      <div className="s2-dataset-tab" data-testid="permission-invite-card">
        {permDraft && (
          <div className="s2-perm-grid-2">
            <section className="s2-card s2-perm-panel">
              <div className="s2-perm-panel-head">
                <div className="s2-perm-panel-title-wrap">
                  <span className="s2-perm-bar s2-perm-bar-primary" aria-hidden="true" />
                  <h2 className="s2-perm-panel-title">{t('model.permission.card.manage')}</h2>
                </div>
                <span className="s2-badge s2-badge-muted">{t('model.permission.card.invite')}</span>
              </div>
              <div className="s2-perm-panel-body">
                <p className="s2-hint">{t('model.permission.hint')}</p>
                <PersonPicker
                  label={t('model.permission.field.admins')}
                  users={users}
                  selected={permDraft.admins}
                  disabled={!editable}
                  testId="permission-invite-admins"
                  onToggle={(name, checked) => togglePerm('admins', name, checked)}
                />
                {orgCheckList(permDraft.adminOrgs, 'permission-invite-admin-orgs', (orgId, checked, legacyName) =>
                  togglePerm('adminOrgs', orgId, checked, legacyName),
                )}
              </div>
            </section>

            <section className="s2-card s2-perm-panel">
              <div className="s2-perm-panel-head">
                <div className="s2-perm-panel-title-wrap">
                  <span className="s2-perm-bar s2-perm-bar-success" aria-hidden="true" />
                  <h2 className="s2-perm-panel-title">{t('model.permission.card.access')}</h2>
                  <span className={`s2-badge ${permDraft.isOpen === 1 ? 's2-badge-success' : 's2-badge-primary'}`}>
                    {permDraft.isOpen === 1
                      ? t('domain.perm.scope.open')
                      : t('domain.perm.scope.restricted')}
                  </span>
                </div>
                <label className="s2-field-check" data-testid="permission-invite-open">
                  <input
                    type="checkbox"
                    className="s2-toggle"
                    aria-label={t('model.permission.field.isOpen')}
                    disabled={!editable}
                    checked={permDraft.isOpen === 1}
                    onChange={(event) => setPermDraft({ ...permDraft, isOpen: event.target.checked ? 1 : 0 })}
                  />
                  <span className="s2-field-label">{t('model.permission.field.isOpen')}</span>
                </label>
              </div>
              <div className="s2-perm-panel-body">
                {permDraft.isOpen === 1 ? (
                  <div className="s2-perm-open-banner" role="status">
                    {t('model.permission.scope.open')}
                  </div>
                ) : (
                  <>
                    <p className="s2-hint">{t('model.permission.scope.restricted')}</p>
                    <PersonPicker
                      label={t('model.permission.field.viewers')}
                      users={users}
                      selected={permDraft.viewers}
                      disabled={!editable}
                      testId="permission-invite-viewers"
                      onToggle={(name, checked) => togglePerm('viewers', name, checked)}
                    />
                    {orgCheckList(permDraft.viewOrgs, 'permission-invite-view-orgs', (orgId, checked, legacyName) =>
                      togglePerm('viewOrgs', orgId, checked, legacyName),
                    )}
                  </>
                )}
              </div>
            </section>
          </div>
        )}

        {editable && (
          <div className="s2-card s2-perm-savebar">
            <div className="s2-perm-savebar-left">
              <span className="s2-qa-title">{t('model.permission.card.invite')}</span>
              {permDirty && (
                <span className="s2-badge s2-badge-warning" data-testid="permission-invite-dirty">
                  {t('model.permission.dirty.tag')}
                </span>
              )}
            </div>
            <button
              type="button"
              className="s2-btn"
              data-testid="permission-invite-save"
              disabled={permSaving || !permDirty}
              onClick={() => void savePerm()}
            >
              {permSaving ? t('model.permission.saving') : t('model.permission.save')}
            </button>
          </div>
        )}
      </div>

      {/* 资源授权表 */}
      <section className="s2-card s2-perm-panel" data-testid="permission-group-card">
        <div className="s2-perm-panel-head">
          <div className="s2-perm-panel-title-wrap">
            <span className="s2-perm-bar s2-perm-bar-primary" aria-hidden="true" />
            <h2 className="s2-perm-panel-title">{t('model.permission.group.title')}</h2>
          </div>
          {editable && (
            <button
              type="button"
              className="s2-btn"
              data-testid="permission-group-create"
              onClick={() => openGroup('new')}
            >
              {t('model.permission.group.create')}
            </button>
          )}
        </div>
        <div className="s2-perm-panel-body">
          {groupQuery.isLoading ? (
            <p className="s2-empty">{t('common.loading')}</p>
          ) : groupQuery.isError ? (
            <p className="s2-empty">{t('model.permission.group.load.error')}</p>
          ) : groups.length === 0 ? (
            <p className="s2-empty" data-testid="permission-group-empty">
              {t('model.permission.group.empty')}
            </p>
          ) : (
            <div className="s2-table-wrap">
              <table className="s2-table">
                <thead>
                  <tr>
                    <th>{t('model.permission.group.col.id')}</th>
                    <th>{t('model.permission.group.col.name')}</th>
                    <th>{t('model.permission.group.col.users')}</th>
                    <th>{t('model.permission.group.col.perm')}</th>
                    <th className="s2-col-action">{t('model.permission.group.col.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((row) => (
                    <tr key={row.groupId} data-testid={`permission-group-row-${row.groupId}`}>
                      <td>{row.groupId ?? '-'}</td>
                      <td>{row.name || '-'}</td>
                      <td className="s2-col-desc">
                        {asList(row.authorizedUsers).map(userLabel).join(',') || '-'}
                      </td>
                      <td className="s2-col-desc">{permLabel(row)}</td>
                      <td className="s2-col-action">
                        {editable && (
                          <span className="s2-ds-actions">
                            <button
                              type="button"
                              className="s2-link"
                              data-testid={`permission-group-edit-${row.groupId}`}
                              onClick={() => openGroup(row)}
                            >
                              {t('model.permission.group.edit')}
                            </button>
                            <button
                              type="button"
                              className="s2-link s2-link-danger"
                              data-testid={`permission-group-delete-${row.groupId}`}
                              onClick={() => setDeleteTarget(row)}
                            >
                              {t('model.permission.group.delete')}
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* 行级自动部门过滤只读规划说明卡（严禁伪造能力：全部控件 disabled，引导使用上方资源授权组） */}
      <section className="s2-card s2-perm-panel s2-perm-planning-card" data-testid="model-row-perm-planning">
        <div className="s2-perm-panel-head">
          <div className="s2-perm-panel-title-wrap">
            <span className="s2-perm-bar s2-perm-bar-warning" aria-hidden="true" />
            <h2 className="s2-perm-panel-title">{t('model.permission.rowPlanning.title')}</h2>
            <span className="s2-badge s2-badge-warning">{t('model.permission.rowPlanning.badge')}</span>
          </div>
          <label className="s2-field-check">
            <input
              type="checkbox"
              className="s2-toggle"
              disabled
              checked={false}
              aria-label={t('model.permission.rowPlanning.toggle')}
              readOnly
            />
            <span className="s2-hint">{t('model.permission.rowPlanning.toggle')}</span>
          </label>
        </div>
        <div className="s2-perm-panel-body">
          <div className="s2-alert-warn" role="note">
            {t('model.permission.rowPlanning.notice')}
          </div>
          <div className="s2-ed-form-grid">
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="model-row-perm-dim">
                {t('model.permission.rowPlanning.dim')}
              </label>
              <select id="model-row-perm-dim" className="s2-input s2-input-readonly" disabled value="">
                <option value="">{t('model.permission.rowPlanning.dimPlaceholder')}</option>
              </select>
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="model-row-perm-rule">
                {t('model.permission.rowPlanning.rule')}
              </label>
              <input
                id="model-row-perm-rule"
                className="s2-input s2-input-readonly"
                type="text"
                disabled
                value=""
                placeholder={t('model.permission.rowPlanning.rulePlaceholder')}
                readOnly
              />
            </div>
          </div>
        </div>
      </section>

      {/* 授权模态(基本信息+列权限双清单+行权限) */}
      {groupTarget && (
        <Modal
          open
          onClose={() => setGroupTarget(null)}
          busy={groupSaving}
          ariaLabel={t('model.permission.group.title')}
          testId="permission-group-modal"
          dialogClassName="s2-modal s2-modal-wide"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">
              {groupTarget === 'new'
                ? t('model.permission.group.create')
                : t('model.permission.group.edit')}
            </p>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="permission-group-name">{t('model.permission.group.field.name')}</label>
              <input
                id="permission-group-name"
                className="s2-input"
                data-testid="permission-group-name"
                disabled={!editable}
                value={groupDraft.name}
                onChange={(event) => setGroupDraft({ ...groupDraft, name: event.target.value })}
              />
            </div>
            <PersonPicker
              label={t('model.permission.group.field.users')}
              users={users}
              selected={groupDraft.authorizedUsers}
              disabled={!editable}
              testId="permission-group-users"
              onToggle={(name, checked) =>
                setGroupDraft({
                  ...groupDraft,
                  authorizedUsers: checked
                    ? [...groupDraft.authorizedUsers, name]
                    : groupDraft.authorizedUsers.filter((item) => item !== name),
                })
              }
            />
            {orgCheckList(groupDraft.authorizedDepartmentIds, 'permission-group-orgs', (orgId, checked, legacyName) => {
              const cleaned = groupDraft.authorizedDepartmentIds.filter(
                (item) => item !== orgId && (legacyName === undefined || item !== legacyName),
              );
              setGroupDraft({
                ...groupDraft,
                authorizedDepartmentIds: checked ? [...cleaned, orgId] : cleaned,
              });
            })}
            {checkList('dimensions', sensitiveDims, 'permission-group-dims')}
            {checkList('metrics', sensitiveMets, 'permission-group-mets')}
            <p className="s2-hint">{t('model.permission.group.perm.hint')}</p>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="permission-group-expr">{t('model.permission.group.field.expr')}</label>
              <textarea
                id="permission-group-expr"
                className="s2-input s2-textarea s2-mono"
                data-testid="permission-group-expr"
                rows={3}
                disabled={!editable}
                value={groupDraft.expr}
                onChange={(event) => setGroupDraft({ ...groupDraft, expr: event.target.value })}
              />
            </div>
            <div className="s2-field">
              <label className="s2-field-label" htmlFor="permission-group-expr-desc">{t('model.permission.group.field.exprDesc')}</label>
              <input
                id="permission-group-expr-desc"
                className="s2-input"
                data-testid="permission-group-expr-desc"
                disabled={!editable}
                value={groupDraft.exprDesc}
                onChange={(event) => setGroupDraft({ ...groupDraft, exprDesc: event.target.value })}
              />
            </div>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="permission-group-cancel"
                disabled={groupSaving}
                onClick={() => setGroupTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              {editable && (
                <button
                  type="button"
                  className="s2-btn"
                  data-testid="permission-group-save"
                  disabled={groupSaving}
                  onClick={() => void saveGroup()}
                >
                  {groupSaving ? t('model.permission.saving') : t('model.permission.save')}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          busy={deleting}
          ariaLabel={t('model.permission.group.delete')}
          testId="permission-group-delete-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('model.permission.group.delete')}</p>
            <p className="s2-json-hint">
              {t('model.permission.group.delete.body').replace('{name}', deleteTarget.name ?? '')}
            </p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="permission-group-delete-cancel"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('database.action.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="permission-group-delete-confirm"
                disabled={deleting}
                onClick={() => void doDelete()}
              >
                {deleting ? t('database.action.deleting') : t('database.action.confirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {unsaved.blockerNode}

      {unsaved.blocked && (
        <Modal
          open
          onClose={unsaved.stay}
          ariaLabel={t('domain.leave.title')}
          testId="model-permission-leave-modal"
        >
          <div className="s2-modal-body">
            <p className="s2-sql-title">{t('domain.leave.title')}</p>
            <p className="s2-json-hint">{t('domain.leave.body')}</p>
            <div className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="model-permission-leave-stay"
                onClick={unsaved.stay}
              >
                {t('domain.leave.stay')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-danger"
                data-testid="model-permission-leave-discard"
                onClick={() => {
                  if (basePermSnapshot) {
                    setPermDraft(JSON.parse(basePermSnapshot) as PermDraft);
                  }
                  unsaved.proceed();
                }}
              >
                {t('domain.leave.discard')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default ModelPermissionTab;
