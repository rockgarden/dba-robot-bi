// 认证：按构建目标区分 localStorage token 键名（计划 §3.3）。
// VITE_APP_TARGET=inner → TME_TOKEN，否则 → SUPERSONIC_TOKEN。

const APP_TARGET: string = import.meta.env.VITE_APP_TARGET ?? '';

export const TOKEN_KEY = APP_TARGET === 'inner' ? 'TME_TOKEN' : 'SUPERSONIC_TOKEN';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

/** 登出或清理会话时同步移除主应用与 chat-ui 的所有本地会话状态，杜绝跨账号残留。 */
export function clearAuthSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('SUPERSONIC_TOKEN');
  localStorage.removeItem('TME_TOKEN');
  localStorage.removeItem('AGENT_ID');
  localStorage.removeItem('CONVERSATION_ID');
}

/** 兼容外链带入 token 的行为：URL 上的 token 存入 localStorage 并从地址栏清除（防 referrer 泄露）。 */
export function absorbTokenFromUrl(): void {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get(TOKEN_KEY) ?? params.get('SUPERSONIC_TOKEN');
  if (raw) {
    localStorage.setItem(TOKEN_KEY, raw);
    params.delete(TOKEN_KEY);
    params.delete('SUPERSONIC_TOKEN');
    const search = params.toString();
    window.history.replaceState(
      {},
      '',
      window.location.pathname + (search ? `?${search}` : '') + window.location.hash,
    );
  }
}

/**
 * 401（未登录/会话失效）时跳登录页（新控制台 /login）。
 * 注意与 403 区分：403 是权限不足，不跳登录页，由页面呈现无权限态。
 * 登录页自身不发二次改向（防登录接口 401 自环刷新）；DEV 与生产分别适配 basename。
 */
export function redirectToLogin(): void {
  const { pathname, search } = window.location;
  if (pathname === '/login' || pathname.endsWith('/login')) {
    return;
  }
  const base = import.meta.env.DEV ? '' : '/webapp';
  const spaPath =
    base && pathname.startsWith(`${base}/`)
      ? pathname.slice(base.length)
      : base && pathname === base
        ? '/'
        : pathname;
  const redirect = encodeURIComponent(spaPath + search);
  window.location.href = `${base}/login?redirect=${redirect}`;
}
