// 单一 HTTP client（计划 §3.2）。类型约定：接口层只使用 packages/contracts 生成类型（P1 接入 springdoc 后）。
// 兼容旧后端 Result 信封：{ code, msg | message, data }。
// 401 与 403 分开（计划 §3.3）：401 → 跳登录页（P5-3 起为新控制台 /login）；403 → 抛 ApiError 由页面呈现无权限态，不跳登录。

import { getToken, redirectToLogin } from '../../app/auth';

const SUCCESS_CODES = new Set([200, 0]);

export class ApiError extends Error {
  readonly status: number;
  readonly code: number | undefined;
  readonly fieldErrors: Record<string, string> | undefined;

  constructor(params: {
    status: number;
    code?: number | undefined;
    message: string;
    fieldErrors?: Record<string, string> | undefined;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.fieldErrors = params.fieldErrors;
  }
}

export interface ResultEnvelope<T> {
  code: number;
  msg?: string;
  message?: string;
  data: T;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  // 旧后端同时校验 Authorization 与 auth 两个头（services/request.ts:24-25），保持一致
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers.auth = `Bearer ${token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });

  if (response.status === 401) {
    redirectToLogin();
    throw new ApiError({ status: 401, message: '登录已失效' });
  }

  let envelope: ResultEnvelope<T>;
  try {
    envelope = (await response.json()) as ResultEnvelope<T>;
  } catch {
    throw new ApiError({ status: response.status, message: `响应不是合法 JSON（HTTP ${response.status}）` });
  }

  if (!SUCCESS_CODES.has(envelope.code)) {
    if (envelope.code === 401) {
      redirectToLogin();
      throw new ApiError({ status: response.status, code: envelope.code, message: '登录已失效' });
    }
    // 403 不跳登录页；错误信息留给调用方落到页面/表单
    throw new ApiError({
      status: response.status,
      code: envelope.code,
      message: envelope.msg ?? envelope.message ?? `请求失败（code=${envelope.code}）`,
    });
  }

  return envelope.data;
}

export function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return request<T>(path, { signal });
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body });
}
