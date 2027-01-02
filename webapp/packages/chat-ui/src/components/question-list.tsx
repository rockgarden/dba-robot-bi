// 会话问题下拉：本对话全部历史提问一览，点击即重问（走 onSendMsg 同链路拿最新数据）。
// 数据源 pageQueryInfo 一次大页拉全量（service.getHistoryMsg 透传 pageSize，后端按 chatId 过滤）；
// 已加载消息附带定位跳转（未加载的仅重问——消息流尾部倒序分页，跨页定位不做）。
// 面板 portal 到 body + position:fixed（抽屉 popover overflow:hidden 会裁剪 absolute 弹层，
// MoreMenu 同款教训）；Escape 捕获期消费，防止击穿关闭外层 Copilot。
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import dayjs from 'dayjs';
import { getHistoryMsg } from '../service';
import { formatConversationTime, matchLoadedQuestionId } from '../chat-logic';
import type { HistoryMsgItemType, MessageItem } from '../types';

const QUESTION_FETCH_LIMIT = 200;

type Props = {
  chatId?: number;
  messageList: MessageItem[];
  onReAsk: (question: string) => void;
};

export function QuestionList({ chatId, messageList, onReAsk }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [questions, setQuestions] = useState<HistoryMsgItemType[]>([]);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [panelStyle, setPanelStyle] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = 360;
      setPanelStyle({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        top: rect.bottom + 6,
      });
    }
    setOpen(true);
    if (!chatId) {
      setQuestions([]);
      return;
    }
    setLoading(true);
    setLoadFailed(false);
    getHistoryMsg(1, chatId, QUESTION_FETCH_LIMIT)
      .then((res) => {
        setQuestions(res?.data?.list ?? []);
      })
      .catch(() => {
        setLoadFailed(true);
        setQuestions([]);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  // 外点/Escape/滚动收起；Escape 捕获期消费（同 conversation.tsx 重命名弹窗的防击穿手法）
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    const onReposition = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
    };
  }, [open]);

  const onLocate = (question: string) => {
    const id = matchLoadedQuestionId(messageList, question);
    if (id == null) {
      return;
    }
    setOpen(false);
    const el = document.getElementById(`${id}`);
    if (!el) {
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.remove('cu-qlist-flash');
    // 强制重启动画（同题重复定位）
    void el.offsetWidth;
    el.classList.add('cu-qlist-flash');
    window.setTimeout(() => el.classList.remove('cu-qlist-flash'), 1600);
  };

  const now = dayjs();

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className="cu-header-btn cu-qlist-trigger"
        data-testid="chat-question-list-trigger"
        aria-expanded={open}
        title="本对话提过的问题，点击可重问"
        onClick={toggle}
      >
        对话问题 {open ? '▴' : '▾'}
      </button>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="cu-qlist-panel"
            data-testid="chat-question-list-panel"
            style={{ left: panelStyle.left, top: panelStyle.top }}
          >
            <div className="cu-qlist-head">本对话提问 · {questions.length}</div>
            {loading && <div className="cu-qlist-empty">加载中…</div>}
            {!loading && loadFailed && <div className="cu-qlist-empty">加载失败</div>}
            {!loading && !loadFailed && questions.length === 0 && (
              <div className="cu-qlist-empty">本对话暂无提问</div>
            )}
            {!loading &&
              !loadFailed &&
              questions.map((item) => {
                const located = matchLoadedQuestionId(messageList, item.queryText) != null;
                return (
                  <div
                    key={item.questionId}
                    className="cu-qlist-item"
                    data-testid="chat-question-list-item"
                    title={item.queryText}
                    onClick={() => {
                      setOpen(false);
                      onReAsk(item.queryText);
                    }}
                  >
                    <span className="cu-qlist-item-text">{item.queryText}</span>
                    <span className="cu-qlist-item-time">
                      {formatConversationTime(item.createTime, now)}
                    </span>
                    {located && (
                      <button
                        type="button"
                        className="cu-qlist-locate"
                        data-testid="chat-question-list-locate"
                        title="定位到该问题"
                        aria-label={`定位到该问题：${item.queryText}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onLocate(item.queryText);
                        }}
                      >
                        ▴
                      </button>
                    )}
                  </div>
                );
              })}
          </div>,
          document.body,
        )}
    </>
  );
}
