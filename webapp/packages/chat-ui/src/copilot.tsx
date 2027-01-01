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
          aria-label="Osmos Copilot 悬浮助手"
          onMouseEnter={() => setMinimized(false)}
          onClick={() => setChatVisible((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setChatVisible((v) => !v);
            }
          }}
          title="Osmos Copilot 悬浮助手"
          data-testid="copilot-fab"
        >
          <span className="cu-copilot-fab-icon" aria-hidden>
            <svg width="54" height="54" viewBox="0 0 120 120" aria-hidden="true">
              <defs>
                <linearGradient id="cu-copilot-grad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" className="cu-copilot-grad-start" />
                  <stop offset="1" className="cu-copilot-grad-end" />
                </linearGradient>
              </defs>
              <circle cx="60" cy="60" r="58" fill="url(#cu-copilot-grad)" />
              <path d="M60 4 C46 28 74 48 60 74 C50 90 56 104 60 116" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.92" />
              <circle cx="33" cy="37" r="4" fill="#fff" opacity="0.55" />
              <circle cx="27" cy="58" r="3" fill="#fff" opacity="0.4" />
              <circle cx="38" cy="79" r="3.4" fill="#fff" opacity="0.5" />
              <path d="M86 38 C87.1 51.9 87.1 51.9 98.5 55 C87.1 58.1 87.1 58.1 86 72 C84.9 58.1 84.9 58.1 73.5 55 C84.9 51.9 84.9 51.9 86 38Z" fill="#fff" />
              <circle cx="80" cy="84" r="3" fill="#fff" opacity="0.85" />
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
              aria-label="Osmos Copilot"
            >
              <div className="cu-copilot-chat">
                <Suspense
                  fallback={
                    <div className="cu-copilot-fallback">
                      <div className="cu-copilot-header">
                        <span className="cu-copilot-title">Osmos Copilot</span>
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
