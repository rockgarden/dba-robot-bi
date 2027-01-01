// Copilot 悬浮球+弹窗壳（P6-4，等价移植 chat-sdk Copilot/index.tsx 205 行；零 antd 手写 cu-copilot-*）。
// 独立懒块 chat-copilot（manualChunks）——经 exports "./copilot" 子路径被 AppShell 动态 import；
// 内部 Chat 改用 React.lazy 按需加载（仅在用户展开 Copilot 或命令式调用 sendCopilotMsg 时才拉取
// chat-ui 主块，避免每个管理页首屏都预载 ~48KB gzip 的 chat-ui/axios/dayjs）。
import {
  forwardRef,
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type { ChatHandle } from './chat';
import type { AgentType, SendMsgParamsType } from './types';
import './copilot.css';

const LazyChat = lazy(() => import('./chat').then((m) => ({ default: m.Chat })));

type Props = {
  token?: string;
  agentIds?: number[];
  noInput?: boolean;
  isDeveloper?: boolean;
  /** 「在新页面打开」回调（legacy onOpenChatPage：跳转 /chat?agentId=xx） */
  onOpenChatPage?: (agentId?: number) => void;
  /** 「配置此助理」回调（跳转 /agent/:id 并关闭 Copilot） */
  onConfigureAgent?: (agentId: number) => void;
  onReportMsgEvent?: (msg: string, valid: boolean) => void;
};

type CopilotHandle = {
  sendCopilotMsg: (params: SendMsgParamsType) => void;
};

const Copilot = forwardRef<CopilotHandle, Props>(
  (
    { token, agentIds, noInput, isDeveloper, onOpenChatPage, onConfigureAgent, onReportMsgEvent },
    ref,
  ) => {
    const [chatVisible, setChatVisible] = useState(false);
    const [minimized, setMinimized] = useState(false);
    const [currentAgent, setCurrentAgent] = useState<AgentType>();
    const chatRef = useRef<ChatHandle | null>(null);
    const pendingMsgRef = useRef<SendMsgParamsType | null>(null);

    const handleChatRef = (instance: ChatHandle | null) => {
      chatRef.current = instance;
      if (instance && pendingMsgRef.current) {
        const queued = pendingMsgRef.current;
        pendingMsgRef.current = null;
        instance.sendCopilotMsg(queued);
      }
    };

    useImperativeHandle(ref, () => ({
      sendCopilotMsg: (params: SendMsgParamsType) => {
        if (chatRef.current) {
          chatRef.current.sendCopilotMsg(params);
        } else {
          pendingMsgRef.current = params;
        }
        setChatVisible(true);
      },
    }));

    // Escape 关闭（尊重内层调试面板/重命名模态/联想下拉的 preventDefault 消费）
    useEffect(() => {
      if (!chatVisible) {
        return undefined;
      }
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented) {
          setChatVisible(false);
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [chatVisible]);

    const onMinimize = (e: React.MouseEvent) => {
      e.stopPropagation();
      setChatVisible(false);
      setMinimized(true);
    };

    const windowActions = (
      <>
        {onOpenChatPage && (
          <button
            type="button"
            className="cu-copilot-action"
            title="在新页面打开"
            aria-label="在新页面打开"
            data-testid="copilot-open-page"
            onClick={() => {
              setChatVisible(false);
              onOpenChatPage(currentAgent?.id);
            }}
          >
            ↗
          </button>
        )}
        <span className="cu-copilot-esc-hint">ESC</span>
        <button
          type="button"
          className="cu-copilot-action"
          title="关闭 (ESC)"
          aria-label="关闭"
          data-testid="copilot-close"
          onClick={() => setChatVisible(false)}
        >
          ✕
        </button>
      </>
    );

    return (
      <>
        <div
          className={`cu-copilot-fab${minimized ? ' cu-copilot-fab-min' : ''}`}
          role="button"
          tabIndex={0}
          aria-label="SuperSonic Copilot 悬浮助手"
          onMouseEnter={() => setMinimized(false)}
          onClick={() => setChatVisible((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setChatVisible((v) => !v);
            }
          }}
          title="SuperSonic Copilot 悬浮助手"
          data-testid="copilot-fab"
        >
          <span className="cu-copilot-fab-icon" aria-hidden>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M8.2 4.5C6.4 4.5 5 5.9 5 7.7V9.4C3.5 9.9 2.4 11.3 2.4 13V15.4C2.4 16.5 3.1 17.5 4.2 17.8L4.9 18C6.1 19.8 8.8 20.8 12 20.8C15.2 20.8 17.9 19.8 19.1 18L19.8 17.8C20.9 17.5 21.6 16.5 21.6 15.4V13C21.6 11.3 20.5 9.9 19 9.4V7.7C19 5.9 17.6 4.5 15.8 4.5H14.1C13.3 4.5 12.5 4.9 12 5.5C11.5 4.9 10.7 4.5 9.9 4.5H8.2ZM8.3 6.3H9.7C10.5 6.3 11.1 6.9 11.1 7.7V8.4C11.1 9.1 10.5 9.7 9.7 9.7H8.3C7.5 9.7 6.9 9.1 6.9 8.4V7.7C6.9 6.9 7.5 6.3 8.3 6.3ZM14.3 6.3H15.7C16.5 6.3 17.1 6.9 17.1 7.7V8.4C17.1 9.1 16.5 9.7 15.7 9.7H14.3C13.5 9.7 12.9 9.1 12.9 8.4V7.7C12.9 6.9 13.5 6.3 14.3 6.3ZM7.6 11.4H16.4C17.9 11.4 19 12.5 19 14V15C19 16.5 17.9 17.7 16.4 17.7H7.6C6.1 17.7 5 16.5 5 15V14C5 12.5 6.1 11.4 7.6 11.4Z"
              />
              <rect x="8.4" y="13" width="1.9" height="3.2" rx="0.95" />
              <rect x="13.7" y="13" width="1.9" height="3.2" rx="0.95" />
            </svg>
          </span>
          <span
            className="cu-copilot-fab-minimize"
            onClick={onMinimize}
            role="button"
            aria-label="最小化"
          >
            -
          </span>
        </div>
        {chatVisible && (
          <div className="cu-copilot-content" data-testid="copilot-popover">
            <div className="cu-copilot-mask" onClick={() => setChatVisible(false)} />
            <div
              className="cu-copilot-popover"
              role="dialog"
              aria-modal="true"
              aria-label="SuperSonic Copilot"
            >
              <div className="cu-copilot-chat">
                <Suspense
                  fallback={
                    <div className="cu-copilot-fallback">
                      <div className="cu-copilot-header">
                        <span className="cu-copilot-title">SuperSonic Copilot</span>
                        <span className="cu-copilot-ai-tag">AI</span>
                        <span className="cu-copilot-spacer" />
                        {windowActions}
                      </div>
                      <div className="cu-loading">加载中...</div>
                    </div>
                  }
                >
                  <LazyChat
                    token={token ?? ''}
                    agentIds={agentIds}
                    noInput={noInput}
                    isDeveloper={isDeveloper}
                    isCopilot
                    chatVisible={chatVisible}
                    headerExtra={windowActions}
                    onCurrentAgentChange={setCurrentAgent}
                    onConfigureAgent={
                      onConfigureAgent
                        ? (agentId) => {
                            setChatVisible(false);
                            onConfigureAgent(agentId);
                          }
                        : undefined
                    }
                    onReportMsgEvent={onReportMsgEvent}
                    ref={handleChatRef}
                  />
                </Suspense>
              </div>
            </div>
          </div>
        )}
      </>
    );
  },
);

export default Copilot;
export type { CopilotHandle };
