// 图表懒容器：React.lazy 拆出 chat-echarts 懒 chunk（echarts 全家在此 chunk 内），
// Table/Text/MetricCard 等同步件不为其付出首屏代价（任务包 §4 懒 chunk 设计）。
import { lazy, Suspense } from 'react';
import type { MsgContentTypeEnum } from '../constants';
import type { ColumnType, MsgDataType } from '../types';
import { Spinner } from './spinner';

const ChartsBundle = lazy(() => import('./msg-charts-bundle'));

export type ChatChartsProps = {
  contentType: MsgContentTypeEnum;
  data: Partial<MsgDataType>;
  question: string;
  chartIndex: number;
  triggerResize?: boolean;
  loading: boolean;
  metricField?: ColumnType;
  forceShowTable: boolean;
  onSelectDateAggregation?: (unit: number) => void;
};

export function ChatChartsLazy(props: ChatChartsProps) {
  return (
    <Suspense fallback={<div className="cu-chart-loading" data-testid="chat-charts-loading"><Spinner /></div>}>
      <ChartsBundle {...props} />
    </Suspense>
  );
}
