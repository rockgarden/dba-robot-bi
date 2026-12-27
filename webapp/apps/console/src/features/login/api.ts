// 登录域端点(切片 p5-3;legacy 真源 pages/Login/services.ts:24)。
import { request } from '../../shared/api/client';

/** 登录(POST /api/auth/user/login;data 即 token 字符串——legacy loginDone 存 localStorage)。 */
export function postUserLogin(body: { name: string; password: string }): Promise<string> {
  return request<string>('/api/auth/user/login', {
    method: 'POST',
    body,
  });
}
