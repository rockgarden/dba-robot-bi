// API 客户端基础层（P2-1 首刀建立，templates/slice 引用）。
// 后端统一 ResultData 信封 {code,msg,data}（ResponseAdvice 包装，见 springdoc-pipeline.md）；
// 鉴权与旧壳双头兼容（legacy 证据：supersonic-fe/src/services/request.ts:27-28）。
import { getToken, redirectToLegacyLogin } from '../app/auth';

export class ApiError extends Error {
  constructor(
    /** 后端业务码（信封 code），无信封时为 HTTP 状态码 */
    readonly code: number,
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Envelope<T> = { code: number; msg: string; data: T };

/** 信封内 code=200 视为成功；401 跳旧登录页（auth.ts 约定），403 由页面呈现无权限态。 */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const token = getToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('auth', `Bearer ${token}`);
  }
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(path, { ...init, headers });
  if (response.status === 401) {
    redirectToLegacyLogin();
    throw new ApiError(401, '未登录或会话失效', 401);
  }
  let body: Envelope<T>;
  try {
    body = (await response.json()) as Envelope<T>;
  } catch {
    throw new ApiError(response.status, `响应格式异常（HTTP ${response.status}）`, response.status);
  }
  if (!response.ok || body.code !== 200) {
    throw new ApiError(body.code ?? response.status, body.msg || '请求失败', response.status);
  }
  return body.data;
}
