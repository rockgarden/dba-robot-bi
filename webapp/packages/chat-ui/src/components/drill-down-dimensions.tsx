// 下钻维度（legacy DrillDownDimensions 平移）：默认 5 个、最多 20 个、可展开收起；点击下钻重查。
import { useState } from 'react';
import type { DrillDownDimensionType, FieldType, FilterItemType } from '../types';

const DEFAULT_SIZE = 5;
const MAX_SIZE = 20;

export function DrillDownDimensions({
  dimensions,
  dimensionFilters,
  originDimensions,
  onSelectDimension,
}: {
  dimensions: DrillDownDimensionType[];
  dimensionFilters?: FilterItemType[];
  originDimensions?: FieldType[];
  onSelectDimension: (dimension: DrillDownDimensionType, dimensionFilters: FilterItemType[]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const list = (dimensions || [])
    .filter((dimension) => !(originDimensions || []).some((item) => item.bizName === dimension.bizName))
    .slice(0, expanded ? MAX_SIZE : DEFAULT_SIZE);
  if (list.length === 0) {
    return null;
  }
  return (
    <div className="cu-drill-down" data-testid="chat-drill-down">
      <span className="cu-options-label">下钻：</span>
      {list.map((dimension) => (
        <button
          key={dimension.bizName || dimension.id}
          type="button"
          data-testid="chat-drill-dimension"
          className="cu-options-chip"
          onClick={() => onSelectDimension(dimension, [...(dimensionFilters || [])])}
        >
          {dimension.name}
        </button>
      ))}
      {(dimensions || []).length > DEFAULT_SIZE && (
        <button type="button" className="cu-options-chip cu-options-more" onClick={() => setExpanded((v) => !v)}>
          {expanded ? '收起' : '更多'}
        </button>
      )}
    </div>
  );
}
