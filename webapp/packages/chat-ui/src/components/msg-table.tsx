// 表格渲染（legacy Table 平移，antd Table → 手写 cu-* 表格）：
// 列格式化（dataFormatType/percent/千分位）、无权限列 ApplyAuth、日期列排序（moment→dayjs formatDateColumn）、
// 行数 ≤10 无分页、>10 简易分页（legacy antd pageSize 10 同源）。
import { useMemo, useState } from 'react';
import type { ColumnType, MsgDataType } from '../types';
import { formatDateColumn, formatByDataFormatType, formatMetric } from '../utils/format';
import { ApplyAuth } from './apply-auth';
import { Spinner } from './spinner';

const PAGE_SIZE = 10;

function renderCellValue(row: Record<string, unknown>, column: ColumnType) {
  if (column.authorized === false) {
    return <ApplyAuth />;
  }
  const value = row[column.bizName];
  if (value == null) {
    return '-';
  }
  if (column.dataFormatType) {
    return formatByDataFormatType(+value, column.dataFormatType, column.dataFormat);
  }
  if (column.showType === 'NUMBER' || column.type === 'NUMBER') {
    return formatMetric(+value);
  }
  return String(value);
}

export function MsgTable({ data, loading }: { data: Partial<MsgDataType>; loading?: boolean }) {
  const { queryColumns, queryResults } = data;
  const [sort, setSort] = useState<{ bizName: string; order: 1 | -1 } | null>(null);
  const [page, setPage] = useState(1);

  const columns = queryColumns || [];
  const rows = queryResults || [];

  const sortedRows = useMemo(() => {
    if (!sort) {
      return rows;
    }
    const column = columns.find((item) => item.bizName === sort.bizName);
    const target = [...rows];
    target.sort((a, b) => (column?.type === 'DATE' || column?.showType === 'DATE'
      ? formatDateColumn(String(a[sort.bizName]), String(b[sort.bizName]))
      : Number(a[sort.bizName]) - Number(b[sort.bizName])) * sort.order);
    return target;
  }, [rows, columns, sort]);

  if (loading) {
    return <div className="cu-table-loading"><Spinner /></div>;
  }
  const pageCount = Math.ceil(rows.length / PAGE_SIZE);
  const pagedRows = pageCount > 1 ? sortedRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : sortedRows;
  const toggleSort = (column: ColumnType) => {
    const order = sort?.bizName === column.bizName && sort.order === 1 ? -1 : 1;
    setSort({ bizName: column.bizName, order });
    setPage(1);
  };

  return (
    <div className="cu-msg-table" data-testid="chat-msg-table">
      <table className="cu-table">
        <thead>
          <tr>
            {columns.map((column) => {
              const sortable = column.type === 'DATE' || column.showType === 'DATE';
              const active = sort?.bizName === column.bizName;
              return (
                <th
                  key={column.bizName || column.nameEn}
                  className={sortable ? 'cu-table-sortable' : undefined}
                  onClick={sortable ? () => toggleSort(column) : undefined}
                >
                  {column.name || column.nameEn}
                  {sortable && (
                    <span className={active ? 'cu-table-sort-active' : undefined}>
                      {active && sort?.order === -1 ? ' ↓' : ' ↑'}
                    </span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {pagedRows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {columns.map((column) => (
                <td key={column.bizName || column.nameEn}>
                  {renderCellValue(row, column)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {pageCount > 1 && (
        <div className="cu-table-pager" data-testid="chat-table-pager">
          <button type="button" className="cu-pager-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
          <span>{page} / {pageCount}</span>
          <button type="button" className="cu-pager-btn" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>下一页</button>
        </div>
      )}
    </div>
  );
}
