// Tools 工具行（legacy Tools 平移）：点赞/点踩（updateQAFeedback 5/1/0）、重试、导出数据、导出图片（ChartItemContext.call）。
// iconfont 不可移植，按钮为纯符号(用户指定)；语义经 title/aria-label 保留，testid 不变。
// 排列顺序（用户指定）：准确、纠偏、重试、导出数据、导出图片。
import { useContext, useState } from 'react';
import { ChartItemContext } from '../chat-item-context';

export function Tools({
  questionId,
  scoreValue,
  isParserError,
  chartIndex,
  hasChart,
  onScoreChange,
  onExportData,
  onReExecute,
}: {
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
        title="准确"
        aria-label="准确"
        onClick={() => toggleScore(5)}
      >
        👍
      </button>
      <button
        type="button"
        data-testid="chat-tool-dislike"
        className={score === 1 ? 'cu-tool-btn cu-tool-btn-active' : 'cu-tool-btn'}
        disabled={feedbackLoading}
        title="纠偏"
        aria-label="纠偏"
        onClick={() => toggleScore(1)}
      >
        👎
      </button>
      {/* 重试对齐 mockup cpTools:每张回答卡都提供,点击将原问题重新发送(会话末尾追加新回答) */}
      <button
        type="button"
        data-testid="chat-tool-retry"
        className="cu-tool-btn"
        title="重试"
        aria-label="重试"
        onClick={() => onReExecute(questionId)}
      >
        ↻
      </button>
      {!isParserError && (
        <button
          type="button"
          data-testid="chat-tool-export"
          className="cu-tool-btn"
          title="导出数据"
          aria-label="导出数据"
          onClick={onExportData}
        >
          ⬇
        </button>
      )}
      {hasChart && !isParserError && (
        <button
          type="button"
          data-testid="chat-tool-export-image"
          className="cu-tool-btn"
          title="导出图片"
          aria-label="导出图片"
          onClick={() => chartContext.call('downloadChartAsImage', { chartIndex })}
        >
          🖼
        </button>
      )}
    </div>
  );
}
