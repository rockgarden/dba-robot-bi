// Tools 工具行（legacy Tools 平移）：点赞/点踩（updateQAFeedback 5/1/0）、导出数据、导出图片（ChartItemContext.call）、再试一次。
// iconfont 不可移植，按钮用文字（s2 风格收敛）；评分/导出回调由 chat-item 注入。
// 文案对齐 mockup cpTools「👍 准确 / 👎 纠偏」（走查 P3）。
import { useContext, useState } from 'react';
import { ChartItemContext } from '../chat-item-context';

export function Tools({
  isLastMessage,
  questionId,
  scoreValue,
  isParserError,
  chartIndex,
  hasChart,
  onScoreChange,
  onExportData,
  onReExecute,
}: {
  isLastMessage: boolean;
  questionId: number;
  scoreValue?: number;
  isParserError: boolean;
  chartIndex: number;
  hasChart: boolean;
  onScoreChange: (questionId: number, score: number) => void;
  onExportData: () => void;
  onReExecute: (queryId: number) => void;
}) {
  const [score, setScore] = useState<number | undefined>(scoreValue);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const chartContext = useContext(ChartItemContext);

  const toggleScore = (next: number) => {
    if (feedbackLoading) {
      return;
    }
    const target = score === next ? 0 : next;
    setScore(target);
    setFeedbackLoading(true);
    try {
      onScoreChange(questionId, target);
    } finally {
      setFeedbackLoading(false);
    }
  };

  return (
    <div className="cu-tools" data-testid="chat-tools">
      <button
        type="button"
        data-testid="chat-tool-like"
        className={score === 5 ? 'cu-tool-btn cu-tool-btn-active' : 'cu-tool-btn'}
        disabled={feedbackLoading}
        onClick={() => toggleScore(5)}
      >
        👍 准确
      </button>
      <button
        type="button"
        data-testid="chat-tool-dislike"
        className={score === 1 ? 'cu-tool-btn cu-tool-btn-active' : 'cu-tool-btn'}
        disabled={feedbackLoading}
        onClick={() => toggleScore(1)}
      >
        👎 纠偏
      </button>
      {!isParserError && (
        <button type="button" data-testid="chat-tool-export" className="cu-tool-btn" onClick={onExportData}>
          导出数据
        </button>
      )}
      {hasChart && !isParserError && (
        <button
          type="button"
          data-testid="chat-tool-export-image"
          className="cu-tool-btn"
          onClick={() => chartContext.call('downloadChartAsImage', { chartIndex })}
        >
          导出图片
        </button>
      )}
      {isLastMessage && (
        <button type="button" data-testid="chat-tool-retry" className="cu-tool-btn" onClick={() => onReExecute(questionId)}>
          再试一次
        </button>
      )}
    </div>
  );
}
