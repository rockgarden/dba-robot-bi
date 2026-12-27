// 执行结果（P6-1 骨架）：加载态/错误提示/流式文本摘要/最小表格回显。
// 图表全家（Bar/Pie/MetricCard/MetricTrend/WebPage/NoPermission）与列格式化属 P6-2；
// 此处 queryColumns/queryResults 仅以纯文本最小表呈现，作为 P6-2 渲染器替换位。
import type { MsgDataType } from '../types';
import { hasDataResponse } from '../chat-logic';
import { Spinner } from './spinner';

export function ExecuteItem({
  executeLoading,
  executeTip,
  executeErrorMsg,
  data,
  interpretStreaming,
}: {
  executeLoading: boolean;
  executeTip: string;
  executeErrorMsg: string;
  data: Partial<MsgDataType> | undefined;
  interpretStreaming: boolean;
}) {
  if (executeLoading) {
    return (
      <div className="cu-execute" role="status">
        <Spinner /> <span>查询中…</span>
      </div>
    );
  }
  const hasData = hasDataResponse(data);
  if (!executeTip && !hasData && !data?.textSummary) {
    return null;
  }
  return (
    <div className="cu-execute" data-testid="chat-execute-item">
      {executeTip && (
        <div className="cu-execute-tip" role="alert">
          {executeTip}
        </div>
      )}
      {executeErrorMsg && <div className="cu-execute-error">{executeErrorMsg}</div>}
      {interpretStreaming && (
        <div className="cu-execute-streaming">
          <Spinner /> <span>解读生成中…</span>
        </div>
      )}
      {data?.interpretWarning && (
        <div className="cu-execute-warning" role="status">
          {data.interpretWarning}
        </div>
      )}
      {hasData && data?.queryColumns && (
        <table className="cu-table" data-testid="chat-min-table">
          <thead>
            <tr>
              {data.queryColumns.map((column) => (
                <th key={column.bizName || column.nameEn}>{column.name || column.nameEn}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(data.queryResults ?? []).map((row, rowIndex) => (
              <tr key={rowIndex}>
                {data.queryColumns?.map((column) => {
                  const value = row[column.nameEn];
                  return (
                    <td key={column.bizName || column.nameEn}>
                      {value == null ? '-' : String(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data?.textSummary && <div className="cu-execute-summary">{data.textSummary}</div>}
    </div>
  );
}
