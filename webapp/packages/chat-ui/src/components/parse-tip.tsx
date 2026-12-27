// 解析提示（P6-1 骨架）：加载态/失败文案/候选解析切换 chips。
// 维度/指标/筛选/日期/实体编辑区属 P6-2 明细（FilterSection 随刀补）。
import type { ChatContextType } from '../types';
import { cx } from '../chat-logic';
import { Spinner } from './spinner';

export function ParseTip({
  parseLoading,
  parseTip,
  parseInfoOptions,
  currentParseInfo,
  parseTimeMs,
  onSelectParseInfo,
}: {
  parseLoading: boolean;
  parseTip: string;
  parseInfoOptions: ChatContextType[];
  currentParseInfo: ChatContextType | undefined;
  parseTimeMs: number | undefined;
  onSelectParseInfo: (parseInfo: ChatContextType) => void;
}) {
  if (parseLoading) {
    return (
      <div className="cu-persetip" role="status">
        <Spinner /> <span>解析中…</span>
      </div>
    );
  }
  if (parseTip) {
    return (
      <div className="cu-persetip cu-persetip-error" role="alert">
        {parseTip}
      </div>
    );
  }
  if (parseInfoOptions.length > 1) {
    return (
      <div className="cu-persetip" data-testid="chat-parse-options">
        <div className="cu-persetip-label">
          解析候选（{parseInfoOptions.length}）
          {parseTimeMs != null && <span className="cu-persetip-time">解析 {parseTimeMs}ms</span>}
        </div>
        <div className="cu-persetip-options">
          {parseInfoOptions.map((info) => {
            const active = currentParseInfo?.id === info.id;
            return (
              <button
                type="button"
                key={info.id}
                className={cx('cu-chip', active && 'cu-chip-active')}
                onClick={() => onSelectParseInfo(info)}
              >
                {info.queryMode || `解析 ${info.id}`}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return null;
}
