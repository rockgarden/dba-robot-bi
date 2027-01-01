// 用户管理模态(切片 p5-2;legacy UserManagement.tsx 186 行等价:列表+搜索(后端 name 模糊)+
// 前端分页 10+新增/编辑表单(新增五键 password=ECB 密文,编辑 isAdmin 下拉;name disabled 仍传)+
// 删除两步+isSelf 禁删)。手写提交态(禁 useMutation 红线)。
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { reportAction } from '../telemetry/telemetry';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { addUser, deleteUser, getUserList, updateUser, type UserItem } from './api';
import { encryptLoginPassword } from './crypto';
import { buildUserSaveBody, isSelf, isValidEmail, validatePasswordRule } from './shell-logic';

type Props = { currentUser: { id?: number; name?: string } | null; onClose: () => void };

const PAGE_SIZE = 10;

export function UserManagementModal({ currentUser, onClose }: Props) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  // 表单区:creating=新增,editing=编辑(互斥渲染同一表单)
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<UserItem | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [isAdmin, setIsAdmin] = useState<0 | 1>(0);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const listQuery = useQuery({
    queryKey: ['shell', 'userList', search],
    queryFn: () => getUserList(search.trim() ? { name: search.trim() } : undefined),
  });
  const users = listQuery.data ?? [];
  const pageCount = Math.max(1, Math.ceil(users.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = users.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['shell', 'userList'] });
  };

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPassword('');
    setDisplayName('');
    setEmail('');
    setIsAdmin(0);
    setFormError('');
    setCreating(true);
  };

  const openEdit = (record: UserItem) => {
    setCreating(false);
    setEditing(record);
    setName(record.name);
    setPassword('');
    setDisplayName(record.displayName ?? '');
    setEmail(record.email ?? '');
    setIsAdmin(record.isAdmin === 1 ? 1 : 0);
    setFormError('');
  };

  const closeForm = () => {
    setCreating(false);
    setEditing(null);
    setFormError('');
  };

  const submitForm = async () => {
    if (!name.trim()) {
      setFormError(t('userMgmt.form.name.required'));
      return;
    }
    if (!editing) {
      if (!password) {
        setFormError(t('userMgmt.form.password.required'));
        return;
      }
      const lengthError = validatePasswordRule(password);
      if (lengthError) {
        setFormError(t('password.new.length'));
        return;
      }
    }
    if (email.trim() && !isValidEmail(email.trim())) {
      setFormError(t('userMgmt.form.email.invalid'));
      return;
    }
    setFormError('');
    setBusy(true);
    try {
      // 新增五键(password=legacy ECB 密文);编辑恰六键(name disabled 仍传,isAdmin 下拉)
      const body = buildUserSaveBody({
        editing,
        name: name.trim(),
        password: encryptLoginPassword(password),
        displayName: displayName.trim(),
        email: email.trim(),
        isAdmin,
      });
      if (editing) {
        await updateUser(body as { id: number; name: string; displayName?: string; email?: string; isAdmin?: number });
      } else {
        await addUser(body as { name: string; password: string; displayName?: string; email?: string });
      }
      reportAction(editing ? 'shell.user.update' : 'shell.user.create', 'success');
      message.success(t('userMgmt.save.success'));
      closeForm();
      refresh();
    } catch (err) {
      reportAction(editing ? 'shell.user.update' : 'shell.user.create', 'fail');
      setFormError(String(err instanceof Error ? err.message : err) || t('userMgmt.save.fail'));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async (id: number) => {
    setBusy(true);
    try {
      await deleteUser(id);
      reportAction('shell.user.delete', 'success');
      message.success(t('userMgmt.delete.success'));
      setDeletingId(null);
      if (editing?.id === id) {
        closeForm();
      }
      refresh();
    } catch (err) {
      reportAction('shell.user.delete', 'fail');
      message.error(`${t('userMgmt.delete.fail')}: ${String(err instanceof Error ? err.message : err)}`);
    } finally {
      setBusy(false);
    }
  };

  const formOpen = creating || editing !== null;

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      ariaLabel={t('userMgmt.title')}
      testId="shell-usermgmt-modal"
      dialogClassName="s2-modal s2-acct-modal s2-acct-modal-usermgmt"
    >
      <div className="s2-acct-head">
        <div className="s2-acct-head-title">
          <h3 className="s2-acct-title">{t('userMgmt.title')}</h3>
          <span className="s2-badge s2-badge-primary">
            {t('userMgmt.count', { count: String(users.length) })}
          </span>
        </div>
        <div className="s2-acct-head-actions">
          <input
            className="s2-input s2-mydata-search"
            data-testid="shell-usermgmt-search"
            placeholder={t('userMgmt.search')}
            aria-label={t('userMgmt.search')}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
          />
          <button type="button" className="s2-btn s2-btn-sm" data-testid="shell-usermgmt-create" onClick={openCreate}>
            {t('userMgmt.create')}
          </button>
          <button
            type="button"
            className="s2-acct-close"
            disabled={busy}
            aria-label={t('shell.modal.close')}
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </div>

      <div className="s2-usermgmt-workbench">
        <div className="s2-usermgmt-main">
          <div className="s2-table-scroll">
            <table className="s2-table" data-testid="shell-usermgmt-table">
              <thead>
                <tr>
                  <th>{t('userMgmt.col.id')}</th>
                  <th>{t('userMgmt.col.name')}</th>
                  <th>{t('userMgmt.col.displayName')}</th>
                  <th>{t('userMgmt.col.email')}</th>
                  <th>{t('userMgmt.col.isAdmin')}</th>
                  <th>{t('userMgmt.col.lastLogin')}</th>
                  <th>{t('userMgmt.col.action')}</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((user) => {
                  const self = isSelf(user, currentUser);
                  const active = editing?.id === user.id;
                  return (
                    <tr
                      key={user.id}
                      data-testid={`shell-usermgmt-row-${user.id}`}
                      className={active ? 's2-row-active' : undefined}
                    >
                      <td className="s2-mono">{user.id}</td>
                      <td>{user.name}</td>
                      <td>{user.displayName ?? '-'}</td>
                      <td>{user.email ?? '-'}</td>
                      <td>
                        <span className={`s2-badge ${user.isAdmin === 1 ? 's2-badge-primary' : 's2-badge-muted'}`}>
                          {user.isAdmin === 1 ? t('userMgmt.isAdmin.yes') : t('userMgmt.isAdmin.no')}
                        </span>
                      </td>
                      <td>{user.lastLogin ?? '-'}</td>
                      <td>
                        <button
                          type="button"
                          className="s2-link"
                          data-testid={`shell-usermgmt-edit-${user.id}`}
                          onClick={() => openEdit(user)}
                        >
                          {t('userMgmt.edit')}
                        </button>
                        {deletingId === user.id ? (
                          <span className="s2-confirm-inline">
                            {t('userMgmt.delete.modal')}
                            <button
                              type="button"
                              className="s2-link s2-link-danger"
                              data-testid={`shell-usermgmt-delete-confirm-${user.id}`}
                              disabled={busy}
                              onClick={() => void confirmDelete(user.id)}
                            >
                              {t('userMgmt.delete.ok')}
                            </button>
                            <button type="button" className="s2-link" onClick={() => setDeletingId(null)}>
                              {t('userMgmt.delete.cancel')}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="s2-link s2-link-danger"
                            data-testid={`shell-usermgmt-delete-${user.id}`}
                            disabled={self}
                            title={self ? t('userMgmt.selfDelete.title') : undefined}
                            onClick={() => setDeletingId(user.id)}
                          >
                            {t('userMgmt.delete')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {pageRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="s2-empty-cell" data-testid="shell-usermgmt-empty">
                      {t('userMgmt.empty')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="s2-usermgmt-pagerbar">
            <span className="s2-hint">
              {t('userMgmt.pageInfo')
                .replace('{from}', String(users.length === 0 ? 0 : safePage * PAGE_SIZE + 1))
                .replace('{to}', String(safePage * PAGE_SIZE + pageRows.length))
                .replace('{total}', String(users.length))}
            </span>
          {users.length > PAGE_SIZE && (
            <div className="s2-pager" data-testid="shell-usermgmt-pager">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="shell-usermgmt-prev"
                disabled={safePage === 0}
                onClick={() => setPage(safePage - 1)}
              >
                ‹
              </button>
              <span className="s2-hint">
                {safePage + 1} / {pageCount}
              </span>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="shell-usermgmt-next"
                disabled={safePage >= pageCount - 1}
                onClick={() => setPage(safePage + 1)}
              >
                ›
              </button>
            </div>
          )}
          </div>
        </div>

        <aside className="s2-usermgmt-side">
          {formOpen ? (
            <form
              className="s2-usermgmt-form"
              data-testid="shell-usermgmt-form"
              onSubmit={(event) => {
                event.preventDefault();
                void submitForm();
              }}
            >
              <div className="s2-usermgmt-side-head">
                <span className="s2-badge s2-badge-primary">
                  {editing ? t('userMgmt.edit.modalTitle') : t('userMgmt.create.modalTitle')}
                </span>
                <h4 className="s2-usermgmt-side-name">{name || t('userMgmt.create.modalTitle')}</h4>
              </div>
              <div className="s2-usermgmt-form-card">
              <div className="s2-usermgmt-grid2">
              <label className="s2-field">
                <span className="s2-field-label"><span className="s2-required" aria-hidden="true">*</span> {t('userMgmt.form.name')}</span>
                <input
                  className="s2-input"
                  data-testid="shell-usermgmt-name"
                  disabled={editing !== null}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              {!editing && (
                <label className="s2-field">
                  <span className="s2-field-label">{t('userMgmt.form.password')}</span>
                  <input
                    type="password"
                    className="s2-input"
                    data-testid="shell-usermgmt-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
              )}
              <label className="s2-field">
                <span className="s2-field-label">{t('userMgmt.form.displayName')}</span>
                <input
                  className="s2-input"
                  data-testid="shell-usermgmt-displayname"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                />
              </label>
              </div>
              <label className="s2-field">
                <span className="s2-field-label">{t('userMgmt.form.email')}</span>
                <input
                  className="s2-input s2-input-lg s2-mono"
                  data-testid="shell-usermgmt-email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              {editing && (
                <div className="s2-usermgmt-role-card">
                  <div>
                    <div className="s2-usermgmt-role-title">{t('userMgmt.form.role')}</div>
                    <p className="s2-hint">{t('userMgmt.form.role.desc')}</p>
                  </div>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={t('userMgmt.form.role')}
                    data-testid="shell-usermgmt-isadmin"
                    className="s2-toggle s2-toggle-lg"
                    checked={isAdmin === 1}
                    onChange={(event) => setIsAdmin(event.target.checked ? 1 : 0)}
                  />
                </div>
              )}
              </div>
              {formError && <p className="s2-field-error">{formError}</p>}
              <div className="s2-usermgmt-form-foot">
                <span className="s2-hint">{t('userMgmt.form.savedHint')}</span>
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary s2-btn-sm"
                  data-testid="shell-usermgmt-form-cancel"
                  onClick={closeForm}
                >
                  {t('userMgmt.form.reset')}
                </button>
                <button
                  type="submit"
                  className="s2-btn s2-btn-sm"
                  data-testid="shell-usermgmt-confirm"
                  disabled={busy}
                >
                  {t('userMgmt.form.confirm')}
                </button>
              </div>
            </form>
          ) : (
            <div className="s2-usermgmt-idle">
              <p className="s2-usermgmt-idle-title">{t('userMgmt.idle.title')}</p>
              <p className="s2-hint">{t('userMgmt.idle.desc')}</p>
            </div>
          )}
        </aside>
      </div>

    </Modal>
  );
}
