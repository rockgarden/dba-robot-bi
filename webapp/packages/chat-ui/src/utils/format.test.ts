// format.ts 单测（P6-2）：七函数语义对照 legacy chat-sdk utils 平移口径。
import { describe, expect, it } from 'vitest';
import {
  formatByDataFormatType,
  formatByDecimalPlaces,
  formatByThousandSeperator,
  formatMetric,
  formatNumberWithCN,
  formatDateColumn,
  getChartLightenColor,
  getFormattedValue,
} from './format';

describe('formatByDecimalPlaces', () => {
  it('空值归 0；非数字/越界小数位原值返回；toFixed 后去尾零', () => {
    expect(formatByDecimalPlaces(null as unknown as number, 2)).toBe(0);
    expect(formatByDecimalPlaces('' as unknown as number, 2)).toBe(0);
    expect(formatByDecimalPlaces('abc', 2)).toBe('abc');
    expect(formatByDecimalPlaces(1.5, -1)).toBe(1.5);
    expect(formatByDecimalPlaces(1.5, 4)).toBe('1.5');
    expect(formatByDecimalPlaces(10.0, 4)).toBe('10');
    expect(formatByDecimalPlaces(1.23456, 2)).toBe('1.23');
  });
});

describe('formatByThousandSeperator', () => {
  it('整数部分千分位；非数字原值', () => {
    expect(formatByThousandSeperator(1234567.89)).toBe('1,234,567.89');
    expect(formatByThousandSeperator(-1234)).toBe('-1,234');
    expect(formatByThousandSeperator('abc')).toBe('abc');
    expect(formatByThousandSeperator(null as unknown as number)).toBe(null);
  });
});

describe('formatMetric', () => {
  it('千分位 + 4 位小数去尾零', () => {
    expect(formatMetric(1234.56789)).toBe('1,234.5679');
    expect(formatMetric(100)).toBe('100');
  });
});

describe('formatNumberWithCN', () => {
  it('≥1e4 折万；NaN 返回 -', () => {
    expect(formatNumberWithCN(12345)).toBe('1.2万');
    expect(formatNumberWithCN(999)).toBe('999');
    expect(formatNumberWithCN(NaN)).toBe('-');
  });
});

describe('getFormattedValue', () => {
  it('亿/万缩写与 -,0 边界', () => {
    expect(getFormattedValue(1.2e8)).toBe('1.2亿');
    expect(getFormattedValue(12345)).toBe('1.2万');
    expect(getFormattedValue(undefined as unknown as number)).toBe('-');
    expect(getFormattedValue(0)).toBe('-');
    expect(getFormattedValue(0, true)).toBe(0);
    expect(getFormattedValue(0.5)).toBe('0.5');
  });
});

describe('formatByDataFormatType', () => {
  it('percent + needMultiply100 拼百分号', () => {
    // legacy 语义：toFixed 去尾零（12.30 → 12.3），不保留声明位数
    expect(formatByDataFormatType(0.123, 'percent', { needMultiply100: true, decimalPlaces: 2 })).toBe('12.3%');
    expect(formatByDataFormatType(3.1, '', { decimalPlaces: 1 })).toBe('3.1');
  });
});

describe('getChartLightenColor', () => {
  it('hex 提亮 +80；rgb 原样解析；与 legacy 一致不夹取 255（浏览器解析时截断）', () => {
    expect(getChartLightenColor('#446dff')).toBe('rgba(148,189,335)');
    expect(getChartLightenColor('rgb(68, 109, 255)')).toBe('rgba(148,189,335)');
  });
});

describe('formatDateColumn', () => {
  it('日期差值排序；非日期稳定 0', () => {
    expect(formatDateColumn('2024-01-02', '2024-01-03')).toBeLessThan(0);
    expect(formatDateColumn('2024-01-03', '2024-01-02')).toBeGreaterThan(0);
    expect(formatDateColumn('abc', 'def')).toBe(0);
  });
});
