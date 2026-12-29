// chat-ui 请求基座：与宿主 console 对齐双请求头（Authorization + auth）与 401 未登录跳转。
import axios, { type AxiosInstance } from 'axios';
import { getToken } from './token';

function redirectToLoginFromChat(): void {
  if (typeof window === 'undefined') {
    return;
  }
  const { pathname, search } = window.location;
  if (pathname === '/login' || pathname.endsWith('/login')) {
    return;
  }
  const isDev = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  const base = isDev ? '' : '/webapp';
  const spaPath =
    base && pathname.startsWith(`${base}/`)
      ? pathname.slice(base.length)
      : base && pathname === base
        ? '/'
        : pathname;
  const redirect = encodeURIComponent(spaPath + search);
  window.location.href = `${base}/login?redirect=${redirect}`;
}

export const axiosInstance: AxiosInstance = axios.create({
  baseURL: '',
  timeout: 120000,
  headers: {
    'Content-Type': 'application/json',
  },
});

axiosInstance.interceptors.request.use((config) => {
  const token = getToken();
  if (token && config?.headers) {
    config.headers.Authorization = `Bearer ${token}`;
    config.headers.auth = `Bearer ${token}`;
  }
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => {
    const redirect = response.headers?.redirect;
    if (redirect === 'REDIRECT') {
      let win: Window = window;
      while (win.top && win !== win.top) {
        win = win.top;
      }
      const contextpath = response.headers?.contextpath as string | undefined;
      if (typeof contextpath === 'string' && contextpath.length > 0) {
        const ampIdx = contextpath.indexOf('&');
        const prefix = ampIdx >= 0 ? contextpath.substring(0, ampIdx) : contextpath;
        win.location.href = `${prefix}&redirect_uri=${encodeURIComponent(window.location.origin)}`;
      }
    }
    const payload = response.data as { code?: number } | Blob | null | undefined;
    if (
      payload &&
      typeof payload === 'object' &&
      !(typeof Blob !== 'undefined' && payload instanceof Blob) &&
      'code' in payload &&
      payload.code === 401
    ) {
      redirectToLoginFromChat();
    }
    return response.data;
  },
  (error) => {
    if (error?.response?.status === 401) {
      redirectToLoginFromChat();
    }
    return Promise.reject(error);
  },
);
