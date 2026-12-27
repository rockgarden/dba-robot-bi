// Copilot 悬浮球+弹窗壳（P6-4，等价移植 chat-sdk Copilot/index.tsx 205 行；零 antd 手写 cu-copilot-*）。
// 独立懒块 chat-copilot（manualChunks）——经 exports "./copilot" 子路径被 AppShell 动态 import，
// 不挤 chat-ui 主懒块 40KB 限额；内部静态引 Chat（共享 chat-ui chunk）。
// legacy 行为：chatVisible 懒初始化+Escape 关闭+悬浮球最小化（hover 恢复）+sendCopilotMsg 命令式 API。
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Chat, type ChatHandle } from './chat';
import type { AgentType, SendMsgParamsType } from './types';

type Props = {
  token?: string;
  agentIds?: number[];
  noInput?: boolean;
  isDeveloper?: boolean;
  /** 「在新页面打开」回调（legacy onOpenChatPage：跳转 /chat?agentId=xx） */
  onOpenChatPage?: (agentId?: number) => void;
  onReportMsgEvent?: (msg: string, valid: boolean) => void;
};

type CopilotHandle = {
  sendCopilotMsg: (params: SendMsgParamsType) => void;
};

const Copilot = forwardRef<CopilotHandle, Props>(
  ({ token, agentIds, noInput, isDeveloper, onOpenChatPage, onReportMsgEvent }, ref) => {
    const [chatVisible, setChatVisible] = useState(false);
    const [minimized, setMinimized] = useState(false);
    const [currentAgent, setCurrentAgent] = useState<AgentType>();
    const chatRef = useRef<ChatHandle | null>(null);

    useImperativeHandle(ref, () => ({
      sendCopilotMsg: (params: SendMsgParamsType) => {
        chatRef.current?.sendCopilotMsg(params);
        setChatVisible(true);
      },
    }));

    // Escape 关闭（legacy 跳过 antd overlay 在场场景；新壳零 antd overlay 无需判断）
    useEffect(() => {
      if (!chatVisible) {
        return undefined;
      }
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !e.isComposing) {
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

    return (
      <>
        <div
          className={`cu-copilot-fab${minimized ? ' cu-copilot-fab-min' : ''}`}
          onMouseEnter={() => setMinimized(false)}
          onClick={() => setChatVisible((v) => !v)}
          title="SuperSonic Copilot 悬浮助手"
          data-testid="copilot-fab"
        >
          <span className="cu-copilot-fab-icon" aria-hidden>
            ✦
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
            <div className="cu-copilot-popover">
              <div className="cu-copilot-header">
                <span className="cu-copilot-brand" aria-hidden>
                  ✦
                </span>
                <span className="cu-copilot-title">SuperSonic Copilot</span>
                <span className="cu-copilot-ai-tag">AI</span>
                <span className="cu-copilot-esc-hint">ESC</span>
                {onOpenChatPage && (
                  <button
                    type="button"
                    className="cu-copilot-action"
                    title="在新页面打开"
                    aria-label="在新页面打开"
                    data-testid="copilot-open-page"
                    onClick={() => onOpenChatPage(currentAgent?.id)}
                  >
                    ↗
                  </button>
                )}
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
              </div>
              <div className="cu-copilot-chat">
                <Chat
                  token={token ?? ''}
                  agentIds={agentIds}
                  noInput={noInput}
                  isDeveloper={isDeveloper}
                  isCopilot
                  chatVisible={chatVisible}
                  onCurrentAgentChange={setCurrentAgent}
                  onReportMsgEvent={onReportMsgEvent}
                  ref={chatRef}
                />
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
