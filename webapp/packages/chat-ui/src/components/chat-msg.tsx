// ChatMsg 分发器（P6-2）：queryMode/列形态 → 内容形态决策链 + 渲染器分发。
// 决策链自 chat-sdk ChatMsg/index.tsx getMsgContentType 平移；moment→dayjs、antd→cu-* 手写。
// 下钻/换指标/日期聚合重查经 queryData（chatContext 展开合并）。
import { useContext, useEffect, useMemo, useState } from 'react';
import { MsgContentTypeEnum } from '../constants';
import { isMobileUA, splitRenderColumns } from '../chat-logic';
import { queryData } from '../service';
import type { ColumnType, DrillDownDimensionType, FieldType, FilterItemType, MsgDataType } from '../types';
import { MsgTable } from './msg-table';
import { MsgText } from './msg-text';
import { MsgMetricCard } from './msg-metric-card';
import { MsgMarkDownLazy } from './msg-markdown-lazy';
import { ChatChartsLazy } from './chat-charts-lazy';
import { MetricOptions } from './metric-options';
import { DrillDownDimensions } from './drill-down-dimensions';
import { ChartItemContext } from '../chat-item-context';

// UA 判定是渲染期稳定值，模块级算一次（legacy isMobile 同源；SSR 无 navigator 时按桌面）
const IS_MOBILE = isMobileUA(typeof navigator !== 'undefined' ? navigator.userAgent : '');

type Props = {
  queryId?: number;
  question: string;
  data: MsgDataType;
  chartIndex: number;
  triggerResize?: boolean;
  forceShowTable?: boolean;
  isSimpleMode?: boolean;
  onMsgContentTypeChange?: (type: MsgContentTypeEnum) => void;
  onDataUpdate?: (data: MsgDataType) => void;
};

