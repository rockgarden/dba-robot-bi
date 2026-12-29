// 根错误呈现页(切片 p5-2;功能对照表 #19):errorElement 挂壳层,404=未知路径/401=权限
// 两态分流;返回按钮回语义建模。AppShell 未挂载时也可能渲染(lazy 失败),i18n 就近注册。
import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNShellAccount } from '../../shared/i18n/zh-CN-shell-account';

registerMessages(zhCNShellAccount);

/** 根级错误呈现:401/其他(含 404)分流;isRouteErrorResponse 之外按 404 呈现。 */
export default function NotFoundPage() {
  const error = useRouteError();
  const navigate = useNavigate();
  const status = isRouteErrorResponse(error) ? error.status : null;
  const isNoPerm = status === 401 || status === 403;

  return (
    <div className="s2-error-page" data-testid={isNoPerm ? 'shell-err401' : 'shell-err404'}>
      <div className="s2-error-page-code s2-mono">{status ?? '404'}</div>
      <h1 className="s2-error-page-title">{isNoPerm ? t('shell.err401.title') : t('shell.err404.title')}</h1>
      <p className="s2-error-page-desc">{isNoPerm ? t('shell.err401.desc') : t('shell.err404.desc')}</p>
      <button type="button" className="s2-btn" data-testid="shell-err-back" onClick={() => navigate('/model')}>
        {t('shell.err.back')}
      </button>
    </div>
  );
}
