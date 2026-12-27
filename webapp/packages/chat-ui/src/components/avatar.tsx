// 头像：legacy iconfont 资产不可移植（任务包 §0.c-6），以「色块+首字」替代。
// 色相经 AGENT_AVATAR_HUES 稳定映射；色值统一走 hsl(var 组合)，不引入 hex（stylelint color-no-hex）。
import { AGENT_AVATAR_HUES } from '../constants';
import { cx } from '../chat-logic';

export function BotAvatar({ className }: { className?: string }) {
  return (
    <span className={cx('cu-avatar', 'cu-avatar-bot', className)} aria-hidden="true">
      助
    </span>
  );
}

export function AgentAvatar({ name, index, className }: { name: string; index: number; className?: string }) {
  const hue = AGENT_AVATAR_HUES[index % AGENT_AVATAR_HUES.length] ?? 212;
  return (
    <span
      className={cx('cu-avatar', className)}
      style={{ backgroundColor: `hsl(${hue} 62% 88%)`, color: `hsl(${hue} 55% 32%)` }}
      aria-hidden="true"
    >
      {name.slice(0, 1) || '问'}
    </span>
  );
}

export function UserAvatar({ className }: { className?: string }) {
  return (
    <span className={cx('cu-avatar', 'cu-avatar-user', className)} aria-hidden="true">
      我
    </span>
  );
}
