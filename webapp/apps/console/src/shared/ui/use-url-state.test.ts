import { createElement, type ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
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
  const [q, setQ] = useUrlParam('q', '');
  const [view, setView] = useUrlParam<'table' | 'card'>('view', 'table', ['table', 'card']);
  const [status, setStatus] = useUrlParam<'all' | 'enabled' | 'disabled'>('status', 'all', [
    'all',
    'enabled',
    'disabled',
  ]);
  return { search: location.search, q, setQ, view, setView, status, setStatus };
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
});
