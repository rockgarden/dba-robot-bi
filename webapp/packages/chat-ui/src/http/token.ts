// token 存取：与 console auth.ts 严格对齐（VITE_APP_TARGET=inner → TME_TOKEN，否则 SUPERSONIC_TOKEN）。
const APP_TARGET: string =
  (import.meta as { env?: { VITE_APP_TARGET?: string } }).env?.VITE_APP_TARGET ?? '';

export const TOKEN_KEY = APP_TARGET === 'inner' ? 'TME_TOKEN' : 'SUPERSONIC_TOKEN';

export function setToken(token: string): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  }
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
