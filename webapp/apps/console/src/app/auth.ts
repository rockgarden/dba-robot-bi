// 认证：与旧应用读写同一 localStorage 键（计划 §3.3）。
// 旧实现证据：webapp/packages/supersonic-fe/src/common/constants.ts:2（APP_TARGET 区分键名）、
// webapp/packages/supersonic-fe/src/services/request.ts:15-38（Bearer 双头 + URL token 回收）。

const APP_TARGET: string = import.meta.env.VITE_APP_TARGET ?? '';

export const TOKEN_KEY = APP_TARGET === 'inner' ? 'TME_TOKEN' : 'SUPERSONIC_TOKEN';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

/** 兼容外链带入 token 的旧行为：URL 上的 token 存入 localStorage 并从地址栏清除（防 referrer 泄露）。 */
export function absorbTokenFromUrl(): void {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get(TOKEN_KEY);
  if (raw) {
    localStorage.setItem(TOKEN_KEY, raw);
    params.delete(TOKEN_KEY);
    const search = params.toString();
    window.history.replaceState(
      {},
      '',
      window.location.pathname + (search ? `?${search}` : '') + window.location.hash,
    );
  }
}

/**
 * 401（未登录/会话失效）时跳登录页（P5-3 起落地新控制台 /login，功能对照表 #14）。
 * 注意与 403 区分：403 是权限不足，不跳登录页，由页面呈现无权限态。
 * 登录页自身不发二次改向（防登录接口 401 自环刷新）。
 */
export function redirectToLogin(): void {
  const { pathname, search } = window.location;
  if (pathname.endsWith('/login')) {
    return;
  }
  // redirect 参数存 SPA 路径（剥生产 basename /webapp；dev 无前缀），登录成功后 navigate 直达
  const base = import.meta.env.DEV ? '' : '/webapp';
  const spaPath =
    base && pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname;
  const redirect = encodeURIComponent(spaPath + search);
  window.location.href = `/webapp/login?redirect=${redirect}`;
}