export function ChatMsg({
  queryId,
  question,
  data,
  chartIndex,
  triggerResize,
  forceShowTable = false,
  isSimpleMode,
  onMsgContentTypeChange,
  onDataUpdate,
}: Props) {
  const { queryColumns, queryResults, chatContext, queryMode } = data || {};
  const { dimensionFilters, elementMatches } = chatContext || {};

  // 列状态必须与 props 同步初始化(决策链首帧即终态):此前空数组起步靠 useEffect 异步填充,
  // 首帧判定 TABLE→ExecuteItem 图表/表格包装结构翻转→ChatMsg 重挂载→列又清空→再判 TABLE…
  // 形成 PIE/BAR/TREND 与 TABLE 间 ~30Hz 互转循环(回复区闪烁),根因即首帧非确定判定。
  const [columnSplit, setColumnSplit] = useState(() => splitRenderColumns(queryColumns));
  const [dataSource, setDataSource] = useState<Record<string, unknown>[]>(queryResults);
  const columns = columnSplit.columns;
  const referenceColumn = columnSplit.referenceColumn;
  const [loading, setLoading] = useState(false);
  const context = useContext(ChartItemContext);
  void context; // 图表实例注册在 charts bundle 内完成；分发器仅保证 Provider 存在

  // showType==='more' 的列是参考信息列（参考资料），不进常规渲染列
  const updateColumns = (next: ColumnType[]) => {
    setColumnSplit(splitRenderColumns(next));
  };

  useEffect(() => {
    updateColumns(queryColumns);
    setDataSource(queryResults);
  }, [data]);

  const getMsgContentType = (): MsgContentTypeEnum | undefined => {
    const singleData = dataSource.length === 1;
    const dateField = columns.find((item) => item.showType === 'DATE' || item.type === 'DATE');
    const categoryFields = columns.filter((item) => item.showType === 'CATEGORY');
    const metricFields = columns.filter((item) => item.showType === 'NUMBER');
    if (!columns) {
      return undefined;
    }
    if (isSimpleMode) {
      return MsgContentTypeEnum.MARKDOWN;
    }
    const isDslMetricCard =
      queryMode === 'LLM_S2SQL' && singleData && metricFields.length === 1 && columns.length === 1;
    const isMetricCard = (queryMode.includes('METRIC') || isDslMetricCard) && singleData;
    const isText = !queryColumns?.length;
    if (isText) {
      return MsgContentTypeEnum.TEXT;
    }
    if (isMetricCard) {
      return MsgContentTypeEnum.METRIC_CARD;
    }
    const isTable =
      !isText &&
      !isMetricCard &&
      (categoryFields.length > 1 ||
        queryMode === 'TAG_DETAIL' ||
        queryMode === 'ENTITY_DIMENSION' ||
        dataSource?.length === 1 ||
        (categoryFields.length === 1 && metricFields.length === 0));
    if (isTable) {
      return MsgContentTypeEnum.TABLE;
    }
    // 趋势：有日期列+有指标+类目≤1+非多指标带类目+日期值不全同
    const firstRow = dataSource[0];
    const isMetricTrend =
      dateField &&
      metricFields.length > 0 &&
      categoryFields.length <= 1 &&
      !(metricFields.length > 1 && categoryFields.length > 0) &&
      firstRow !== undefined &&
      dataSource.some((item) => item[dateField.bizName] !== firstRow[dateField.bizName]);
    if (isMetricTrend) {
      return MsgContentTypeEnum.METRIC_TREND;
    }
    // 单指标列（length===1 时 [0] 必存在，metric0 仅作类型收窄）
    const metric0 = metricFields[0];
    // 饼图：类目≥1+单指标+数据量上限(移动 5/桌面 10)+指标值全非负
    const isMetricPie =
      metric0 !== undefined &&
      categoryFields.length > 0 &&
      metricFields.length === 1 &&
      (IS_MOBILE ? dataSource?.length <= 5 : dataSource?.length <= 10) &&
      dataSource.every((item) => Number(item[metric0.bizName]) >= 0);
    if (isMetricPie) {
      return MsgContentTypeEnum.METRIC_PIE;
    }
    // 柱图：类目≥1+单指标+数据量上限(移动 5/桌面 50)+指标值全有限
    const isMetricBar =
      metric0 !== undefined &&
      categoryFields.length > 0 &&
      metricFields.length === 1 &&
      (IS_MOBILE ? dataSource?.length <= 5 : dataSource?.length <= 50) &&
      dataSource.every((item) => isFinite(Number(item[metric0.bizName])));
    if (isMetricBar) {
      return MsgContentTypeEnum.METRIC_BAR;
    }
    return MsgContentTypeEnum.TABLE;
  };

  // 决策链只算"自然形态"(不读 forceShowTable):图表↔表格切换时自然形态恒定,
  // 上报值因此稳定——ExecuteItem 的 cu-viz 包装/切换按钮与父层 hasChart 都以它门控,
  // 不会因切到表格而整体卸载(此前切表格后按钮消失无法切回,根因即上报值翻转为 TABLE)。
  // 实际渲染形态另由 forceShowTable 决定。
  const naturalContentType = useMemo(
    () => getMsgContentType(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 决策链读 state 多值，同 legacy 依赖 data/columns/isSimpleMode
    [data, columns, isSimpleMode],
  );
  const contentType = forceShowTable ? MsgContentTypeEnum.TABLE : naturalContentType;

  useEffect(() => {
    if (naturalContentType) {
      onMsgContentTypeChange?.(naturalContentType);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅在内容形态变化时上报
  }, [naturalContentType]);

  const metricFields = columns.filter((item) => item.showType === 'NUMBER');

  if (!queryColumns || !queryResults || !columns) {
    return null;
  }

  // 重查编排（legacy ChatMsg.onLoadData 平移）：chatContext 展开合并 value，queryData 成功后仅更新列与行
  const onLoadData = async (value: Partial<typeof chatContext> = {}) => {
    if (!chatContext || !queryId || loading) {
      return;
    }
    setLoading(true);
    try {
      const res = await queryData({ ...chatContext, ...value, queryId, parseId: chatContext.id });
      if (res.code === 200 && res.data) {
        setDataSource(res.data.queryResults);
        updateColumns(res.data.queryColumns);
        onDataUpdate?.(res.data);
      }
    } finally {
      setLoading(false);
    }
  };

  const getMsgContent = () => {
    switch (contentType) {
      case MsgContentTypeEnum.TEXT:
        // isText 态 queryColumns 为空,textResult 承载正文;兜底走 MsgText 行列表
        return data.textResult ? (
          <div className="cu-msg-text" data-testid="chat-msg-text">
            {data.textResult}
          </div>
        ) : (
          <MsgText columns={columns} referenceColumn={referenceColumn} dataSource={dataSource} />
        );
      case MsgContentTypeEnum.METRIC_CARD:
        return (
          <MsgMetricCard
            data={{ ...data, queryColumns: columns, queryResults: dataSource }}
            question={question}
            loading={loading}
          />
        );
      case MsgContentTypeEnum.METRIC_TREND:
      case MsgContentTypeEnum.METRIC_BAR:
      case MsgContentTypeEnum.METRIC_PIE:
        return (
          <ChatChartsLazy
            contentType={contentType}
            data={{ ...data, queryColumns: columns, queryResults: dataSource }}
            question={question}
            chartIndex={chartIndex}
            triggerResize={triggerResize}
            loading={loading}
            metricField={metricFields[0]}
            forceShowTable={forceShowTable}
            onSelectDateAggregation={(unit) =>
              onLoadData({ dateInfo: { ...chatContext?.dateInfo, unit } })
            }
          />
        );
      case MsgContentTypeEnum.MARKDOWN:
        return question ? <MsgMarkDownLazy textResult={data.textResult} /> : null;
      default:
        return <MsgTable data={{ ...data, queryColumns: columns, queryResults: dataSource }} loading={loading} />;
    }
  };

  // 图表/表格容器宽度（legacy getMsgStyle 平移）
  const getMsgStyle = (): React.CSSProperties | undefined => {
    if (IS_MOBILE) {
      return { maxWidth: 'calc(100vw - 20px)' };
    }
    if (!queryResults?.length || !queryColumns.length) {
      return undefined;
    }
    if (contentType === MsgContentTypeEnum.METRIC_BAR) {
      const targetWidth = queryResults.length * 150;
      return queryResults.length > 5 ? { width: targetWidth } : { minWidth: `min(${targetWidth}px, 100%)` };
    }
    if (contentType === MsgContentTypeEnum.TABLE) {
      const targetWidth = queryColumns.length * 150;
      return queryColumns.length > 5 ? { width: targetWidth } : { minWidth: `min(${targetWidth}px, 100%)` };
    }
    if (contentType === MsgContentTypeEnum.METRIC_TREND || contentType === MsgContentTypeEnum.METRIC_PIE) {
      // legacy 用 calc(100vw-410px) 适配旧全宽布局,现卡片内随容器自适应(宽由 .cu-viz 决定)
      return undefined;
    }
    return undefined;
  };

  const entityId = dimensionFilters?.length ? String(dimensionFilters[0]?.value) : undefined;
  const entityName = (elementMatches as Array<{ element?: { type?: string; name?: string } }>)?.find(
    (item) => item.element?.type === 'ID',
  )?.element?.name;
  const isEntityMode =
    (queryMode === 'TAG_LIST_FILTER' || queryMode === 'METRIC_TAG') &&
    typeof entityId === 'string' &&
    entityName !== undefined;
  const existDrillDownDimension =
    (queryMode.includes('METRIC') || queryMode === 'LLM_S2SQL') &&
    contentType !== MsgContentTypeEnum.TEXT &&
    !isEntityMode;
  // 推荐指标须排除答案已用的指标:聚合列的 bizName 常带别名后缀(与指标 bizName 不等),
  // 仅比 bizName 会漏排,出现"点击重查同一指标、页面毫无反馈"的死芯片——按展示名兜底。
  const recommendMetrics = (chatContext?.metrics || []).filter((metric) =>
    columns.every(
      (queryColumn) =>
        queryColumn.bizName !== metric.bizName && queryColumn.name !== metric.name,
    ),
  );
  const isMultipleMetric =
    (queryMode.includes('METRIC') || queryMode === 'LLM_S2SQL') &&
    recommendMetrics.length > 0 &&
    columns.filter((column) => column.showType === 'NUMBER').length === 1;

  return (
    <div className="cu-chat-msg" style={getMsgStyle()}>
      {dataSource?.length === 0 && contentType !== MsgContentTypeEnum.TEXT && contentType !== MsgContentTypeEnum.MARKDOWN ? (
        <div className="cu-chat-msg-empty">暂无数据</div>
      ) : (
        <div>
          {getMsgContent()}
          {(isMultipleMetric || existDrillDownDimension) && !isSimpleMode && (
            <div className="cu-chat-msg-tools">
              {isMultipleMetric && (
                <MetricOptions
                  metrics={recommendMetrics}
                  defaultMetric={chatContext?.metrics?.[0]}
                  onSelectMetric={(metric) => onLoadData({ metrics: [metric] })}
                />
              )}
              {existDrillDownDimension && (
                <DrillDownDimensions
                  dimensions={(data?.recommendedDimensions || []) as DrillDownDimensionType[]}
                  dimensionFilters={dimensionFilters as FilterItemType[]}
                  originDimensions={chatContext?.dimensions}
                  onSelectDimension={(dimension, filters) =>
                    onLoadData({
                      dimensions: [...(chatContext?.dimensions || []), dimension as unknown as FieldType],
                      dimensionFilters: filters,
                    })
                  }
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
