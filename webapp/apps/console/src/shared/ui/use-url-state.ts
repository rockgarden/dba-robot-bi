import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router';

// 同帧或 React Router transition 尚未 commit 期间连续调用不同 useUrlParam 的 setter 时，
// 多个 useSearchParams 实例会读到同一份旧 prev；缓存未提交的合批结果直至 searchParams 真正更新。
let pendingBatch: { base: string; params: URLSearchParams } | null = null;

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
  const [searchParams, setSearchParams] = useSearchParams();
  const currentSearch = searchParams.toString();
  const raw = searchParams.get(key);
  const value: T =
    raw != null && (allowedValues ? (allowedValues as readonly string[]).includes(raw) : true)
      ? (raw as T)
      : defaultValue;

  useEffect(() => {
    if (pendingBatch && pendingBatch.base !== currentSearch) {
      pendingBatch = null;
    }
  }, [currentSearch]);

  const setValue = useCallback(
    (next: T) => {
      setSearchParams(
        (prev) => {
          const base = prev.toString();
          const nextParams =
            pendingBatch && pendingBatch.base === base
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
          pendingBatch = { base, params: nextParams };
          return new URLSearchParams(nextParams);
        },
        { replace: true },
      );
    },
    [key, defaultValue, setSearchParams],
  );

  return [value, setValue];
}
