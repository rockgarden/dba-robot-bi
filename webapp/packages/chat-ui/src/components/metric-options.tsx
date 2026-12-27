// 推荐指标切换（legacy MetricOptions 平移）：多指标场景下推荐当前查询未含的指标，点击换指标重查。
// legacy 最多展示 5 个（DEFAULT 2/5 截断取 5 上限）。
import { useState } from 'react';
import type { FieldType } from '../types';

export function MetricOptions({
  metrics,
  defaultMetric,
  onSelectMetric,
}: {
  metrics?: FieldType[];
  defaultMetric?: FieldType;
  onSelectMetric: (metric: FieldType) => void;
}) {
  const [currentMetric, setCurrentMetric] = useState<FieldType | undefined>(defaultMetric);
  const options = (metrics || []).slice(0, 5);
  if (options.length === 0) {
    return null;
  }
  return (
    <div className="cu-metric-options" data-testid="chat-metric-options">
      <span className="cu-options-label">相关指标：</span>
      {options.map((metric) => (
        <button
          key={metric.bizName || metric.id}
          type="button"
          data-testid="chat-metric-option"
          className={
            currentMetric && (metric.bizName === currentMetric.bizName || metric.id === currentMetric.id)
              ? 'cu-options-chip cu-options-chip-active'
              : 'cu-options-chip'
          }
          onClick={() => {
            setCurrentMetric(metric);
            onSelectMetric({ ...defaultMetric, ...metric });
          }}
        >
          {metric.name}
        </button>
      ))}
    </div>
  );
}
