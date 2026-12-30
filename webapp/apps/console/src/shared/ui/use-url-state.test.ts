import { createElement, type ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { useUrlParam } from './use-url-state';

afterEach(cleanup);

function makeWrapper(initialEntry: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(MemoryRouter, { initialEntries: [initialEntry] }, children);
  };
}

function useHarness() {
  const location = useLocation();
  const navigate = useNavigate();
  const [q, setQ] = useUrlParam('q', '');
  const [view, setView] = useUrlParam<'table' | 'card'>('view', 'table', ['table', 'card']);
  const [status, setStatus] = useUrlParam<'all' | 'enabled' | 'disabled'>('status', 'all', [
    'all',
    'enabled',
    'disabled',
  ]);
  return {
    pathname: location.pathname,
    search: location.search,
    navigate,
    q,
    setQ,
    view,
    setView,
    status,
    setStatus,
  };
}

describe('useUrlParam', () => {
  it('默认态不污染 URL，支持深链初值读取', () => {
    const { result } = renderHook(() => useHarness(), { wrapper: makeWrapper('/list') });
    expect(result.current.search).toBe('');
    expect(result.current.q).toBe('');
    expect(result.current.view).toBe('table');
    expect(result.current.status).toBe('all');
  });

  it('读取深链参数并对非法枚举值回退默认值', () => {
    const { result } = renderHook(() => useHarness(), {
      wrapper: makeWrapper('/list?q=GMV&view=card&status=unknown'),
    });
    expect(result.current.q).toBe('GMV');
    expect(result.current.view).toBe('card');
    expect(result.current.status).toBe('all');
  });

  it('同帧连续更新多个 key 不互相覆盖，重置回默认值时清空查询串', () => {
    const { result } = renderHook(() => useHarness(), {
      wrapper: makeWrapper('/list?status=enabled'),
    });
    act(() => {
      result.current.setQ('营收');
      result.current.setView('card');
    });
    expect(result.current.q).toBe('营收');
    expect(result.current.view).toBe('card');
    expect(result.current.status).toBe('enabled');
    expect(result.current.search).toContain('view=card');
    expect(result.current.search).toContain('status=enabled');

    act(() => {
      result.current.setQ('');
      result.current.setView('table');
      result.current.setStatus('all');
    });
    expect(result.current.search).toBe('');
    expect(result.current.q).toBe('');
    expect(result.current.view).toBe('table');
    expect(result.current.status).toBe('all');
  });

  it('同帧改新值再改回原值、单 key 重置保留其他无关参数、特殊字符编解码往返', () => {
    const { result } = renderHook(() => useHarness(), {
      wrapper: makeWrapper('/list?keep=1&view=card'),
    });
    act(() => {
      result.current.setQ('a&b=c?d#e%f+中文');
    });
    expect(result.current.q).toBe('a&b=c?d#e%f+中文');
    expect(result.current.search).toContain('keep=1');

    act(() => {
      result.current.setView('table');
      result.current.setQ('temp');
      result.current.setQ('');
    });
    expect(result.current.view).toBe('table');
    expect(result.current.q).toBe('');
    expect(result.current.search).toBe('?keep=1');
  });

  it('SPA 跨路由切换后旧页待合批状态不污染目标页，外部 navigate 变更同步读取', () => {
    const { result } = renderHook(() => useHarness(), {
      wrapper: makeWrapper('/agent'),
    });
    act(() => {
      result.current.setQ('agent-only');
      result.current.navigate('/database');
    });
    expect(result.current.pathname).toBe('/database');
    expect(result.current.q).toBe('');

    act(() => {
      result.current.setView('card');
    });
    expect(result.current.search).toBe('?view=card');
    expect(result.current.q).toBe('');

    act(() => {
      result.current.navigate('/database?q=ext&status=disabled');
    });
    expect(result.current.q).toBe('ext');
    expect(result.current.status).toBe('disabled');
  });
});
