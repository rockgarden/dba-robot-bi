// chat-ui 请求基座：chat-sdk service/axiosInstance.ts 的等价薄移植（签字点 2：自有 axios）。
// 差异：token 读取收敛到本包 token.ts（SUPERSONIC_TOKEN，与 console auth.ts 同键）；
// 响应拦截器保留 redirect 头兼容与 response.data 解包；401 不做跳转（宿主 console 自行处理）。
import axios, { type AxiosInstance } from 'axios';
import { getToken } from './token';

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
  }
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => {
    // SSO 重定向头兼容（legacy 同源；standalone 部署不出现）
    const redirect = response.headers?.redirect;
    if (redirect === 'REDIRECT') {
      let win: Window = window;
      while (win.top && win !== win.top) {
        win = win.top;
      }
      const contextpath = response.headers?.contextpath as string | undefined;
      if (typeof contextpath === 'string') {
        win.location.href =
          contextpath.substring(0, contextpath.indexOf('&')) +
          `&redirect_uri=${encodeURIComponent(`http://${win.location.host}`)}`;
      }
    }
    return response.data;
  },
  (error) => {
    return Promise.reject(error);
  },
);
