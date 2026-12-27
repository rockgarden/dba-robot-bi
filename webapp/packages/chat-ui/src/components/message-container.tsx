// 消息容器：chat-sdk Chat/MessageContainer 等价移植（memo 用 deepEqual 替代 lodash）。
import { memo, useCallback, useEffect, useState } from 'react';
import type { AgentType, MessageItem, MsgDataType } from '../types';
import { MessageTypeEnum } from '../types';
import { cx, deepEqual, isMobileUA } from '../chat-logic';
import { TextMessage } from './text-bubble';
import { AgentTip } from './agent-tip';
import { ChatItem } from '../chat-item';

const MOBILE = isMobileUA(window.navigator.userAgent);

type Props = {
  chatId: number | undefined;
  messageList: MessageItem[];
  historyVisible: boolean;
  currentAgent?: AgentType;
  chatVisible?: boolean;
  isDeveloper?: boolean;
  isSimpleMode?: boolean;
  isDebugMode?: boolean;
  onMsgDataLoaded: (
    data: MsgDataType,
    questionId: string | number,
    question: string,
    valid: boolean,
    isRefresh?: boolean,
  ) => void;
  onSendMsg: (value: string) => void;
};

function MessageContainerInner({
  chatId,
  messageList,
  historyVisible,
  currentAgent,
  chatVisible,
  isDeveloper,
  isSimpleMode,
  isDebugMode,
  onMsgDataLoaded,
  onSendMsg,
}: Props) {
  const [triggerResize, setTriggerResize] = useState(false);
  const onResize = useCallback(() => {
    setTriggerResize(true);
    setTimeout(() => {
      setTriggerResize(false);
    }, 0);
  }, []);

  useEffect(() => {
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, [onResize]);

  useEffect(() => {
    onResize();
  }, [historyVisible, chatVisible, onResize]);

  return (
    <div id="messageContainer" className={cx('cu-messages', MOBILE && 'cu-messages-mobile')}>
      <div className="cu-messages-list">
        {messageList.map((msgItem: MessageItem, index: number) => {
          const {
            id: msgId,
            questionId,
            modelId,
            agentId,
            type,
            msg,
            msgValue,
            score,
            identityMsg,
            parseInfos,
            parseTimeCost,
            msgData,
            filters,
          } = msgItem;
          return (
            <div key={msgId} id={`${msgId}`} className="cu-message">
              {type === MessageTypeEnum.TEXT && (
                <TextMessage position="left" data={msg} />
              )}
              {type === MessageTypeEnum.AGENT_LIST && (
                <AgentTip
                  agentName={currentAgent?.name ?? msg}
                  description={currentAgent?.description ?? ''}
                  examples={currentAgent?.examples ?? []}
                  onSendMsg={onSendMsg}
                />
              )}
              {type === MessageTypeEnum.QUESTION && (
                <>
                  <TextMessage position="right" data={msg} />
                  {identityMsg && <TextMessage position="left" data={identityMsg} />}
                  <ChatItem
                    questionId={questionId}
                    currentAgent={currentAgent}
                    isSimpleMode={isSimpleMode}
                    isDebugMode={isDebugMode}
                    msg={msgValue || msg || ''}
                    parseInfos={parseInfos}
                    parseTimeCostValue={parseTimeCost}
                    msgData={msgData}
                    conversationId={chatId}
                    modelId={modelId}
                    agentId={agentId}
                    score={score}
                    filter={filters}
                    triggerResize={triggerResize}
                    isDeveloper={isDeveloper}
                    onMsgDataLoaded={(data: MsgDataType, valid: boolean, isRefresh) => {
                      onMsgDataLoaded(data, msgId, msgValue || msg || '', valid, isRefresh);
                    }}
                    onSendMsg={onSendMsg}
                    isLastMessage={index === messageList.length - 1}
                  />
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function areEqual(prev: Props, next: Props): boolean {
  return (
    prev.chatId === next.chatId &&
    deepEqual(prev.messageList, next.messageList) &&
    prev.historyVisible === next.historyVisible &&
    prev.currentAgent === next.currentAgent &&
    prev.chatVisible === next.chatVisible &&
    prev.isSimpleMode === next.isSimpleMode &&
    prev.isDebugMode === next.isDebugMode &&
    prev.isDeveloper === next.isDeveloper
  );
}

export const MessageContainer = memo(MessageContainerInner, areEqual);
