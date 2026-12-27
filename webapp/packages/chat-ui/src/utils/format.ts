// 数值/图表格式化（P6-2）：自 chat-sdk utils/utils.ts 高价值子集平移。
// legacy NumericUnit 枚举压缩为字符单位映射；moment 不入（日期列排序用 dayjs）。
import dayjs from 'dayjs';

export const CHART_BLUE_COLOR = '#446dff';
export const CHART_SECONDARY_COLOR = 'rgba(153, 153, 153, 0.3)';

export function formatByDecimalPlaces(value: number | string, decimalPlaces: number) {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  if (isNaN(+value) || decimalPlaces < 0 || decimalPlaces > 100) {
    return value;
  }
  const strValue = (+value).toFixed(decimalPlaces);
  if (!/^-?[0-9.]+$/g.test(strValue)) {
    return number_or_keep(value);
  }
  // toFixed 后去尾零（1.50 → 1.5；10.00 → 10）
  return strValue.replace(/\.?0+$/, '');
}

function number_or_keep(value: number | string) {
  return value;
}

export function formatByThousandSeperator(value: number | string) {
  if (value === null || value === undefined) {
    return value;
  }
  if (isNaN(+value)) {
    return value;
  }
  const partValues = value.toString().split('.');
  partValues[0] = (partValues[0] ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return partValues.join('.');
}

export function formatMetric(value: number | string) {
  return formatByThousandSeperator(formatByDecimalPlaces(value, 4));
}

export function formatNumberWithCN(num: number) {
  if (isNaN(num)) {
    return '-';
  }
  if (Math.abs(+num) >= 10000) {
    return (num / 1e4).toFixed(1) + '万';
  }
  return formatByThousandSeperator(formatByDecimalPlaces(num, 2));
}

export function getFormattedValue(value: number | string, remainZero?: boolean) {
  if (remainZero && (value === undefined || +value === 0)) {
    return 0;
  }
  if (value === undefined) {
    return '-';
  }
  if (!isFinite(+value)) {
    return value;
  }
  const abs = Math.abs(+value);
  const unit = abs >= 1e8 ? '亿' : abs >= 1e4 ? '万' : '';
  let formattedValue: number | string = unit ? +value / (unit === '亿' ? 1e8 : 1e4) : +value;
  formattedValue = formatByDecimalPlaces(formattedValue, unit === '亿' ? 2 : abs < 1 ? 3 : 1);
  formattedValue = formatByThousandSeperator(formattedValue);
  if (isNaN(+formattedValue) || +formattedValue === 0) {
    return '-';
  }
  return `${formattedValue}${unit}`;
}

export function formatByDataFormatType(
  value: number | string,
  type: string,
  dataFormat: { decimalPlaces?: number; needMultiply100?: boolean } = {},
) {
  return `${formatByDecimalPlaces(
    dataFormat?.needMultiply100 ? +value * 100 : value,
    dataFormat?.decimalPlaces || 2,
  )}${type === 'percent' ? '%' : ''}`;
}

// hex 或 rgb(a) 提亮（柱图渐变第二色，legacy getChartLightenColor +80）
export function getChartLightenColor(col: string) {
  const nums = col.includes('rgb')
    ? (col.match(/\d+/g) || []).map(Number)
    : (() => {
        const hex = col.replace('#', '');
        const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
        return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
      })();
  const [r = 0, g = 0, b = 0, a] = nums;
  return `rgba(${r + 80},${g + 80},${b + 80}${a ? `,${a}` : ''})`;
}

export function formatDateColumn(a: string, b: string) {
  // 日期列排序比较（legacy moment diff 的 dayjs 等价）
  const da = dayjsOrNull(a);
  const db = dayjsOrNull(b);
  if (!da || !db) {
    return 0;
  }
  return da.valueOf() - db.valueOf();
}

function dayjsOrNull(v: string) {
  const d = dayjs(v);
  return d.isValid() ? d : null;
}
