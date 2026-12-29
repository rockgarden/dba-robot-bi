// 路由级 + 浏览器卸载未保存离开守卫（P1-8 收口）。
// 1. 始终注册 beforeunload（防刷新/关标签丢草稿）；
// 2. 在 Data Router（生产 createBrowserRouter）下通过子组件挂载 useBlocker 拦截顶栏/浏览器回退；
//    在单测 MemoryRouter（非 Data Router）下安全跳过，不抛 useBlocker 上下文异常；
// 3. 提供 bypass() 同步放行标记，确保保存成功后或用户点击放弃后立即 navigate 不二次拦截。
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { UNSAFE_DataRouterContext, useBlocker, type Blocker } from 'react-router';

function DataRouterBlocker({
  dirtyRef,
  bypassRef,
  onBlockerChange,
}: {
  dirtyRef: React.MutableRefObject<boolean>;
  bypassRef: React.MutableRefObject<boolean>;
  onBlockerChange: (blocker: Blocker | null) => void;
}) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (bypassRef.current || !dirtyRef.current) {
      return false;
    }
    return (
      currentLocation.pathname !== nextLocation.pathname ||
      currentLocation.search !== nextLocation.search
    );
  });

  useEffect(() => {
    onBlockerChange(blocker);
  }, [blocker, onBlockerChange]);

  useEffect(() => () => onBlockerChange(null), [onBlockerChange]);

  return null;
}

export function useUnsavedGuard(dirty: boolean): {
  blocked: boolean;
  stay: () => void;
  proceed: () => void;
  bypass: () => void;
  blockerNode: ReactNode;
} {
  const dataRouterContext = useContext(UNSAFE_DataRouterContext);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const bypassRef = useRef(false);
  const [blocker, setBlocker] = useState<Blocker | null>(null);

  // dirty 恢复为 false 时重置一次性放行标记
  useEffect(() => {
    if (!dirty) {
      bypassRef.current = false;
    }
  }, [dirty]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (bypassRef.current || !dirtyRef.current) {
        return;
      }
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const stay = useCallback(() => {
    if (blocker?.state === 'blocked') {
      blocker.reset();
    }
  }, [blocker]);

  const proceed = useCallback(() => {
    bypassRef.current = true;
    if (blocker?.state === 'blocked') {
      blocker.proceed();
    }
  }, [blocker]);

  const bypass = useCallback(() => {
    bypassRef.current = true;
  }, []);

  const blockerNode = dataRouterContext ? (
    <DataRouterBlocker
      dirtyRef={dirtyRef}
      bypassRef={bypassRef}
      onBlockerChange={setBlocker}
    />
  ) : null;

  return {
    blocked: blocker?.state === 'blocked',
    stay,
    proceed,
    bypass,
    blockerNode,
  };
}
