// 修改密码模态(切片 p5-2;legacy ChangePasswordModal.tsx 120 行等价:三字段全 ECB→
// POST user/resetPassword {newPassword,password};新密码 6-10 字符+两次一致)。
// 手写提交态(红线:console 新代码禁 @tanstack/react-query useMutation)。
import { useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { reportAction } from '../telemetry/telemetry';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { resetPassword } from './api';
import { encryptLoginPassword } from './crypto';
import { isSamePassword, validatePasswordRule } from './shell-logic';

type Props = { onClose: () => void };

export function ChangePasswordModal({ onClose }: Props) {
  const message = useMessage();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!oldPassword) {
      setError(t('password.old.required'));
      return;
    }
    const lengthError = validatePasswordRule(newPassword);
    if (lengthError) {
      setError(t('password.new.length'));
      return;
    }
    if (!confirm) {
      setError(t('password.confirm.required'));
      return;
    }
    if (!isSamePassword(newPassword, confirm)) {
      setError(t('password.confirm.mismatch'));
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      // 体键=legacy changePassword 包装:password=旧密码密文,newPassword=新密码密文
      await resetPassword({
        password: encryptLoginPassword(oldPassword),
        newPassword: encryptLoginPassword(newPassword),
      });
      reportAction('shell.changePassword', 'success');
      message.success(t('password.success'));
      onClose();
    } catch (err) {
      reportAction('shell.changePassword', 'fail');
      setError(String(err instanceof Error ? err.message : err) || t('userMgmt.save.fail'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={submitting}
      ariaLabel={t('password.title')}
      testId="shell-password-modal"
      dialogClassName="s2-modal s2-acct-modal s2-acct-modal-password"
    >
      <div className="s2-acct-head">
        <div className="s2-acct-head-title">
          <div>
            <h2 className="s2-acct-title">{t('password.title')}</h2>
            <p className="s2-hint">{t('password.subtitle')}</p>
          </div>
        </div>
        <button
          type="button"
          className="s2-acct-close"
          aria-label={t('shell.modal.close')}
          disabled={submitting}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="s2-modal-body">
        <p className="s2-acct-rule-hint">{t('password.ruleHint')}</p>
        <label className="s2-field">
          <span className="s2-field-label">{t('password.old')}</span>
          <input
            type="password"
            className="s2-input"
            data-testid="shell-password-old"
            value={oldPassword}
            onChange={(event) => setOldPassword(event.target.value)}
          />
        </label>
        <label className="s2-field">
          <span className="s2-field-label">{t('password.new')}</span>
          <input
            type="password"
            className="s2-input"
            data-testid="shell-password-new"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </label>
        <label className="s2-field">
          <span className="s2-field-label">{t('password.confirm')}</span>
          <input
            type="password"
            className="s2-input"
            data-testid="shell-password-confirm"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </label>
        {error && (
          <p className="s2-field-error" data-testid="shell-password-error">
            {error}
          </p>
        )}
      </div>
        <div className="s2-acct-foot">
          <button type="button" className="s2-btn s2-btn-secondary" disabled={submitting} onClick={onClose}>
            {t('password.cancel')}
          </button>
          <button
            type="submit"
            className="s2-btn"
            data-testid="shell-password-submit"
            disabled={submitting}
          >
            {t('password.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
