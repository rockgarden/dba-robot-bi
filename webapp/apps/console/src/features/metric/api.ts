// 语义建模·指标 API(切片 p4b-2;契约证据:headless/server/rest/MetricController.java,
// 基路径 /api/semantic/metric;批量下载走 /api/semantic/query/downloadBatch/metric blob)。
// 红线:指标真实业务名不进遥测/fixture 断言;mockMetricAlias/mockMetricDescription 是真 LLM
// 能力(MetricController),真机验收只验按钮在场不真点。
import { getToken } from '../../app/auth';
import { request } from '../../api/client';

/** 指标行(契约 MetricResp;编辑回填以整行为基线 spread 防覆盖 ext/relateDimension)。 */
export type MetricRow = {
  id?: number;
  name?: string;
  bizName?: string;
  description?: string;
  sensitiveLevel?: number;
  isTag?: number;
  isPublish?: number;
  status?: number;
  alias?: string;
  classifications?: string[];
  modelId?: number;
  domainId?: number;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
  metricDefineType?: MetricDefineType;
  metricDefineByMeasureParams?: MeasureDefineParams;
  metricDefineByMetricParams?: MetricDefineParams;
  metricDefineByFieldParams?: FieldDefineParams;
  dataFormatType?: string;
  dataFormat?: DataFormat;
  relateDimension?: RelateDimension;
} & Record<string, unknown>;

/** 指标定义类型(legacy METRIC_DEFINE_TYPE 三选)。 */
export type MetricDefineType = 'MEASURE' | 'METRIC' | 'FIELD';

export type DataFormat = {
  decimalPlaces?: number;
  needMultiply100?: boolean;
} & Record<string, unknown>;

export type RelateDimension = {
  drillDownDimensions?: DrillDownDimensionItem[];
} & Record<string, unknown>;

export type DrillDownDimensionItem = {
  dimensionId: number;
  inheritedFromModel?: boolean;
  necessary?: boolean;
} & Record<string, unknown>;

/** 度量定义参数组(legacy IMeasureTypeParams:清单勾选+constraint+表达式)。 */
export type MeasureDefineParams = {
  expr?: string;
  measures?: MeasureItem[];
} & Record<string, unknown>;

export type MeasureItem = {
  bizName?: string;
  name?: string;
  constraint?: string;
  agg?: string;
  datasourceId?: number;
} & Record<string, unknown>;

/** 指标衍生参数组(legacy IMetricTypeParams)。 */
export type MetricDefineParams = {
  expr?: string;
  metrics?: MetricDefineParamsItem[];
} & Record<string, unknown>;

export type MetricDefineParamsItem = {
  id?: number;
  name?: string;
  bizName?: string;
} & Record<string, unknown>;

/** 字段定义参数组(legacy IFieldTypeParams)。 */
export type FieldDefineParams = {
  expr?: string;
  fields?: FieldDefineParamsItem[];
} & Record<string, unknown>;

export type FieldDefineParamsItem = {
  fieldName: string;
  /** 勾选产物恰 {fieldName} 一键(legacy MetricFieldFormTable);dataType 仅清单展示消费。 */
  dataType?: string;
} & Record<string, unknown>;

/** 服务端分页响应(legacy {list,pageSize,pageNum,total})。 */
export type MetricPageResp = {
  list?: MetricRow[];
  pageSize?: number;
  pageNum?: number;
  total?: number;
} & Record<string, unknown>;

