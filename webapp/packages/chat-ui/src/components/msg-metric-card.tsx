// 指标卡（legacy MetricCard + PeriodCompareItem 平移）：单行单指标大数值 + 关联指标值列表。
// 值 ≥10000 走 getFormattedValue（万/亿缩写），否则 formatMetric（千分位+小数位）。
import type { ColumnType, MsgDataType } from '../types';
import { formatByDataFormatType, formatMetric, getFormattedValue } from '../utils/format';

function formatCardValue(value: unknown, metricColumn: ColumnType) {
  if (value == null) {
    return '-';
  }
  if (metricColumn.dataFormatType) {
    return formatByDataFormatType(+value, metricColumn.dataFormatType, metricColumn.dataFormat);
  }
  const num = +value;
  if (isFinite(num) && Math.abs(num) >= 10000) {
    return getFormattedValue(num);
  }
  return formatMetric(num);
}

export function MsgMetricCard({
  data,
  question,
  loading,
}: {
  data: Partial<MsgDataType>;
  question: string;
  loading: boolean;
}) {
  const { queryColumns, queryResults, aggregateInfo } = data;
  const metricColumns = (queryColumns || []).filter((column) => column.showType === 'NUMBER');
  const metricColumn = metricColumns[0];
  if (!metricColumn || loading) {
    return null;
  }
  const row = (queryResults || [])[0] || {};
  const cardValue = row[metricColumn.bizName];
  // 单指标但含日期维时展示日期（legacy 取首行日期值）
  const dateColumn = (queryColumns || []).find(
    (column) => column.showType === 'DATE' || column.type === 'DATE',
  );
  const compareInfos = (aggregateInfo?.metricInfos || []).filter((item) => item.name !== metricColumn.name);
  return (
    <div className="cu-metric-card" data-testid="chat-metric-card">
      <div className="cu-metric-card-head">
        <span className="cu-metric-card-name">{metricColumn.name}</span>
        {dateColumn && row[dateColumn.bizName] != null && (
          <span className="cu-metric-card-date">{String(row[dateColumn.bizName])}</span>
        )}
      </div>
      <div className="cu-metric-card-value">{formatCardValue(cardValue, metricColumn)}</div>
      {compareInfos.length > 0 && (
        <div className="cu-metric-card-compares" data-testid="chat-metric-card-compares">
          {compareInfos.map((item, index) => (
            <div className="cu-metric-card-compare" key={`${item.name}-${index}`}>
              <span className="cu-metric-card-compare-name">{item.name || item.date}</span>
              <span className="cu-metric-card-compare-value">{getFormattedValue(+item.value)}</span>
            </div>
          ))}
        </div>
      )}
      {question && <div className="cu-metric-card-question">{question}</div>}
    </div>
  );
}
