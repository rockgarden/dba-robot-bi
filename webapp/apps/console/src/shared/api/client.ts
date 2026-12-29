// 全控制台唯一 HTTP client 与统一错误模型（计划 §3.2 / §3.3）。
// 后端统一 ResultData 信封：{ code, msg | message, data }。
// 标准码值契约：
//   - HTTP 401 或信封 code=401（未登录/会话失效）→ 跳登录页并抛 ApiError(401)；
//   - HTTP 403 或信封 code=403（已登录无权限）→ 不跳登录页，抛 ApiError(403) 由页面/表单呈现。

import { getToken, redirectToLogin } from '../../app/auth';

const SUCCESS_CODES = new Set([200, 0]);

export class ApiError extends Error {
  readonly status: number;

  constructor(
    /** 后端业务码（信封 code），无信封时为 HTTP 状态码 */
    readonly code: number,
    message: string,
    readonly httpStatus: number,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = httpStatus;
  }
}

export interface ResultEnvelope<T> {
  code: number;
  msg?: string;
  message?: string;
  data: T;
}

export type UnifiedRequestInit = Omit<RequestInit, 'body'> & {
  body?: BodyInit | Record<string, unknown> | unknown[] | unknown;
};

function isRawBodyInit(value: unknown): value is BodyInit {
  return (
    typeof value === 'string' ||
    (typeof Blob !== 'undefined' && value instanceof Blob) ||
    (typeof FormData !== 'undefined' && value instanceof FormData) ||
    (typeof URLSearchParams !== 'undefined' && value instanceof URLSearchParams) ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value)
  );
}

export async function request<T>(path: string, init?: UnifiedRequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const token = getToken();
  // 兼容后端同时校验 Authorization 与 auth 双头
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('auth', `Bearer ${token}`);
  }

  let serializedBody: BodyInit | undefined;
  if (init?.body !== undefined && init?.body !== null) {
    if (isRawBodyInit(init.body)) {
      serializedBody = init.body;
      if (typeof init.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
    } else {
      serializedBody = JSON.stringify(init.body);
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
    }
  }

  const response = await fetch(path, {
    ...init,
    headers,
    body: serializedBody,
  });

  if (response.status === 401) {
    redirectToLogin();
    throw new ApiError(401, '未登录或会话失效', 401);
  }

  let envelope: ResultEnvelope<T>;
  try {
    envelope = (await response.json()) as ResultEnvelope<T>;
  } catch {
    throw new ApiError(
      response.status,
      `响应格式异常（HTTP ${response.status}）`,
      response.status,
    );
  }

  const errMsg = envelope.msg || envelope.message || '请求失败';

  if (envelope.code === 401) {
    redirectToLogin();
    throw new ApiError(401, errMsg || '未登录或会话失效', response.status);
  }

  if (!response.ok || !SUCCESS_CODES.has(envelope.code)) {
    throw new ApiError(envelope.code ?? response.status, errMsg, response.status);
  }

  return envelope.data;
}

export function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return request<T>(path, { signal });
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body });
}