/** 指标列表(POST /metric/queryMetric;服务端分页+key/敏感度筛选,modelIds 收窄单模型)。 */
export function queryMetricPage(body: {
  current: number;
  pageSize: number;
  key?: string;
  sensitiveLevel?: number;
  modelIds: number[];
}): Promise<MetricPageResp> {
  return request<MetricPageResp>('/api/semantic/metric/queryMetric', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 指标详情(GET /metric/getMetric/{id};编辑整页 hydrate 基线)。 */
export function getMetric(id: number): Promise<MetricRow> {
  return request<MetricRow>(`/api/semantic/metric/getMetric/${encodeURIComponent(id)}`);
}

/** 指标保存体(结构由 metric-form-logic.buildMetricSaveBody 恰键构建)。 */
export type MetricSaveBody = Record<string, unknown>;

/** 新建指标(POST /metric/createMetric;返回详情行——新建 id 由 data.id 带出)。 */
export function createMetric(body: MetricSaveBody): Promise<MetricRow> {
  return request<MetricRow>('/api/semantic/metric/createMetric', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 更新指标(POST /metric/updateMetric;legacy 即 POST 非 PUT)。 */
export function updateMetric(body: MetricSaveBody): Promise<MetricRow> {
  return request<MetricRow>('/api/semantic/metric/updateMetric', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 删除指标(DELETE /metric/deleteMetric/{id};行内两步)。 */
export function deleteMetric(id: number): Promise<boolean> {
  return request<boolean>(`/api/semantic/metric/deleteMetric/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** 指标启停(单/批同端点 POST /metric/batchUpdateStatus {ids,status})。 */
export function batchUpdateMetricStatus(ids: number[], status: number): Promise<boolean> {
  return request<boolean>('/api/semantic/metric/batchUpdateStatus', {
    method: 'POST',
    body: JSON.stringify({ ids, status }),
  });
}

/** 批量发布/取消发布(POST /metric/batchPublish|batchUnPublish {ids})。 */
export function batchMetricPublish(ids: number[], publish: boolean): Promise<boolean> {
  return request<boolean>(`/api/semantic/metric/batch${publish ? 'Publish' : 'UnPublish'}`, {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

/** 批量敏感度(POST /metric/batchUpdateSensitiveLevel {ids,sensitiveLevel})。 */
export function batchUpdateMetricSensitiveLevel(
  ids: number[],
  sensitiveLevel: number,
): Promise<boolean> {
  return request<boolean>('/api/semantic/metric/batchUpdateSensitiveLevel', {
    method: 'POST',
    body: JSON.stringify({ ids, sensitiveLevel }),
  });
}

/** 批量下载请求体(legacy dateInfo BETWEEN+period 大写)。 */
export type MetricDownloadBody = {
  metricIds: number[];
  dateInfo: {
    dateMode: 'BETWEEN';
    startDate: string;
    endDate: string;
    period: string;
  };
};

/**
 * 批量指标下载(POST /query/downloadBatch/metric,blob 响应直触浏览器下载;
 * request<T> 封装只吃 JSON 信封,此处独立 fetch 与 client 同 token 双头形态)。
 */
export async function batchDownloadMetric(body: MetricDownloadBody): Promise<void> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const token = getToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('auth', `Bearer ${token}`);
  }
  const response = await fetch('/api/semantic/query/downloadBatch/metric', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'metrics.xlsx';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** AI 别名生成(POST /metric/mockMetricAlias;编辑态,真 LLM)。 */
export function mockMetricAlias(body: Record<string, unknown>): Promise<string> {
  return request<string>('/api/semantic/metric/mockMetricAlias', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** AI 业务口径生成(POST /metric/mockMetricDescription;真 LLM)。 */
export function mockMetricDescription(body: Record<string, unknown>): Promise<string> {
  return request<string>('/api/semantic/metric/mockMetricDescription', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 可衍生指标清单(GET /metric/getMetricsToCreateNewMetric/{modelId};METRIC 子表格勾选源)。 */
export function getMetricsToCreateNewMetric(modelId: number): Promise<MetricRow[]> {
  return request<MetricRow[]>(
    `/api/semantic/metric/getMetricsToCreateNewMetric/${encodeURIComponent(modelId)}`,
  );
}

/** 下钻维度回填(GET /metric/getDrillDownDimension?metricId=;编辑态)。 */
export function getDrillDownDimension(metricId: number): Promise<DrillDownDimensionItem[]> {
  return request<DrillDownDimensionItem[]>(
    `/api/semantic/metric/getDrillDownDimension?metricId=${encodeURIComponent(metricId)}`,
  );
}

// ---------------------------------------------------------------------------
// P5-1 指标市场 + 指标探索(legacy Metric/Market.tsx + Detail.tsx/MetricTrendSection)
// ---------------------------------------------------------------------------

/** 市场查询体(legacy Market.tsx:服务端分页+筛选;isPublish:1 恒在=市场只看已发布)。 */
export type MetricMarketQuery = {
  current: number;
  pageSize: number;
  key?: string;
  sensitiveLevel?: number;
  domainIds?: number[];
  /** onlyShowMe 映射:createdBy=当前用户名(legacy Market.tsx queryMetricList)。 */
  createdBy?: string;
  /** 我收藏的筛选载体(后端生效性真机核验项,任务包 §0.A.7)。 */
  hasCollect?: boolean;
  isPublish: number;
};

/** 市场列表(POST /metric/queryMetric;与 queryMetricPage 同端点不同收窄参数族)。 */
export function queryMetricMarket(body: MetricMarketQuery): Promise<MetricPageResp> {
  return request<MetricPageResp>('/api/semantic/metric/queryMetric', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 分类清单(GET /metric/getMetricClassifications;批量分类模态候选项)。 */
export function getMetricClassifications(): Promise<string[]> {
  return request<string[]>('/api/semantic/metric/getMetricClassifications');
}

/** 批量分类(POST /metric/batchUpdateClassifications {ids,classifications};legacy MetricAddClass)。 */
export function batchUpdateClassifications(ids: number[], classifications: string[]): Promise<boolean> {
  return request<boolean>('/api/semantic/metric/batchUpdateClassifications', {
    method: 'POST',
    body: JSON.stringify({ ids, classifications }),
  });
}

/**
 * 收藏/取消收藏(legacy indicatorStarState:state=true 走 create、false 走 delete,
 * 两端点均 POST {collectId,type};type 恒 'metric',契约 StarType)。
 */
export function setIndicatorStar(id: number, type: string, state: boolean): Promise<boolean> {
  return request<boolean>(
    `/api/semantic/collect/${state ? 'createCollectionIndicators' : 'deleteCollectionIndicators'}`,
    { method: 'POST', body: JSON.stringify({ collectId: id, type }) },
  );
}

/** 结构化筛选条件(legacy TrendFilter 产物 {bizName,value,operator};operator ∈ =/IN/LIKE)。 */
export type StructFilter = {
  bizName: string;
  value: string | string[];
  operator: string;
} & Record<string, unknown>;

/** 探索查询体(legacy service.ts queryStruct 逐键等价;text:'null' 为 legacy 保留键)。 */
export type MetricStructQuery = {
  domainId: number;
  metricIds: number[];
  dimensionIds: number[];
  filters: StructFilter[];
  orders: { column: string; direction: string }[];
  params: unknown[];
  dateInfo: {
    dateMode: 'BETWEEN';
    startDate: string;
    endDate: string;
    dateList: unknown[];
    unit: number;
    groupByDate: boolean;
    period: string;
    text: string;
  };
  limit: number;
  nativeQuery: boolean;
  isTransform: boolean;
} & Record<string, unknown>;

/** 结果列(legacy ISemantic.IMetricTrendColumn:nameEn 行键、dataFormat 决定百分比渲染)。 */
export type StructColumn = {
  name?: string;
  nameEn?: string;
  type?: string;
  /** 真机(H2)展示类型判别:日期列 showType='DATE' 而 type='CHARACTER VARYING'(勘误 §10)。 */
  showType?: string;
  bizName?: string;
  unit?: string;
  dataFormatType?: string;
  dataFormat?: DataFormat;
} & Record<string, unknown>;

/** 探索响应(legacy {resultList,columns,queryAuthorization};queryAuthorization.message=权限提示)。 */
export type MetricStructResp = {
  resultList?: Record<string, unknown>[];
  columns?: StructColumn[];
  queryAuthorization?: { message?: string } & Record<string, unknown>;
} & Record<string, unknown>;

/** 探索查询(POST /api/semantic/query/metric;limit 2000 服务端截断,§4.1 服务端承载)。 */
export function queryMetricStruct(body: MetricStructQuery): Promise<MetricStructResp> {
  return request<MetricStructResp>('/api/semantic/query/metric', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 探索下载(POST /query/download/metric,blob 同 batchDownloadMetric 先例)。 */
export async function downloadMetricStruct(body: MetricStructQuery): Promise<void> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const token = getToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('auth', `Bearer ${token}`);
  }
  const response = await fetch('/api/semantic/query/download/metric', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'metric-detail.xlsx';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** 维度值远程搜索体(legacy TrendFilter loadSiteName;dateInfo 随当前查询区间携带)。 */
export type DimValueQuery = {
  dimensionBizName: string;
  value: string;
  modelId: number;
  limit: number;
  dateInfo?: { dateMode: 'BETWEEN'; startDate: string; endDate: string };
};

/** 维度值候选(POST /dimension/queryDimValue→data.resultList 行按 bizName 取值)。 */
export function queryDimValue(body: DimValueQuery): Promise<{ resultList?: Record<string, unknown>[] }> {
  return request<{ resultList?: Record<string, unknown>[] }>(
    '/api/semantic/dimension/queryDimValue',
    { method: 'POST', body: JSON.stringify(body) },
  );
}
