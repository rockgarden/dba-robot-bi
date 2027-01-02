// Chat 主体：chat-sdk Chat/index.tsx 等价移植（P6-1 骨架，零 antd/零 ahooks）。
// 编排：助理列表初始化与 ?agentId 深链（localStorage AGENT_ID + history.replaceState）、
// 会话选择/新建/历史分页（滚动到顶加载）、精简/调试模式（visualConfig 优先）、
// QUESTION 消息驱动 ChatItem、伪流式结果回填。
// P6-4 收口：Copilot 浮窗（本组件 forwardRef.sendCopilotMsg 已就位）+ MobileAgents。
import {
  forwardRef,
  type ReactNode,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import './chat.css';
import './copilot.css';
import { MessageContainer } from './components/message-container';
import { Footer } from './components/footer';
import { QuestionList } from './components/question-list';
import MobileAgents from './components/mobile-agents';
import { Conversation, type ConversationHandle } from './components/conversation';
import { AgentList } from './components/agent-list';
import { queryAgentList, getHistoryMsg } from './service';
import { setToken } from './http/token';
import {
  agentListVisible,
  buildHelloMsg,
  buildQuestionMsg,
  chatHeaderVisible,
  cx,
  filterEnabledAgents,
  isMobileUA,
  matchAgentByMention,
  mergeHistoryPage,
  pickInitialAgent,
  resolveAgentMode,
  updateScrollToBottom,
  uuid,
} from './chat-logic';
import { HISTORY_PAGE_SIZE } from './constants';
import type {
  AgentType,
  ConversationDetailType,
  MessageItem,
  MsgDataType,
  SendMsgParamsType,
} from './types';

dayjs.locale('zh-cn');

const MOBILE = isMobileUA(window.navigator.userAgent);

export type ChatProps = {
  token?: string;
  agentIds?: number[];
  initialAgentId?: number;
  chatVisible?: boolean;
  noInput?: boolean;
  isDeveloper?: boolean;
  isCopilot?: boolean;
  forceMobile?: boolean;
  disableUrlSync?: boolean;
  headerExtra?: ReactNode;
  onCurrentAgentChange?: (agent?: AgentType) => void;
  onConfigureAgent?: (agentId: number) => void;
  onReportMsgEvent?: (msg: string, valid: boolean) => void;
  onAddAgent?: () => void;
};

export type ChatHandle = {
  sendCopilotMsg: (params: SendMsgParamsType) => void;
};

const SCROLL_THROTTLE_MS = 200;

export const Chat = forwardRef<ChatHandle, ChatProps>(function Chat(
  {
    token,
    agentIds,
    initialAgentId,
    chatVisible,
    noInput,
    isDeveloper,
    isCopilot,
    forceMobile,
    disableUrlSync,
    headerExtra,
    onCurrentAgentChange,
    onConfigureAgent,
    onReportMsgEvent,
    onAddAgent,
  },
  ref,
) {
  const isMobile = Boolean(forceMobile) || MOBILE;
  const [messageList, setMessageList] = useState<MessageItem[]>([]);
  const [inputMsg, setInputMsg] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [historyInited, setHistoryInited] = useState(false);
  const [currentConversation, setCurrentConversation] = useState<ConversationDetailType | undefined>(
    isMobile ? { chatId: 0, chatName: '问答', createTime: '', creator: '', lastQuestion: '', lastTime: '' } : undefined,
  );
  // 方案 B 宽屏工作台：桌面端（含 Copilot 宽屏模态）默认展开统一 276px 左栏
  const [historyVisible, setHistoryVisible] = useState(!isMobile);
  const [agentList, setAgentList] = useState<AgentType[]>([]);
  const [agentListLoading, setAgentListLoading] = useState(false);
  // 移动端「智能助理」底部抽屉（legacy Chat mobileAgentsVisible 同源；P6-4 收口补）
  const [mobileAgentsVisible, setMobileAgentsVisible] = useState(false);
  const [currentAgent, setCurrentAgent] = useState<AgentType>();
  const [agentListShown, setAgentListShown] = useState(true);
  const [isSimpleMode, setIsSimpleMode] = useState(false);
  const [isDebugMode, setIsDebugMode] = useState(true);

  const conversationRef = useRef<ConversationHandle>(null);
  const footerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastScrollRunRef = useRef(0);
  // 分页加载期间的 messageList 快照（避免 setState 异步导致前插丢页）
  const messageListRef = useRef<MessageItem[]>([]);
  messageListRef.current = messageList;

  useImperativeHandle(ref, () => ({
    sendCopilotMsg,
  }));

  const updateCurrentAgent = (agent?: AgentType) => {
    setCurrentAgent(agent);
    onCurrentAgentChange?.(agent);
    localStorage.setItem('AGENT_ID', `${agent?.id ?? ''}`);
    if (agent) {
      const mode = resolveAgentMode(agent);
      setIsSimpleMode(mode.isSimpleMode);
      setIsDebugMode(mode.isDebugMode);
    }
    if (!isCopilot && !disableUrlSync) {
      window.history.replaceState({}, '', `${window.location.pathname}?agentId=${agent?.id ?? ''}`);
    }
  };

  const initAgentList = async () => {
    setAgentListLoading(true);
    try {
      const res = await queryAgentList();
      const list = filterEnabledAgents(res?.data ?? [], agentIds);
      setAgentList(list);
      if (list.length > 0) {
        updateCurrentAgent(pickInitialAgent(list, initialAgentId, localStorage.getItem('AGENT_ID')));
      }
    } finally {
      setAgentListLoading(false);
    }
  };

  useEffect(() => {
    void initAgentList();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- legacy 同款：仅挂载时初始化
  }, []);

  useEffect(() => {
    if (token) {
      setToken(token);
    }
  }, [token]);

  useEffect(() => {
    if (chatVisible) {
      inputFocus();
      updateScrollToBottom();
    }
  }, [chatVisible]);

  // 会话切换：新建态发欢迎/预置问题；选中态拉历史第 1 页
  useEffect(() => {
    if (!currentConversation) {
      return;
    }
    const { initialMsgParams, isAdd } = currentConversation;
    if (isAdd) {
      inputFocus();
      if (initialMsgParams) {
        onSendMsg(initialMsgParams.msg, [], initialMsgParams.modelId, initialMsgParams);
        return;
      }
      sendHelloRsp();
      return;
    }
    void updateHistoryMsg(1);
    setPageNo(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- legacy 同款：仅会话对象变化时触发
  }, [currentConversation]);

  const sendHelloRsp = (agent?: AgentType) => {
    if (noInput) {
      return;
    }
    setMessageList([buildHelloMsg(agent?.name ?? currentAgent?.name ?? agentList[0]?.name) as MessageItem]);
  };

  const updateHistoryMsg = async (page: number) => {
    if (!currentConversation) {
      return;
    }
    const res = await getHistoryMsg(page, currentConversation.chatId, HISTORY_PAGE_SIZE);
    const { hasNextPage: more, list } = res?.data ?? { hasNextPage: false, list: [] };
    const msgList = mergeHistoryPage(list, page, page === 1 ? [] : messageListRef.current, currentAgent?.id);
    setMessageList(msgList);
    setHasNextPage(more);
    if (page === 1) {
      if (list.length === 0) {
        sendHelloRsp();
      }
      updateScrollToBottom();
      setHistoryInited(true);
      inputFocus();
    } else {
      const firstId = messageListRef.current[0]?.id;
      if (firstId != null) {
        document.getElementById(`${firstId}`)?.scrollIntoView();
      }
    }
  };

  const handleScroll = (event: Event) => {
    const now = Date.now();
    if (now - lastScrollRunRef.current < SCROLL_THROTTLE_MS) {
      return;
    }
    lastScrollRunRef.current = now;
    const target = event.target as HTMLElement | null;
    if (target && target.scrollTop === 0 && hasNextPage) {
      const nextPage = pageNo + 1;
      setPageNo(nextPage);
      void updateHistoryMsg(nextPage);
    }
  };

  useEffect(() => {
    if (!historyInited) {
      return;
    }
    const element = document.getElementById('messageContainer');
    element?.addEventListener('scroll', handleScroll);
    return () => {
      element?.removeEventListener('scroll', handleScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- legacy 同款：随 historyInited 挂/卸
  }, [historyInited]);

  const inputFocus = () => {
    if (!isMobile) {
      footerInputRef.current?.focus();
    }
  };

  const onSendMsg = async (
    msg?: string,
    list?: MessageItem[],
    modelId?: number,
    sendMsgParams?: SendMsgParamsType,
  ) => {
    const currentMsg = msg ?? inputMsg;
    if (currentMsg.trim() === '') {
      setInputMsg('');
      return;
    }
    const mentionAgent = matchAgentByMention(currentMsg, agentList);
    if (sendMsgParams) {
      const paramAgent = agentList.find((item) => item.id === sendMsgParams.agentId);
      if (paramAgent) {
        updateCurrentAgent(paramAgent);
      }
    } else if (mentionAgent) {
      updateCurrentAgent(mentionAgent);
    }
    const base = list ?? messageList;
    const next: MessageItem[] = [
      ...base,
      {
        ...(buildQuestionMsg(
          {
            msg: currentMsg,
            modelId,
            agentId: sendMsgParams?.agentId ?? currentAgent?.id,
            filters: sendMsgParams?.filters,
          },
          mentionAgent,
        ) as MessageItem),
        id: uuid(),
      },
    ];
    setMessageList(next);
    updateScrollToBottom();
    setInputMsg('');
  };

  const onMsgDataLoaded = (
    data: MsgDataType,
    questionId: string | number,
    question: string,
    valid: boolean,
    isRefresh?: boolean,
  ) => {
    onReportMsgEvent?.(question, valid);
    if (!isMobile) {
      void conversationRef.current?.updateData(currentAgent?.id);
    }
    if (!data) {
      return;
    }
    setMessageList((prev) =>
      prev.map((item) => (item.id === questionId ? { ...item, msgData: data } : item)),
    );
    if (!isRefresh) {
      updateScrollToBottom(`${questionId}`);
    }
  };

  const onSelectConversation = (
    conversation: ConversationDetailType,
    sendMsgParams?: unknown,
    isAdd?: boolean,
  ) => {
    setCurrentConversation({
      ...conversation,
      initialMsgParams: sendMsgParams as SendMsgParamsType | undefined,
      isAdd,
    });
    if (conversation.chatId !== -1) {
      localStorage.setItem('CONVERSATION_ID', `${conversation.chatId}`);
    } else {
      localStorage.removeItem('CONVERSATION_ID');
    }
  };

  const onSelectAgent = (agent: AgentType) => {
    if (agent.id === currentAgent?.id) {
      return;
    }
    if (messageList.length === 1 && messageList[0]?.type === 'agentList') {
      setMessageList([]);
    }
    updateCurrentAgent(agent);
    updateScrollToBottom();
  };

  const sendMsg = (value: string, modelId?: number) => {
    void onSendMsg(value, messageList, modelId);
  };

  const sendCopilotMsg = (params: SendMsgParamsType) => {
    setAgentListShown(false);
    if (currentAgent?.id !== params.agentId) {
      setMessageList([]);
      const agent = agentList.find((item) => item.id === params.agentId);
      const withParams: AgentType = {
        ...(agent ?? ({ name: '', description: '', examples: [], status: 1 } as unknown as AgentType)),
        initialSendMsgParams: params,
      };
      updateCurrentAgent(withParams);
    } else {
      void onSendMsg(params.msg, messageList, params.modelId, params);
    }
  };

  const onAddConversation = () => {
    void conversationRef.current?.onAddConversation();
    inputFocus();
  };

  const isSingleAgentLocked = Boolean(agentIds && agentIds.length === 1);
  const showAgentSection =
    !isMobile &&
    !isSingleAgentLocked &&
    agentListShown &&
    agentListVisible(agentListLoading, agentList.length);
  const showTopBar = isCopilot || chatHeaderVisible(isMobile, noInput, Boolean(currentAgent));

  return (
    <div
      className={cx('cu-chat', isMobile && 'cu-chat-mobile', historyVisible && 'cu-chat-history-open')}
      data-testid="chat-root"
    >
      <div className="cu-chat-section">
        <aside className={cx('cu-sidebar', !isMobile && historyVisible && 'cu-sidebar-open')}>
          {!isMobile && (
            <div className="cu-sidebar-top">
              <div className="cu-sidebar-brand-row">
                <span className="cu-sidebar-brand-name">
                  {isCopilot ? 'Copilot' : '智能问答'}
                </span>
                <span className="cu-copilot-ai-tag">AI</span>
              </div>
              <button
                type="button"
                className="s2-btn cu-sidebar-new-btn"
                data-testid="chat-conversation-add"
                onClick={onAddConversation}
              >
                ＋ 新建对话
              </button>
            </div>
          )}
          {showAgentSection && (
            <AgentList
              agentList={agentList}
              currentAgent={currentAgent}
              loading={agentListLoading}
              onSelectAgent={onSelectAgent}
              onAddAgent={onAddAgent}
            />
          )}
          <Conversation
            ref={conversationRef}
            currentAgent={currentAgent}
            currentConversation={currentConversation}
            historyVisible={!isMobile && historyVisible}
            onSelectConversation={onSelectConversation}
            onCloseConversation={() => setHistoryVisible(false)}
          />
        </aside>
        <div className="cu-chat-app">
          <div className="cu-chat-body">
            {showTopBar && (
              <div className="cu-chat-header">
                <div className="cu-chat-header-left">
                  {!isMobile && (
                    <button
                      type="button"
                      className="cu-header-icon-btn"
                      data-testid="chat-history-toggle"
                      title="展开/收起侧边栏"
                      aria-label="展开/收起侧边栏"
                      onClick={() => setHistoryVisible((prev) => !prev)}
                    >
                      ☰
                    </button>
                  )}
                  <span className="cu-chat-header-title">{currentAgent?.name}</span>
                  {currentConversation && (
                    <QuestionList
                      chatId={currentConversation.chatId}
                      messageList={messageList}
                      onReAsk={sendMsg}
                    />
                  )}
                </div>
                <div className="cu-chat-header-right">
                  {currentAgent && (
                    <label
                      className="cu-chat-header-mode"
                      title="精简模式下，问答结果将以文本形式输出"
                    >
                      <input
                        type="checkbox"
                        role="switch"
                        data-testid="chat-simple-mode"
                        checked={isSimpleMode}
                        onChange={(event) => setIsSimpleMode(event.target.checked)}
                      />
                      <span>精简模式</span>
                    </label>
                  )}
                  {onConfigureAgent && currentAgent?.id != null && (
                    <button
                      type="button"
                      className="cu-header-btn"
                      data-testid="chat-configure-agent"
                      onClick={() => onConfigureAgent(currentAgent.id)}
                    >
                      ⚙ 配置此助理
                    </button>
                  )}
                  {headerExtra}
                </div>
              </div>
            )}
            {currentConversation && (
              <div className="cu-chat-content">
                <MessageContainer
                  chatId={currentConversation?.chatId}
                  messageList={messageList}
                  historyVisible={historyVisible}
                  currentAgent={currentAgent}
                  chatVisible={chatVisible}
                  isDeveloper={isDeveloper}
                  isSimpleMode={isSimpleMode}
                  isDebugMode={isDebugMode}
                  onMsgDataLoaded={onMsgDataLoaded}
                  onSendMsg={(value) => void onSendMsg(value)}
                />
                {!noInput && (
                  <Footer
                    inputMsg={inputMsg}
                    chatId={currentConversation?.chatId}
                    agentList={agentList}
                    currentAgent={currentAgent}
                    isMobile={isMobile}
                    onInputMsgChange={setInputMsg}
                    onSendMsg={sendMsg}
                    onAddConversation={onAddConversation}
                    onSelectAgent={onSelectAgent}
                    onOpenAgents={() =>
                      isMobile ? setMobileAgentsVisible(true) : setAgentListShown((prev) => !prev)
                    }
                    inputRef={footerInputRef}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <MobileAgents
        open={mobileAgentsVisible}
        agentList={agentList}
        currentAgent={currentAgent}
        onSelectAgent={onSelectAgent}
        onClose={() => setMobileAgentsVisible(false)}
      />
    </div>
  );
});
