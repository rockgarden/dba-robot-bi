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
 * 401（未登录/会话失效）时跳转旧登录页（计划 §5.1 第 6 条：登录页迁移到 P5）。
 * 注意与 403 区分：403 是权限不足，不跳登录页，由页面呈现无权限态。
 */
export function redirectToLegacyLogin(): void {
  const redirect = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.href = `/webapp/login?redirect=${redirect}`;
}
