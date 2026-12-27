// 图表实例注册上下文（legacy ChatItem:71 ChartItemContext 平移）：
// 图表 bundle 把 echarts 实例 register 进来，Tools 的「导出图片」经 call('downloadChartAsImage') 取实例导出。
// echarts 类型用 type-only 导入（编译期擦除，不把 echarts 拉进主 chunk）。
import { createContext } from 'react';
import type { ECharts } from 'echarts/core';

export type ChartRegistry = {
  register: (chartIndex: number, chart: ECharts | undefined) => void;
  call: (type: string, param?: { chartIndex?: number }) => void;
};

export const ChartItemContext = createContext<ChartRegistry>({
  register: () => {},
  call: () => {},
});
