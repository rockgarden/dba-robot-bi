import { useCallback, useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router';

// 同帧或 React Router transition 尚未 commit 期间连续调用不同 useUrlParam 的 setter 时，
// 多个 useSearchParams 实例会读到同一份旧 prev；按 pathname 隔离缓存未提交的合批结果。
let pendingBatch: { pathname: string; base: string; params: URLSearchParams } | null = null;

/**
 * 将单个列表筛选/视图状态无侵入同步至 URL Search Params。
 * 红线：默认态绝不主动改写 URL；切回 defaultValue（或空串）时删除对应 key，
 * 保证默认进入页面时 URL 干净无 `?xxx=` 尾巴。
 */
export function useUrlParam<T extends string>(
  key: string,
  defaultValue: T,
  allowedValues: readonly T[],
): [T, (next: T) => void];
export function useUrlParam(
  key: string,
  defaultValue: string,
): [string, (next: string) => void];
export function useUrlParam<T extends string>(
  key: string,
  defaultValue: T,
  allowedValues?: readonly T[],
): [T, (next: T) => void] {
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentSearch = searchParams.toString();
  const raw = searchParams.get(key);
  const value: T =
    raw != null && (allowedValues ? (allowedValues as readonly string[]).includes(raw) : true)
      ? (raw as T)
      : defaultValue;

  // 提交后立即清零当前路径的待合批缓存，避免遗留到后续交互或跨页跳转
  useEffect(() => {
    if (pendingBatch && (pendingBatch.pathname !== pathname || pendingBatch.base !== currentSearch)) {
      pendingBatch = null;
    }
  }, [pathname, currentSearch]);

  useEffect(() => {
    return () => {
      if (pendingBatch && pendingBatch.pathname === pathname) {
        pendingBatch = null;
      }
    };
  }, [pathname]);

  const setValue = useCallback(
    (next: T) => {
      // 写入前基于当前最新视图做无变化短路，避免触发多余的 router replace 导航
      const activeParams =
        pendingBatch && pendingBatch.pathname === pathname && pendingBatch.base === currentSearch
          ? pendingBatch.params
          : searchParams;
      const preview = new URLSearchParams(activeParams);
      if (!next || next === defaultValue) {
        preview.delete(key);
      } else {
        preview.set(key, next);
      }
      if (preview.toString() === activeParams.toString()) {
        return;
      }

      setSearchParams(
        (prev) => {
          const base = prev.toString();
          const nextParams =
            pendingBatch && pendingBatch.pathname === pathname && pendingBatch.base === base
              ? new URLSearchParams(pendingBatch.params)
              : new URLSearchParams(prev);
          if (!next || next === defaultValue) {
            nextParams.delete(key);
          } else {
            nextParams.set(key, next);
          }
          if (nextParams.toString() === base) {
            pendingBatch = null;
            return prev;
          }
          pendingBatch = { pathname, base, params: nextParams };
          return new URLSearchParams(nextParams);
        },
        { replace: true },
      );
    },
    [key, defaultValue, pathname, currentSearch, searchParams, setSearchParams],
  );

  return [value, setValue];
}
