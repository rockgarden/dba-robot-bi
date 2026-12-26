import { zhCN, type MessageKey } from './zh-CN';

export type { MessageKey };

/** 取文案；params 支持 {name} 占位插值（P2-1 起列表页计数徽标等需要）。 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const text = zhCN[key];
  if (!params) {
    return text;
  }
  return text.replace(/\{(\w+)\}/g, (raw, name: string) =>
    name in params ? String(params[name]) : raw,
  );
}
