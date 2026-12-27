// 文本型结果（legacy Text 平移）：无指标列时按「列名：值」逐行展示；参考资料列（showType==='more'）可展开。
import { useState } from 'react';
import type { ColumnType } from '../types';

function cellText(row: Record<string, unknown>, column: ColumnType) {
  const value = row[column.bizName];
  if (value == null) {
    return '-';
  }
  return String(value);
}

export function MsgText({
  columns,
  referenceColumn,
  dataSource,
}: {
  columns: ColumnType[];
  referenceColumn?: ColumnType;
  dataSource: Record<string, unknown>[];
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="cu-msg-text" data-testid="chat-msg-text">
      {dataSource.map((row, rowIndex) => (
        <div className="cu-msg-text-row" key={rowIndex}>
          {columns
            .filter((column) => column.showType !== 'more')
            .map((column) => (
              <div className="cu-msg-text-cell" key={column.bizName || column.nameEn}>
                <span className="cu-msg-text-label">{column.name || column.nameEn}</span>
                <span className="cu-msg-text-value">{cellText(row, column)}</span>
              </div>
            ))}
        </div>
      ))}
      {referenceColumn && (
        <div className="cu-msg-text-ref">
          <span className="cu-msg-text-label">{referenceColumn.name}</span>
          <span className="cu-msg-text-value">
            {expanded
              ? dataSource.map((row) => cellText(row, referenceColumn)).join('；')
              : `${dataSource.map((row) => cellText(row, referenceColumn)).join('；').slice(0, 60)}…`}
          </span>
          <button type="button" className="cu-msg-text-toggle" onClick={() => setExpanded((v) => !v)}>
            {expanded ? '收起' : '展开更多'}
          </button>
        </div>
      )}
    </div>
  );
}
