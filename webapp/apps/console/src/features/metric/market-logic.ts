// 指标市场纯函数(切片 p5-1;legacy 真源 Metric/Market.tsx+MetricFilter.tsx)。
// 视图切换进 URL search params 替代 legacy localStorage('metricMarketShowType')
// (任务包签字点 3:legacy Switch 注释死形态不迁,URL 承载可深链)。
import type { MetricMarketQuery, MetricRow } from './api';

/** 市场默认分页(legacy defaultPagination pageSize 20)。 */
export const MARKET_PAGE_SIZE = 20;

export type MarketShowFilter = '' | 'onlyShowMe' | 'hasCollect';

export type MarketFilterState = {
  keyword: string;
  sensitiveLevel: number | '';
  domainId: number | '';
  showFilter: MarketShowFilter;
};

/**
 * 市场查询体组装(legacy queryMetricList 逐键等价):
 * isPublish:1 恒在(市场只看已发布);onlyShowMe→createdBy=用户名;hasCollect 布尔透传;
 * domainId 单选→domainIds:[d];type 死参数不迁(Market.tsx:296-304 勘误)。
 */
export function buildMarketQuery(args: {
  page: number;
  pageSize: number;
  filter: MarketFilterState;
  /** 当前用户名(onlyShowMe 时下发;取自 getCurrentUser.name)。 */
  currentUserName?: string;
}): MetricMarketQuery {
  const { page, pageSize, filter, currentUserName } = args;
  return {
    current: page,
    pageSize,
    ...(filter.keyword.trim() ? { key: filter.keyword.trim() } : {}),
    ...(filter.sensitiveLevel === '' ? {} : { sensitiveLevel: filter.sensitiveLevel }),
    ...(filter.domainId === '' ? {} : { domainIds: [filter.domainId] }),
    ...(filter.showFilter === 'onlyShowMe' && currentUserName
      ? { createdBy: currentUserName }
      : {}),
    ...(filter.showFilter === 'hasCollect' ? { hasCollect: true } : {}),
    isPublish: 1,
  };
}

/** 视图 URL search params 键(legacy localStorage 键名废弃,语义同 table|card)。 */
export type MarketView = 'table' | 'card';

export function parseMarketView(raw: string | null): MarketView {
  return raw === 'card' ? 'card' : 'table';
}

/** 卡片视图分页(legacy params.showType→pageSize 100)。 */
export const MARKET_CARD_PAGE_SIZE = 100;

/** 行操作门控(legacy record.hasAdminRes 才渲染编辑/发布下架/删除)。 */
export function hasAdminResOf(row: MetricRow): boolean {
  return Boolean(row.hasAdminRes);
}

/** 批量启停/删除门控(legacy rowSelection:勾选含非 hasAdminRes 行→hasAllPermission=false)。 */
export function hasAllPermissionOf(selectedRows: MetricRow[]): boolean {
  return selectedRows.every((row) => hasAdminResOf(row));
}

/** 批量下载体(legacy downloadMetricQuery:dateInfo BETWEEN+period 大写;市场全功能版)。 */
export function buildMarketDownloadBody(
  ids: number[],
  startDate: string,
  endDate: string,
  period: 'DAY' | 'MONTH',
): {
  metricIds: number[];
  dateInfo: { dateMode: 'BETWEEN'; startDate: string; endDate: string; period: string };
} {
  return {
    metricIds: ids,
    dateInfo: { dateMode: 'BETWEEN', startDate, endDate, period },
  };
}

/** 批量分类保存体(legacy MetricAddClass:ids+classifications)。 */
export function buildClassificationsBody(ids: number[], classificationsText: string): {
  ids: number[];
  classifications: string[];
} {
  return {
    ids,
    classifications: classificationsText
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  };
}
