import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REDACTED_MESSAGE } from './redact';
import {
  initTelemetry,
  reportAction,
  reportError,
  reportVital,
  resetTelemetryForTests,
  type TelemetryEvent,
} from './telemetry';

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
  Promise.resolve(new Response(null, { status: 202 })),
);

function sentBodies(): TelemetryEvent[][] {
  return fetchMock.mock.calls.map((call) => JSON.parse(call[1]?.body as string));
}

function singleEvent(): TelemetryEvent {
  const bodies = sentBodies();
  expect(bodies).toHaveLength(1);
  const batch = bodies[0] ?? [];
  expect(batch).toHaveLength(1);
  return batch[0] as TelemetryEvent;
}

describe('telemetry 上报', () => {
  beforeEach(() => {
    resetTelemetryForTests();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('reportError 发送信封齐全的单条事件（type/ts/route/release/ua）', () => {
    reportError({ message: 'boom', stack: 'Error: boom\n  at f' });
    const event = singleEvent();
    expect(event.type).toBe('error');
    expect((event as { message: string }).message).toBe('boom');
    expect(event.route).toBe(window.location.pathname);
    expect(event.release).toBe('dev'); // 测试环境未注入 __APP_RELEASE__
    expect(event.ua).toBe(navigator.userAgent);
    expect(typeof event.ts).toBe('number');
    const [firstUrl, firstInit] = fetchMock.mock.calls[0] ?? [];
    expect(firstUrl).toBe('/api/telemetry/events');
    expect(firstInit?.keepalive).toBe(true);
  });

  it('同一错误消息 5 分钟内去重为一条，不同消息各自上报', () => {
    reportError({ message: 'same' });
    reportError({ message: 'same' });
    reportError({ message: 'other' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentBodies().map((batch) => batch[0]?.type)).toEqual(['error', 'error']);
  });

  it('消息命中黑名单整条丢弃，只报脱敏计数', () => {
    reportError({ message: 'invalid access token: abc.def.ghi' });
    const event = singleEvent();
    expect((event as { message: string }).message).toBe(REDACTED_MESSAGE);
    expect(JSON.stringify(event)).not.toContain('abc.def.ghi');
  });

  it('堆栈命中黑名单同样整条丢弃', () => {
    reportError({ message: 'request failed', stack: 'at AuthStore.checkPassword(x)' });
    const event = singleEvent();
    expect((event as { message: string }).message).toBe(REDACTED_MESSAGE);
    expect(JSON.stringify(event)).not.toContain('checkPassword');
  });

  it('堆栈超长截断到 1000 字符，消息超长截断到 200 字符', () => {
    reportError({ message: 'm'.repeat(500), stack: `x`.repeat(3000) });
    const event = singleEvent();
    expect((event as { message: string }).message).toHaveLength(200);
    expect((event as { stack?: string }).stack).toHaveLength(1000);
  });

  it('reportAction 保留固定埋点键（如 shell.token.create）并拦截自由文本敏感串', () => {
    reportAction('shell.token.create', 'success');
    expect(singleEvent()).toMatchObject({ type: 'action', name: 'shell.token.create', status: 'success' });
    fetchMock.mockClear();
    reportAction('user entered token=abc', 'fail');
    expect(singleEvent()).toMatchObject({ type: 'action', name: REDACTED_MESSAGE, status: 'fail' });
  });

  it('reportAction 上报操作名与状态', () => {
    reportAction('e2e-check', 'success', 42);
    const event = singleEvent();
    expect(event.type).toBe('action');
    expect(event).toMatchObject({ name: 'e2e-check', status: 'success', durationMs: 42 });
  });

  it('reportVital 上报指标名与数值', () => {
    reportVital('lcp', 1234.5);
    const event = singleEvent();
    expect(event).toMatchObject({ type: 'vitals', metric: 'lcp', value: 1234.5 });
  });

  it('initTelemetry 暴露 e2e 调试钩子并幂等', () => {
    initTelemetry();
    initTelemetry();
    const hook = (window as { __telemetry?: { action: typeof reportAction } }).__telemetry;
    expect(hook?.action).toBeTypeOf('function');
    hook?.action('from-hook', 'fail');
    expect(singleEvent()).toMatchObject({ type: 'action', name: 'from-hook', status: 'fail' });
  });
});
