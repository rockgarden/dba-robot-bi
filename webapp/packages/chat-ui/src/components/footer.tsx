// 输入区：chat-sdk Chat/ChatFooter 等价移植（零 antd，AutoComplete → 手写下拉）。
// 保留 legacy 关键交互：200ms 防抖联想 + fetchRef 竞态守卫、compositionstart/end 中文输入
// 守卫（Enter 不误发）、'/' 前缀助理切换、↑↓ 选择、Enter 发送；textarea 支持多行
// （Shift+Enter 换行,Enter 发送,对齐 mockup 输入行提示）。
import { useEffect, useRef, useState } from 'react';
import { searchRecommend } from '../service';
import {
  buildFooterSuggestions,
  cx,
  type FooterSuggestion,
} from '../chat-logic';
import {
  PLACE_HOLDER,
  SEARCH_DEBOUNCE_MS,
} from '../constants';
import type { AgentType, SearchRecommendItem } from '../types';

type Props = {
  inputMsg: string;
  chatId: number | undefined;
  agentList: AgentType[];
  currentAgent?: AgentType;
  isMobile: boolean;
  onInputMsgChange: (value: string) => void;
  onSendMsg: (value: string, modelId?: number) => void;
  onAddConversation: () => void;
  onSelectAgent: (agent: AgentType) => void;
  onOpenAgents: () => void;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
};

export function Footer({
  inputMsg,
  chatId,
  agentList,
  currentAgent,
  isMobile,
  onInputMsgChange,
  onSendMsg,
  onAddConversation,
  onSelectAgent,
  onOpenAgents,
  inputRef,
}: Props) {
  const [options, setOptions] = useState<FooterSuggestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isComposing, setIsComposing] = useState(false);
  const fetchSeqRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localInputRef = useRef<HTMLTextAreaElement | null>(null);
  const inputElement = inputRef ?? localInputRef;

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  // 多行输入自动增高:随内容自适应(上限 120px 后内部滚动),发送清空后收回单行
  useEffect(() => {
    const el = inputElement.current;
    if (!el) {
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [inputMsg, inputElement]);

  const fetchRecommend = (value: string) => {
    const seq = ++fetchSeqRef.current;
    void searchRecommend(value, chatId, undefined, currentAgent?.id)
      .then((res) => {
        if (seq !== fetchSeqRef.current) {
          return; // 竞态守卫：仅采纳最后一次
        }
        const items: SearchRecommendItem[] = res?.data ?? [];
        setOptions(buildFooterSuggestions(value, agentList, items));
      })
      .catch(() => {
        if (seq === fetchSeqRef.current) {
          setOptions([]);
        }
      });
  };

  const onValueChange = (value: string) => {
    onInputMsgChange(value);
    setActiveIndex(-1);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    if (value === '') {
      setOptions([]);
      return;
    }
    if (value.startsWith('/')) {
      // 助理快切纯本地过滤，无需请求
      setOptions(buildFooterSuggestions(value, agentList, []));
      return;
    }
    debounceRef.current = setTimeout(() => {
      fetchRecommend(value);
    }, SEARCH_DEBOUNCE_MS);
  };

  const applyOption = (option: FooterSuggestion) => {
    setOptions([]);
    setActiveIndex(-1);
    if (option.kind === 'agent') {
      onSelectOptionAgent(option.agent);
      onInputMsgChange('');
      return;
    }
    onInputMsgChange(option.value);
    if (!isMobile) {
      inputElement.current?.focus();
    }
  };

  const onSelectOptionAgent = (agent: AgentType) => {
    onSelectAgent(agent);
  };

  const trySend = () => {
    if (isComposing) {
      return;
    }
    if (options.length > 0 && activeIndex >= 0) {
      const option = options[activeIndex];
      if (option) {
        applyOption(option);
        return;
      }
    }
    const value = inputMsg.trim();
    if (value === '' || value === '/') {
      // 裸 '/' 是助理快切前缀而非提问文本,不外发(列表已弹出,由 ↑↓/点击选择)
      return;
    }
    setOptions([]);
    setActiveIndex(-1);
    onSendMsg(value);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'ArrowDown' && options.length > 0) {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
      return;
    }
    if (event.key === 'ArrowUp' && options.length > 0) {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
      return;
    }
    if (event.key === 'Enter') {
      if (event.shiftKey) {
        // Shift+Enter 换行:放行默认行为插入换行,不发送
        return;
      }
      event.preventDefault();
      trySend();
      return;
    }
    if (event.key === 'Escape' && options.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      setOptions([]);
      setActiveIndex(-1);
    }
  };

  return (
    <div className={cx('cu-footer', isMobile && 'cu-footer-mobile')} data-testid="chat-footer">
      <div className="cu-footer-dock">
        {options.length > 0 && (
          <ul className="cu-suggest" role="listbox" data-testid="chat-suggest">
            {options.map((option, index) => (
              <li key={`${option.kind}-${option.value}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  className={cx('cu-suggest-item', index === activeIndex && 'cu-suggest-item-active')}
                  onMouseDown={(event) => {
                    // mousedown 先于 input blur，保住焦点与选择
                    event.preventDefault();
                    applyOption(option);
                  }}
                >
                  {option.kind === 'agent' ? (
                    <>
                      <span className="cu-suggest-name">{option.value}</span>
                      <span className="cu-suggest-sub">切换助理</span>
                    </>
                  ) : (
                    <>
                      <span className="cu-suggest-name">{option.value}</span>
                      <span className="cu-suggest-sub">{option.subValue}</span>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="cu-footer-input-row">
          <textarea
            ref={inputElement}
            id="chatInput"
            className="cu-footer-input"
            data-testid="chat-input"
            rows={1}
            placeholder={PLACE_HOLDER}
            value={inputMsg}
            onChange={(event) => onValueChange(event.target.value)}
            onKeyDown={onKeyDown}
            onCompositionStart={() => setIsComposing(true)}
            onCompositionEnd={() => setIsComposing(false)}
          />
        </div>
        <div className="cu-footer-bar">
          <div className="cu-footer-tools">
            {!isMobile ? (
              <span className="cu-footer-hint">Enter 发送 · Shift+Enter 换行 · / 快速切换助理</span>
            ) : (
              <>
                <button
                  type="button"
                  className="cu-tool"
                  data-testid="chat-new-conversation"
                  onClick={onAddConversation}
                >
                  新对话
                </button>
                {agentList.length > 1 && (
                  <button
                    type="button"
                    className="cu-tool"
                    data-testid="chat-agents-toggle"
                    onClick={onOpenAgents}
                  >
                    智能助理
                  </button>
                )}
              </>
            )}
          </div>
          <button
            type="button"
            className="s2-btn cu-footer-send"
            data-testid="chat-send"
            disabled={inputMsg.trim() === '' || inputMsg.trim() === '/'}
            onClick={trySend}
          >
            发送 ➤
          </button>
        </div>
      </div>
    </div>
  );
}
