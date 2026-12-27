// token 存取：与 console auth.ts 同键（SUPERSONIC_TOKEN）。Chat 组件以 props.token
// 注入后写 localStorage（legacy supersonic-fe 同款传递路径），请求层从本地读取。
const TOKEN_KEY = 'SUPERSONIC_TOKEN';

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
