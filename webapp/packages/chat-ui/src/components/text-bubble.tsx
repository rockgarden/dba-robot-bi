// 文本气泡：chat-sdk Chat/components/Text.tsx + Message.tsx 合并等价移植（零 antd）。
import type { ReactNode } from 'react';
import { cx } from '../chat-logic';
import { BotAvatar, UserAvatar } from './avatar';

export function TextBubble({
  position,
  children,
}: {
  position: 'left' | 'right';
  children: ReactNode;
}) {
  const left = position === 'left';
  return (
    <div className={cx('cu-bubble-row', left ? 'cu-bubble-row-left' : 'cu-bubble-row-right')}>
      {left && <BotAvatar />}
      <div className={cx('cu-bubble', left ? 'cu-bubble-left' : 'cu-bubble-right')}>{children}</div>
      {!left && <UserAvatar />}
    </div>
  );
}

export function TextMessage({ position, data }: { position: 'left' | 'right'; data: string }) {
  return (
    <TextBubble position={position}>
      <div className="cu-text">{data}</div>
    </TextBubble>
  );
}
