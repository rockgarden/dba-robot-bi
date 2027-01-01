// 登录页(切片 p5-3;功能对照表 #14;legacy 真源 pages/Login/index.tsx)。
// legacy layout:false——独立页不挂壳顶栏,router 里与壳路由平级。
// 注册入口 legacy 已注释死代码不迁(任务包签字点 1);忘记密码同。
// 组件零 antd(原生 input+手写 s2-login-*);message 走 App.useApp。
import { useState } from 'react';
import { LogoLockup } from '../../shared/ui/logo';
import { useMessage } from '../../shared/ui/toast';
import { useNavigate, useSearchParams } from 'react-router';
import { TOKEN_KEY } from '../../app/auth';
import { registerMessages, t, type MessageKey } from '../../shared/i18n';
import { zhCNLoginSystem } from '../../shared/i18n/zh-CN-login-system';
import { ApiError } from '../../shared/api/client';
import { reportAction } from '../telemetry/telemetry';
import { encryptLoginPassword } from '../shell/crypto';
import { postUserLogin } from './api';
import { buildLoginBody, sanitizeRedirect, validateLoginForm } from './login-logic';

registerMessages(zhCNLoginSystem);

/** 登录成功落地:redirect 参数(已清洗)或缺省 /model。 */
export default function LoginPage() {
  const message = useMessage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name: MessageKey | ''; password: MessageKey | '' }>({
    name: '',
    password: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const redirectTarget = sanitizeRedirect(searchParams.get('redirect'));

  const handleSubmit = async () => {
    const nextErrors = validateLoginForm({ name, password });
    setErrors(nextErrors);
    if (nextErrors.name || nextErrors.password) {
      return;
    }
    setSubmitting(true);
    try {
      const token = await postUserLogin(
        buildLoginBody(name, encryptLoginPassword(password)),
      );
      localStorage.setItem(TOKEN_KEY, token);
      reportAction('login.submit', 'success');
      // 登录只经全量页或手动深链到达(缓存必空),SPA replace 归位即可;basename 由 router 处理
      navigate(redirectTarget, { replace: true });
    } catch (error) {
      reportAction('login.submit', 'fail');
      message.error(error instanceof ApiError ? error.message : t('login.submit.fail'));
      setSubmitting(false);
    }
  };

  return (
    <div className="s2-login">
      <div className="s2-login-card">
        <div className="s2-login-brand">
          <h1 className="s2-login-title" data-testid="login-title">
            <LogoLockup size={40} />
          </h1>
          <p className="s2-login-subtitle">{t('login.subtitle')}</p>
        </div>
        <form
          className="s2-login-form"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmit();
          }}
        >
          <div className="s2-field">
            <label htmlFor="s2-login-name" className="s2-login-label">
              {t('login.name.label')}
            </label>
            <input
              id="s2-login-name"
              className="s2-login-input"
              type="text"
              value={name}
              placeholder={t('login.name.placeholder')}
              aria-label={t('login.name.placeholder')}
              data-testid="login-name"
              onChange={(event) => setName(event.target.value)}
            />
            {errors.name && <p className="s2-field-error">{t(errors.name)}</p>}
          </div>
          <div className="s2-field">
            <label htmlFor="s2-login-password" className="s2-login-label">
              {t('login.password.label')}
            </label>
            <input
              id="s2-login-password"
              className="s2-login-input"
              type="password"
              value={password}
              placeholder={t('login.password.placeholder')}
              aria-label={t('login.password.placeholder')}
              data-testid="login-password"
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleSubmit();
                }
              }}
              onChange={(event) => setPassword(event.target.value)}
            />
            {errors.password && <p className="s2-field-error">{t(errors.password)}</p>}
          </div>
          <button
            type="submit"
            className="s2-btn s2-login-btn"
            disabled={submitting}
            data-testid="login-submit"
          >
            {t('login.submit')}
          </button>
        </form>
      </div>
    </div>
  );
}
