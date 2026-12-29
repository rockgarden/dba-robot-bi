// 轻量零依赖全局消息提示（替代首屏 antd App.useApp().message，移除 97KB gzip vendor-antd）。
// 接口保持与旧调用点 100% 对齐（success / error / warning / info），支持自动消失与卸载清理。
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export type MessageApi = {
  success: (content: string, durationMs?: number) => void;
  error: (content: string, durationMs?: number) => void;
  warning: (content: string, durationMs?: number) => void;
  info: (content: string, durationMs?: number) => void;
};

type ToastItem = {
  id: number;
  type: ToastType;
  content: string;
};

const DEFAULT_DURATION_MS = 3000;

const NOOP_MESSAGE: MessageApi = {
  success: () => undefined,
  error: () => undefined,
  warning: () => undefined,
  info: () => undefined,
};

const MessageContext = createContext<MessageApi>(NOOP_MESSAGE);

const ICON_BY_TYPE: Record<ToastType, string> = {
  success: '✓',
  error: '✕',
  warning: '!',
  info: 'i',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const remove = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (type: ToastType, content: string, durationMs = DEFAULT_DURATION_MS) => {
      const id = nextIdRef.current++;
      setItems((prev) => {
        if (prev.length >= 5) {
          for (const evicted of prev.slice(0, prev.length - 4)) {
            const oldTimer = timersRef.current.get(evicted.id);
            if (oldTimer !== undefined) {
              clearTimeout(oldTimer);
              timersRef.current.delete(evicted.id);
            }
          }
        }
        return [...prev.slice(-4), { id, type, content }];
      });
      if (durationMs > 0) {
        const timer = setTimeout(() => remove(id), durationMs);
        timersRef.current.set(id, timer);
      }
    },
    [remove],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const api = useMemo<MessageApi>(
    () => ({
      success: (content, durationMs) => push('success', content, durationMs),
      error: (content, durationMs) => push('error', content, durationMs),
      warning: (content, durationMs) => push('warning', content, durationMs),
      info: (content, durationMs) => push('info', content, durationMs),
    }),
    [push],
  );

  return (
    <MessageContext.Provider value={api}>
      {children}
      {items.length > 0 && (
        <div className="s2-toast-stack" aria-live="polite" data-testid="s2-toast-stack">
          {items.map((item) => (
            <div
              key={item.id}
              className={`s2-toast s2-toast-${item.type}`}
              role={item.type === 'error' ? 'alert' : 'status'}
              data-toast-type={item.type}
            >
              <span className="s2-toast-icon" aria-hidden="true">
                {ICON_BY_TYPE[item.type]}
              </span>
              <span className="s2-toast-text">{item.content}</span>
            </div>
          ))}
        </div>
      )}
    </MessageContext.Provider>
  );
}

export function useMessage(): MessageApi {
  return useContext(MessageContext);
}
