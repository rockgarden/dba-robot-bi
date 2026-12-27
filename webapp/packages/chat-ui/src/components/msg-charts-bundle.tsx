// 图表懒 bundle（chat-echarts chunk）：echarts 按需引入（core+Bar/Line/Pie+Grid/Tooltip/Legend+Canvas），
// 静态 import 收敛在本文件，manualChunks 归 'chat-echarts'（vite.config）。
// 组件面自 legacy Bar/Pie/PieChart/MetricTrend/MetricTrendChart/MultiMetricsTrendChart 平移：
// 趋势 单行/奇数 chartIndex 走表格、无权限列走 NoPermissionChart、实例 register 进 ChartItemContext（导出图片用）。
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { BarChart as EChartsBar, LineChart as EChartsLine, PieChart as EChartsPie } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import { CHART_COLOR_SCALE, DATE_TYPES, MsgContentTypeEnum } from '../constants';
import { CHART_BLUE_COLOR, formatMetric, getChartLightenColor } from '../utils/format';
import { ChartItemContext } from '../chat-item-context';
import { MsgTable } from './msg-table';
import { NoPermissionChart } from './msg-no-permission';
import type { ChatChartsProps } from './chat-charts-lazy';

echarts.use([EChartsBar, EChartsLine, EChartsPie, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

const CHART_HEIGHT = 360;

function useChartInstance(option: EChartsCoreOption | undefined, chartIndex: number, triggerResize?: boolean) {
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | undefined>(undefined);
  const { register } = useContext(ChartItemContext);
  useEffect(() => {
    if (!elRef.current) {
      return undefined;
    }
    const chart = echarts.init(elRef.current);
    chartRef.current = chart;
    register(chartIndex, chart);
    return () => {
      register(chartIndex, undefined);
      chart.dispose();
      chartRef.current = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- elRef 首挂时初始化，option 更新走下方 setOption
  }, [chartIndex]);
  useEffect(() => {
    if (chartRef.current && option) {
      chartRef.current.setOption(option, true);
    }
  }, [option]);
  useEffect(() => {
    if (triggerResize) {
      chartRef.current?.resize();
    }
  }, [triggerResize]);
  useEffect(() => {
    const onResize = () => chartRef.current?.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return elRef;
}

function tooltipFormatter(params: unknown) {
  const list = Array.isArray(params) ? params : [params];
  return (list as Array<{ name?: string; marker?: string; seriesName?: string; value?: unknown }>)
    .map((item) => `${item.marker || ''}${item.seriesName || item.name}：${formatMetric(Number(item.value ?? 0))}`)
    .join('<br/>');
}

function ChartBox({ option, chartIndex, triggerResize }: { option: EChartsCoreOption; chartIndex: number; triggerResize?: boolean }) {
  const elRef = useChartInstance(option, chartIndex, triggerResize);
  return <div ref={elRef} style={{ height: CHART_HEIGHT }} data-testid="chat-echart" />;
}

// 日期聚合切换（legacy DateOptions 平移）：period 可用档位来自 DATE_TYPES
function DateOptions({ period, unit, onChange }: { period?: string; unit?: number; onChange: (unit: number) => void }) {
  const options = period ? DATE_TYPES[period] : undefined;
  if (!options) {
    return null;
  }
  return (
    <div className="cu-date-options" data-testid="chat-date-options">
      {options.map((item) => (
        <button
          key={item.value}
          type="button"
          className={item.value === unit ? 'cu-options-chip cu-options-chip-active' : 'cu-options-chip'}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function MetricTrendChart({
  data,
  chartIndex,
  triggerResize,
  onSelectDateAggregation,
}: {
  data: NonNullable<ChatChartsProps['data']>;
  chartIndex: number;
  triggerResize?: boolean;
  onSelectDateAggregation?: (unit: number) => void;
}) {
  const { queryColumns, queryResults, chatContext } = data;
  const dateField = (queryColumns || []).find((c) => c.showType === 'DATE' || c.type === 'DATE');
  const metricFields = (queryColumns || []).filter((c) => c.showType === 'NUMBER');
  const [chartType, setChartType] = useState<'line' | 'bar'>('line');
  const rows = queryResults || [];
  const option = useMemo<EChartsCoreOption>(() => ({
    color: [CHART_BLUE_COLOR],
    tooltip: { trigger: 'axis', formatter: tooltipFormatter },
    grid: { left: 60, right: 30, top: 30, bottom: 40, containLabel: true },
    xAxis: { type: 'category', data: rows.map((row) => (dateField ? String(row[dateField.bizName]) : '')) },
    yAxis: { type: 'value' },
    series: metricFields.map((metric) => ({
      name: metric.name,
      type: chartType,
      smooth: chartType === 'line',
      data: rows.map((row) => Number(row[metric.bizName] ?? 0)),
      itemStyle: chartType === 'bar'
        ? { color: CHART_BLUE_COLOR }
        : undefined,
      areaStyle: chartType === 'line'
        ? { color: `rgba(68, 109, 255, 0.06)` }
        : undefined,
    })),
  }), [rows, dateField, metricFields, chartType]);
  return (
    <div className="cu-chart-wrap">
      <div className="cu-chart-tools">
        <DateOptions period={chatContext?.dateInfo?.period} unit={chatContext?.dateInfo?.unit} onChange={onSelectDateAggregation || (() => {})} />
        <div className="cu-date-options">
          <button type="button" className={chartType === 'line' ? 'cu-options-chip cu-options-chip-active' : 'cu-options-chip'} onClick={() => setChartType('line')}>线图</button>
          <button type="button" className={chartType === 'bar' ? 'cu-options-chip cu-options-chip-active' : 'cu-options-chip'} onClick={() => setChartType('bar')}>柱图</button>
        </div>
      </div>
      <ChartBox option={option} chartIndex={chartIndex} triggerResize={triggerResize} />
    </div>
  );
}

function MultiMetricsTrendChart({
  data,
  chartIndex,
  triggerResize,
}: {
  data: NonNullable<ChatChartsProps['data']>;
  chartIndex: number;
  triggerResize?: boolean;
}) {
  const { queryColumns, queryResults } = data;
  const dateField = (queryColumns || []).find((c) => c.showType === 'DATE' || c.type === 'DATE');
  const metricFields = (queryColumns || []).filter((c) => c.showType === 'NUMBER');
  const rows = queryResults || [];
  const option = useMemo<EChartsCoreOption>(() => ({
    color: CHART_COLOR_SCALE,
    legend: { bottom: 0, type: 'scroll' },
    tooltip: { trigger: 'axis', formatter: tooltipFormatter },
    grid: { left: 60, right: 30, top: 30, bottom: 60, containLabel: true },
    xAxis: { type: 'category', data: rows.map((row) => (dateField ? String(row[dateField.bizName]) : '')) },
    yAxis: { type: 'value' },
    series: metricFields.map((metric, index) => ({
      name: metric.name,
      type: 'line',
      smooth: true,
      color: CHART_COLOR_SCALE[index % CHART_COLOR_SCALE.length],
      data: rows.map((row) => Number(row[metric.bizName] ?? 0)),
    })),
  }), [rows, dateField, metricFields]);
  return <ChartBox option={option} chartIndex={chartIndex} triggerResize={triggerResize} />;
}

function BarChartView({
  data,
  chartIndex,
  triggerResize,
}: {
  data: NonNullable<ChatChartsProps['data']>;
  chartIndex: number;
  triggerResize?: boolean;
}) {
  const { queryColumns, queryResults } = data;
  const categoryField = (queryColumns || []).find((c) => c.showType === 'CATEGORY');
  const metricField = (queryColumns || []).find((c) => c.showType === 'NUMBER');
  const rows = queryResults || [];
  const option = useMemo<EChartsCoreOption>(() => ({
    tooltip: { trigger: 'axis', formatter: tooltipFormatter },
    grid: { left: 30, right: 30, top: 30, bottom: 40, containLabel: true },
    xAxis: {
      type: 'category',
      data: rows.map((row) => (categoryField ? String(row[categoryField.bizName]) : '')),
      axisLabel: { rotate: rows.length > 5 ? 45 : 0 },
    },
    yAxis: { type: 'value' },
    series: [{
      name: metricField?.name,
      type: 'bar',
      barMaxWidth: 36,
      data: rows.map((row) => Number(row[metricField?.bizName || ''] ?? 0)),
      itemStyle: {
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: CHART_BLUE_COLOR },
          { offset: 1, color: getChartLightenColor(CHART_BLUE_COLOR) },
        ]),
      },
    }],
  }), [rows, categoryField, metricField]);
  return <ChartBox option={option} chartIndex={chartIndex} triggerResize={triggerResize} />;
}

function PieChartView({
  data,
  chartIndex,
  triggerResize,
}: {
  data: NonNullable<ChatChartsProps['data']>;
  chartIndex: number;
  triggerResize?: boolean;
}) {
  const { queryColumns, queryResults } = data;
  const categoryField = (queryColumns || []).find((c) => c.showType === 'CATEGORY');
  const metricField = (queryColumns || []).find((c) => c.showType === 'NUMBER');
  const [chartType, setChartType] = useState<'pie' | 'bar'>('pie');
  const rows = queryResults || [];
  const option = useMemo<EChartsCoreOption>(() => (chartType === 'pie'
    ? {
        color: CHART_COLOR_SCALE,
        tooltip: { trigger: 'item', formatter: tooltipFormatter },
        legend: { bottom: 0, type: 'scroll' },
        series: [{
          type: 'pie',
          radius: '62%',
          center: ['50%', '45%'],
          data: rows.map((row) => ({
            name: categoryField ? String(row[categoryField.bizName]) : '',
            value: Number(row[metricField?.bizName || ''] ?? 0),
          })),
          label: { formatter: '{b}: {d}%' },
        }],
      }
    : {
        color: CHART_COLOR_SCALE,
        tooltip: { trigger: 'axis', formatter: tooltipFormatter },
        grid: { left: 30, right: 30, top: 30, bottom: 40, containLabel: true },
        xAxis: {
          type: 'category',
          data: rows.map((row) => (categoryField ? String(row[categoryField.bizName]) : '')),
          axisLabel: { rotate: rows.length > 5 ? 45 : 0 },
        },
        yAxis: { type: 'value' },
        series: [{
          name: metricField?.name,
          type: 'bar',
          barMaxWidth: 36,
          data: rows.map((row) => Number(row[metricField?.bizName || ''] ?? 0)),
        }],
      }), [chartType, rows, categoryField, metricField]);
  return (
    <div className="cu-chart-wrap">
      <div className="cu-chart-tools">
        <div className="cu-date-options">
          <button type="button" className={chartType === 'pie' ? 'cu-options-chip cu-options-chip-active' : 'cu-options-chip'} onClick={() => setChartType('pie')}>饼图</button>
          <button type="button" className={chartType === 'bar' ? 'cu-options-chip cu-options-chip-active' : 'cu-options-chip'} onClick={() => setChartType('bar')}>柱图</button>
        </div>
      </div>
      <ChartBox option={option} chartIndex={chartIndex} triggerResize={triggerResize} />
    </div>
  );
}

export default function MsgCharts(props: ChatChartsProps) {
  const { contentType, data, chartIndex, metricField, forceShowTable, triggerResize, onSelectDateAggregation } = props;
  const { queryColumns, queryResults } = data || {};
  if (!queryColumns?.length || !queryResults?.length || forceShowTable) {
    return <MsgTable data={data} />;
  }
  if (metricField?.authorized === false) {
    return <NoPermissionChart />;
  }
  const dateField = queryColumns.find((c) => c.showType === 'DATE' || c.type === 'DATE');
  const metricFields = queryColumns.filter((c) => c.showType === 'NUMBER');
  if (contentType === MsgContentTypeEnum.METRIC_TREND) {
    if (!dateField || metricFields.length === 0 || queryResults.length === 1 || chartIndex % 2 === 1) {
      return <MsgTable data={data} />;
    }
    if (metricFields.length > 1) {
      return <MultiMetricsTrendChart data={data} chartIndex={chartIndex} triggerResize={triggerResize} />;
    }
    return <MetricTrendChart data={data} chartIndex={chartIndex} triggerResize={triggerResize} onSelectDateAggregation={onSelectDateAggregation} />;
  }
  if (contentType === MsgContentTypeEnum.METRIC_BAR) {
    return <BarChartView data={data} chartIndex={chartIndex} triggerResize={triggerResize} />;
  }
  if (contentType === MsgContentTypeEnum.METRIC_PIE) {
    return <PieChartView data={data} chartIndex={chartIndex} triggerResize={triggerResize} />;
  }
  return <MsgTable data={data} />;
}
