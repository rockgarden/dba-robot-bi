// 访问令牌模态(切片 p5-2;legacy AccessTokensModal.tsx 191 行等价:列表脱敏+复制+
// 新增(name+过期日→generateToken 毫秒差)+删除两步)。EditableProTable 行内编辑简化为
// 模态内新增表单(交互等价:保存即生成+刷新列表)。手写提交态(禁 useMutation 红线)。
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { reportAction } from '../telemetry/telemetry';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { deleteUserToken, generateToken, getUserTokens } from './api';
import { buildExpireTime, maskToken } from './shell-logic';

type Props = { onClose: () => void };

export function AccessTokensModal({ onClose }: Props) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const tokensQuery = useQuery({ queryKey: ['shell', 'userTokens'], queryFn: getUserTokens });
  const tokens = tokensQuery.data ?? [];
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [expireDate, setExpireDate] = useState('');
  const [formError, setFormError] = useState('');
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['shell', 'userTokens'] });
  };

  const copyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      message.success(t('tokens.copy.success'));
    } catch {
      // 剪贴板不可用(非安全上下文):静默失败,主流程不受影响
    }
  };

  const submitCreate = async () => {
    if (!name.trim()) {
      setFormError(t('tokens.form.name.required'));
      return;
    }
    if (!expireDate) {
      setFormError(t('tokens.form.expire.required'));
      return;
    }
    const expireTime = buildExpireTime(expireDate);
    if (!Number.isFinite(expireTime) || expireTime <= 0) {
      setFormError(t('tokens.form.expire.future'));
      return;
    }
    setFormError('');
    setBusy(true);
    try {
      const created = await generateToken({ name: name.trim(), expireTime });
      reportAction('shell.token.create', 'success');
      message.success(t('userMgmt.save.success'));
      if (created && typeof created === 'object' && typeof created.token === 'string' && created.token) {
        setCreatedToken(created.token);
      }
      setName('');
      setExpireDate('');
      setCreating(false);
      refresh();
    } catch (err) {
      reportAction('shell.token.create', 'fail');
      setFormError(String(err instanceof Error ? err.message : err) || t('userMgmt.save.fail'));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async (id: number) => {
    setBusy(true);
    try {
      await deleteUserToken(id);
      reportAction('shell.token.delete', 'success');
      message.success(t('tokens.delete.success'));
      setDeletingId(null);
      refresh();
    } catch (err) {
      reportAction('shell.token.delete', 'fail');
      message.error(`${t('tokens.delete.fail')}: ${String(err instanceof Error ? err.message : err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      ariaLabel={t('tokens.title')}
      testId="shell-tokens-modal"
      dialogClassName="s2-modal s2-acct-modal s2-acct-modal-tokens"
    >
      <div className="s2-acct-head">
        <div className="s2-acct-head-title">
          <h3 className="s2-acct-title">{t('tokens.title')}</h3>
          <span className="s2-badge s2-badge-primary">
            {t('tokens.count', { count: String(tokens.length) })}
          </span>
        </div>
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

      <div className="s2-modal-body">
        {createdToken && (
          <div className="s2-alert-info" data-testid="shell-tokens-created" role="status">
            <p className="s2-hint">{t('tokens.created.onceHint')}</p>
            <div className="s2-field-row">
              <code className="s2-mono s2-tokens-code">{createdToken}</code>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="shell-tokens-created-copy"
                onClick={() => void copyToken(createdToken)}
              >
                {t('tokens.copy')}
              </button>
              <button type="button" className="s2-link" onClick={() => setCreatedToken(null)}>
                {t('shell.modal.close')}
              </button>
            </div>
          </div>
        )}

        <div className="s2-table-scroll">
          <table className="s2-table" data-testid="shell-tokens-table">
            <thead>
              <tr>
                <th>{t('tokens.col.name')}</th>
                <th>{t('tokens.col.token')}</th>
                <th>{t('tokens.col.expire')}</th>
                <th>{t('tokens.col.create')}</th>
                <th>{t('tokens.col.action')}</th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((token) => (
                <tr key={token.id}>
                  <td>{token.name ?? '-'}</td>
                  <td className="s2-mono">
                    {maskToken(token.token)}
                    {token.token && !token.token.includes('********') && (
                      <button
                        type="button"
                        className="s2-link"
                        data-testid={`shell-tokens-copy-${token.id}`}
                        onClick={() => void copyToken(token.token ?? '')}
                      >
                        {t('tokens.copy')}
                      </button>
                    )}
                  </td>
                  <td>{token.expireDate ?? '-'}</td>
                  <td>{token.createDate ?? '-'}</td>
                  <td>
                    {deletingId === token.id ? (
                      <span className="s2-confirm-inline">
                        {t('tokens.delete.modal')}
                        <button
                          type="button"
                          className="s2-link s2-link-danger"
                          data-testid={`shell-tokens-delete-confirm-${token.id}`}
                          disabled={busy}
                          onClick={() => void confirmDelete(token.id)}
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
                        data-testid={`shell-tokens-delete-${token.id}`}
                        onClick={() => setDeletingId(token.id)}
                      >
                        {t('tokens.delete')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {tokens.length === 0 && (
                <tr>
                  <td colSpan={5} className="s2-empty-cell" data-testid="shell-tokens-empty">
                    {t('tokens.empty')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <button
          type="button"
          className="s2-dashed-btn"
          data-testid="shell-tokens-create"
          onClick={() => {
            setFormError('');
            setCreating((prev) => !prev);
          }}
        >
          + {t('tokens.create')}
        </button>

        {creating && (
          <fieldset className="s2-params" data-testid="shell-tokens-form">
            <legend>{t('tokens.create')}</legend>
            <div className="s2-field-row">
              <label className="s2-field">
                <span className="s2-field-label">{t('tokens.form.name')}</span>
                <input
                  className="s2-input"
                  data-testid="shell-tokens-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label className="s2-field">
                <span className="s2-field-label">{t('tokens.form.expire')}</span>
                <input
                  type="date"
                  className="s2-input"
                  data-testid="shell-tokens-expire"
                  value={expireDate}
                  onChange={(event) => setExpireDate(event.target.value)}
                />
              </label>
            </div>
            {formError && <p className="s2-field-error">{formError}</p>}
            <div className="s2-editor-foot">
              <button type="button" className="s2-btn s2-btn-secondary" onClick={() => setCreating(false)}>
                {t('tokens.form.cancel')}
              </button>
              <button
                type="button"
                className="s2-btn"
                data-testid="shell-tokens-confirm"
                disabled={busy}
                onClick={() => void submitCreate()}
              >
                {t('tokens.form.confirm')}
              </button>
            </div>
          </fieldset>
        )}
      </div>

      <div className="s2-acct-foot">
        <button type="button" className="s2-btn s2-btn-secondary" disabled={busy} onClick={onClose}>
          {t('shell.modal.close')}
        </button>
      </div>
    </Modal>
  );
}
