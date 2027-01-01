// agent 域内的时间格式化(feature 内自治,不跨 feature 引用——与 llm/database 各自持有一份同实现)。
const pad2 = (n: number) => String(n).padStart(2, '0');

/** 与旧版 dayjs 格式对齐;空值/非法值渲染 '-'. */
export function formatUpdatedAt(value: string | number | null | undefined): string {
  if (value === undefined || value === null || value === '') {
    return '-';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

/** 列表卡片短时间（MM-DD HH:mm）；表格仍使用完整时间。 */
export function formatUpdatedAtShort(value: string | number | null | undefined): string {
  if (value === undefined || value === null || value === '') return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}
