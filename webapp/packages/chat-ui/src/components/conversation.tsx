// 历史会话侧栏：chat-sdk Chat/Conversation 等价移植（零 antd：Dropdown → 右键菜单，
// Input → 原生 input）。删除为两步行内确认（console 模式，替代 legacy 一键删）。
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useState,
} from 'react';
import {
  deleteConversation,
  getAllConversations,
  saveConversation,
  updateConversationName,
} from '../service';
import { canDeleteConversation, filterConversations, cx, formatConversationTime } from '../chat-logic';
import { CONVERSATION_LIST_LIMIT, DEFAULT_CONVERSATION_NAME } from '../constants';
import type { AgentType, ConversationDetailType } from '../types';
import dayjs from 'dayjs';

type Props = {
  currentAgent?: AgentType;
  currentConversation?: ConversationDetailType;
  historyVisible: boolean;
  onSelectConversation: (
    conversation: ConversationDetailType,
    sendMsgParams?: unknown,
    isAdd?: boolean,
  ) => void;
  onCloseConversation: () => void;
};

export type ConversationHandle = {
  updateData: (agentId?: number) => Promise<ConversationDetailType[]>;
  onAddConversation: (sendMsgParams?: unknown) => Promise<void>;
};

export const Conversation = forwardRef<ConversationHandle, Props>(function Conversation(
  { currentAgent, currentConversation, historyVisible, onSelectConversation },
  ref,
) {
  const [conversations, setConversations] = useState<ConversationDetailType[]>([]);
  const [editConversation, setEditConversation] = useState<ConversationDetailType>();
  const [editName, setEditName] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // 右键菜单外点/Escape 收起，重命名弹窗捕获期 Escape 关闭（防止击穿关闭外层 Copilot）
  useEffect(() => {
    if (menuFor == null && !editConversation) {
      return undefined;
    }
    const onPointerDown = (e: PointerEvent) => {
      if (menuFor != null && !(e.target as HTMLElement | null)?.closest('.cu-context-menu')) {
        setMenuFor(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (editConversation) {
          setEditConversation(undefined);
        } else {
          setMenuFor(null);
        }
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuFor, editConversation]);

  const updateData = async (agentId?: number): Promise<ConversationDetailType[]> => {
    const res = await getAllConversations(agentId ?? currentAgent?.id);
    const list = res?.data ?? [];
    setConversations(list.slice(0, CONVERSATION_LIST_LIMIT));
    return list;
  };

  const addConversation = async (sendMsgParams?: unknown): Promise<ConversationDetailType[]> => {
    const agentId =
      (sendMsgParams as { agentId?: number } | undefined)?.agentId ?? currentAgent?.id ?? 0;
    await saveConversation(DEFAULT_CONVERSATION_NAME, agentId);
    return updateData(agentId);
  };

  const initData = async () => {
    const data = await updateData();
    if (data.length > 0) {
      onSelectConversation(data[0] as ConversationDetailType);
    } else {
      await onAddConversation();
    }
  };

  const onAddConversation = async (sendMsgParams?: unknown): Promise<void> => {
    const data = await addConversation(sendMsgParams);
    if (data.length > 0) {
      onSelectConversation(data[0] as ConversationDetailType, sendMsgParams, true);
    }
  };

  useImperativeHandle(ref, () => ({
    updateData,
    onAddConversation,
  }));

  useEffect(() => {
    if (currentAgent) {
      if (currentAgent.initialSendMsgParams) {
        void onAddConversation(currentAgent.initialSendMsgParams);
      } else {
        void initData();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- legacy 同款：仅助理切换时初始化
  }, [currentAgent]);

  const onDeleteConversation = async (id: number) => {
    await deleteConversation(id);
    setConfirmDeleteId(null);
    await initData();
  };

  const onRenameSubmit = async () => {
    if (!editConversation || editName.trim() === '' || editSaving) {
      return;
    }
    setEditSaving(true);
    try {
      await updateConversationName(editName.trim(), editConversation.chatId);
      setEditConversation(undefined);
      await updateData();
    } finally {
      setEditSaving(false);
    }
  };

  const now = dayjs();
  // 仅剩一个会话时不提供删除入口(删最后一个后 initData 立即自动补建同款空会话,按钮属无效供给);
  // 按未过滤全集计,搜索筛出的"唯一可见项"仍可删。
  const canDelete = canDeleteConversation(conversations.length);

  return (
    <div
      className={cx('cu-conversation', historyVisible && 'cu-conversation-visible')}
      data-testid="chat-conversation"
    >
      <div className="cu-conversation-head">
        <span className="cu-conversation-title">历史对话</span>
        <span className="cu-conversation-count">{conversations.length} 条</span>
      </div>
      <div className="cu-conversation-search">
        <input
          className="cu-conversation-search-input"
          placeholder="搜索历史对话…"
          aria-label="搜索历史对话"
          value={searchValue}
          onChange={(event) => setSearchValue(event.target.value)}
        />
      </div>
      <div className="cu-conversation-list">
        {(() => {
          const visibleConversations = filterConversations(conversations, searchValue);
          return (
            <>
              {visibleConversations.length === 0 && (
                // 空态对齐 mockup「暂无匹配对话」
                <div className="cu-conversation-empty">暂无匹配对话</div>
              )}
              {visibleConversations.map((item) => {
                const active = currentConversation?.chatId === item.chatId;
                return (
                  <div
                    key={item.chatId}
                    className={cx('cu-conversation-item', active && 'cu-conversation-item-active')}
                    data-testid="chat-conversation-item"
                    onClick={() => onSelectConversation(item)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setMenuFor(menuFor === item.chatId ? null : item.chatId);
                    }}
                  >
                    <div className="cu-conversation-top">
                      <span className="cu-conversation-name">{item.chatName}</span>
                      <span className="cu-conversation-time">{formatConversationTime(item.lastTime, now)}</span>
                    </div>
                    <div className="cu-conversation-bottom">
                      <span className="cu-conversation-sub">{item.lastQuestion}</span>
                      {canDelete &&
                      (confirmDeleteId === item.chatId ? (
                        <span className="cu-conversation-confirm">
                          <button
                            type="button"
                            className="cu-link-danger"
                            data-testid="chat-conversation-delete-confirm"
                            onClick={(event) => {
                              event.stopPropagation();
                              void onDeleteConversation(item.chatId);
                            }}
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            className="cu-link"
                            onClick={(event) => {
                              event.stopPropagation();
                              setConfirmDeleteId(null);
                            }}
                          >
                            取消
                          </button>
                        </span>
                      ) : (
                        // 行内删除 hover 才显现(mockup 行内无删除;功能保留,右键菜单仍可直达)
                        <button
                          type="button"
                          className="cu-link-danger cu-conversation-delete"
                          data-testid="chat-conversation-delete"
                          onClick={(event) => {
                            event.stopPropagation();
                            setConfirmDeleteId(item.chatId);
                            setMenuFor(null);
                          }}
                        >
                          删除
                        </button>
                      ))}
                    </div>
                    {menuFor === item.chatId && (
                      <div className="cu-context-menu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={(event) => {
                            event.stopPropagation();
                            setEditConversation(item);
                            setEditName(item.chatName);
                            setMenuFor(null);
                          }}
                        >
                          修改对话名称
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={(event) => {
                              event.stopPropagation();
                              setMenuFor(null);
                              setConfirmDeleteId(item.chatId);
                            }}
                          >
                            删除
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          );
        })()}
      </div>

      {editConversation && (
        <div
          className="s2-modal-mask"
          role="dialog"
          aria-modal="true"
          aria-label="修改对话名称"
          onClick={() => setEditConversation(undefined)}
        >
          <div className="s2-modal" data-testid="chat-rename-modal" onClick={(event) => event.stopPropagation()}>
            <header className="s2-sql-head">
              <h2 className="s2-sql-title">修改对话名称</h2>
              <button
                type="button"
                className="s2-link"
                aria-label="取消"
                onClick={() => setEditConversation(undefined)}
              >
                ✕
              </button>
            </header>
            <div className="s2-modal-body">
              <input
                className="s2-input"
                aria-label="对话名称"
                value={editName}
                maxLength={100}
                autoFocus
                onChange={(event) => setEditName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    void onRenameSubmit();
                  }
                }}
              />
            </div>
            <footer className="s2-editor-foot">
              <button
                type="button"
                className="s2-btn"
                data-testid="chat-rename-save"
                disabled={editName.trim() === '' || editSaving}
                onClick={() => void onRenameSubmit()}
              >
                {editSaving ? '保存中…' : '保存'}
              </button>
              <button type="button" className="s2-btn s2-btn-secondary" onClick={() => setEditConversation(undefined)}>
                取消
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
});
