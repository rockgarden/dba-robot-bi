// 客户端遥测采集（telemetry-plan.md P1 前端半场）。
// 服务端只做通道（TelemetryController：JSON 行 + ipHash 信封 + 限流），
// 脱敏红线在客户端 enforce：本模块是唯一上报入口。
import { containsSensitive, isSafeActionKey, REDACTED_MESSAGE } from './redact';

export type TelemetryEvent = {
  type: 'error' | 'vitals' | 'action';
  ts: number;
  /** 只取 pathname——URL query 可能带凭证（§3 红线），不采集。 */
  route: string;
  release: string;
  ua: string;
} & (
  | { type: 'error'; message: string; stack?: string }
  | { type: 'vitals'; metric: string; value: number }
  | { type: 'action'; name: string; status: 'success' | 'fail' | 'cancel'; durationMs?: number }
);

const ENDPOINT = '/api/telemetry/events';
const DEDUP_WINDOW_MS = 5 * 60_000;
const MAX_MESSAGE_CHARS = 200;
const MAX_STACK_CHARS = 1000;

declare const __APP_RELEASE__: string;

// 同一错误消息 5 分钟内只报一次（§2：错误去重），防止渲染循环把管道打爆
const recentErrorKeys = new Map<string, number>();
let initialized = false;

function release(): string {
  return typeof __APP_RELEASE__ === 'string' ? __APP_RELEASE__ : 'dev';
}

function baseFields(): Pick<TelemetryEvent, 'ts' | 'route' | 'release' | 'ua'> {
  return {
    ts: Date.now(),
    route: window.location.pathname,
    release: release(),
    ua: navigator.userAgent,
  };
}

/** 单条即发（keepalive 保证页面卸载时也不丢）；失败静默——遥测不反噬业务。 */
function send(event: TelemetryEvent): void {
  try {
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([event]),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // 遥测失败不影响业务
  }
}

function sendErrorEvent(event: Extract<TelemetryEvent, { type: 'error' }>): void {
  const now = Date.now();
  // 顺带清理过期去重键，避免长会话下 Map 无限增长
  for (const [key, ts] of recentErrorKeys) {
    if (now - ts > DEDUP_WINDOW_MS) {
      recentErrorKeys.delete(key);
    }
  }
  const key = event.message;
  const last = recentErrorKeys.get(key);
  if (last !== undefined && now - last < DEDUP_WINDOW_MS) {
    return;
  }
  recentErrorKeys.set(key, now);
  send(event);
}

/** 错误上报入口（window 兜底 + ErrorBoundary 共用）。命中黑名单只报脱敏计数。 */
export function reportError(input: { message: string; stack?: string }): void {
  // 黑名单匹配消息与堆栈全文：任何一处带敏感词就整条丢弃，绝不裁剪后仍携带原文
  if (containsSensitive(input.message) || containsSensitive(input.stack ?? '')) {
    sendErrorEvent({ ...baseFields(), type: 'error', message: REDACTED_MESSAGE });
    return;
  }
  sendErrorEvent({
    ...baseFields(),
    type: 'error',
    message: input.message.slice(0, MAX_MESSAGE_CHARS),
    stack: input.stack ? input.stack.slice(0, MAX_STACK_CHARS) : undefined,
  });
}

/** 关键操作打点（name 用代码里的固定 key，不拼用户输入）。 */
export function reportAction(
  name: string,
  status: 'success' | 'fail' | 'cancel',
  durationMs?: number,
): void {
  const safeName = isSafeActionKey(name)
    ? name
    : containsSensitive(name)
      ? REDACTED_MESSAGE
      : name.slice(0, 80);
  send({
    ...baseFields(),
    type: 'action',
    name: safeName,
    status,
    ...(durationMs === undefined ? {} : { durationMs }),
  });
}

/** Web Vitals 打点（由 vitals.ts 的懒加载模块调用）。 */
export function reportVital(metric: string, value: number): void {
  send({ ...baseFields(), type: 'vitals', metric, value });
}

/** 安装全局错误兜底监听；模块级幂等，main.tsx 启动时调用一次。 */
export function initTelemetry(): void {
  if (initialized) {
    return;
  }
  initialized = true;
  window.addEventListener('error', (event) => {
    reportError({ message: event.message || 'window.onerror', stack: event.error?.stack });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason: unknown = event.reason;
    reportError({
      message: reason instanceof Error ? reason.message : `unhandledrejection: ${String(reason)}`,
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });
  // e2e/调试钩子（telemetry-plan.md §4 P1 验收用：触发一次可验证的 action）
  (window as { __telemetry?: unknown }).__telemetry = { action: reportAction, error: reportError };
}

/** 测试钩子：清空去重表。 */
export function resetTelemetryForTests(): void {
  recentErrorKeys.clear();
  initialized = false;
}
