// 语义建模·主题域目录 API(切片 p4a-1;契约证据:headless/server/rest/DomainController.java
// 基路径 /api/semantic/domain、TermController.java /api/semantic/term、
// DataSetController.java /api/semantic/dataSet;DomainReq/DomainUpdateReq(extends DomainReq+id)、
// TermReq{name,domainId,description,alias[],relatedMetrics[],relateDimensions[]}(UI 消费五键)、
// MetaBatchReq{ids}、DomainResp{parentId,viewers,viewOrgs,admins,adminOrgs,isOpen,hasEditPermission,hasModel})。
// 红线:主题域/数据集/术语真实业务名不进遥测/fixture 断言;后端挂账本切片不改:
// deleteDomain 仅预检模型存在(数据集/术语不级联清理),queryGroup 组授权属模型权限(P4b)。
import { request } from '../../api/client';

// 权限选择器数据源归口至 shared/api/auth-api（消除跨 feature 依赖）。
export type { UserItem, Organization } from '../../shared/api/auth-api';
export { getUserList, getOrganizationTree } from '../../shared/api/auth-api';

/** 主题域行(契约 DomainResp extends SchemaItem+RecordInfo;列表平铺,客户端按 parentId 建树)。 */
export type DomainRow = {
  id?: number;
  name?: string;
  bizName?: string;
  description?: string;
  icon?: string;
  parentId?: number;
  fullPath?: string;
  viewers?: string[];
  viewOrgs?: string[];
  admins?: string[];
  adminOrgs?: string[];
  isOpen?: number;
  hasEditPermission?: boolean;
  hasModel?: boolean;
  datasetCount?: number;
  modelCount?: number;
  metricCount?: number;
  dimensionCount?: number;
  termCount?: number;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
};

/** 主题域列表(GET /api/semantic/domain/getDomainList;平铺返回,树在 domain-logic 构建)。 */
export function getDomainList(): Promise<DomainRow[]> {
  return request<DomainRow[]>('/api/semantic/domain/getDomainList');
}

/** 新建体(POST createDomain;默认四键,选中图标时附带 icon——parentId=0 顶层,后端置 createdBy/createdAt)。 */
export type DomainCreateBody = {
  name: string;
  bizName: string;
  description: string;
  parentId: number;
  icon?: string;
};

/** 新建主题域(POST /api/semantic/domain/createDomain;返回 DomainResp 含 id)。 */
export function createDomain(body: DomainCreateBody): Promise<DomainRow> {
  return request<DomainRow>('/api/semantic/domain/createDomain', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * 编辑体(POST updateDomain;DomainUpdateReq=DomainReq+id,整对象覆盖——
 * 编辑与权限保存共用,体必须带全权限字段以免覆盖清空,白名单在 domain-logic)。
 */
export type DomainUpdateBody = {
  id?: number;
  name: string;
  bizName: string;
  description: string;
  icon?: string;
  parentId: number;
  isOpen: number;
  viewers: string[];
  viewOrgs: string[];
  admins: string[];
  adminOrgs: string[];
};

/** 编辑主题域(POST /api/semantic/domain/updateDomain;后端 BeanMapper 整对象覆盖)。 */
export function updateDomain(body: DomainUpdateBody): Promise<DomainRow> {
  return request<DomainRow>('/api/semantic/domain/updateDomain', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * 删除主题域(DELETE /api/semantic/domain/deleteDomain/{id};后端仅预检「存在模型拒绝删除」,
 * 数据集/术语不级联清理——确认文案如实告知,后端整改挂账)。
 */
export function deleteDomain(id: number): Promise<boolean> {
  return request<boolean>(`/api/semantic/domain/deleteDomain/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** 术语行(契约 TermResp extends RecordInfo;alias 为逗号分隔来源的数组)。 */
export type TermRow = {
  id?: number;
  domainId?: number;
  name?: string;
  description?: string;
  alias?: string[];
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
};

/** 术语列表(GET /api/semantic/term?domainId&queryKey;queryKey 后端按名称/别名 like)。 */
export function getTermList(domainId: number, queryKey?: string): Promise<TermRow[]> {
  let url = `/api/semantic/term?domainId=${encodeURIComponent(domainId)}`;
  if (queryKey) {
    url += `&queryKey=${encodeURIComponent(queryKey)}`;
  }
  return request<TermRow[]>(url);
}

/** 术语保存体(POST saveOrUpdate 恰五键;relatedMetrics/relateDimensions 旧版 UI 未暴露,不写)。 */
export type TermSaveBody = {
  id?: number;
  domainId: number;
  name: string;
  description: string;
  alias: string[];
};

/** 保存术语(POST /api/semantic/term/saveOrUpdate;后端置 createdBy/updatedBy)。 */
export function saveTerm(body: TermSaveBody): Promise<boolean> {
  return request<boolean>('/api/semantic/term/saveOrUpdate', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 批量删除术语(POST /api/semantic/term/deleteBatch;MetaBatchReq 仅取 ids 键)。 */
export function deleteTerms(ids: number[]): Promise<boolean> {
  return request<boolean>('/api/semantic/term/deleteBatch', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

/**
 * 数据集行(契约 DataSetResp:SchemaItem 基础字段+domainId/alias/queryConfig/dataSetDetail;
 * PUT 启停按旧版语义整对象回传,queryConfig/dataSetDetail 原样透传——后端 DataSetReq 未知键忽略)。
 */
export type DataSetRow = {
  id?: number;
  domainId?: number;
  name?: string;
  bizName?: string;
  alias?: string;
  description?: string;
  status?: number;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
} & Record<string, unknown>;

/** 数据集列表(GET /api/semantic/dataSet/getDataSetList?domainId;勘误:parity #8 旧记 viewInfo 系误标)。 */
export function getDataSetList(domainId: number): Promise<DataSetRow[]> {
  return request<DataSetRow[]>(`/api/semantic/dataSet/getDataSetList?domainId=${encodeURIComponent(domainId)}`);
}

/** 数据集更新(PUT /api/semantic/dataSet;启停=整对象回传+status 切换,后端置 updatedBy/updatedAt)。 */
export function updateDataSet(row: DataSetRow): Promise<boolean> {
  return request<boolean>('/api/semantic/dataSet', { method: 'PUT', body: JSON.stringify(row) });
}

/** 删除数据集(DELETE /api/semantic/dataSet/{viewId})。 */
export function deleteDataSet(viewId: number): Promise<boolean> {
  return request<boolean>(`/api/semantic/dataSet/${encodeURIComponent(viewId)}`, { method: 'DELETE' });
}

// ---- 数据集编辑台(切片 p4a-2;契约:POST/PUT /dataSet 同端点、GET /dataSet/{id} 回填、
// mockDataSetDescription 名带 mock 系历史遗留实为 LLM 生成(摸底 §0-6)——
// legacy createView/updateView 函数名误导,实际就走 POST/PUT dataSet(service.ts:697-708)) ----

/** 关联模型行(GET /api/semantic/model/getAllModelByDomainId?domainId;编辑台只消费 id/name/description)。 */
export type ModelLite = { id?: number; name?: string; description?: string } & Record<string, unknown>;

/** 字段行(dimension/queryDimension 与 metric/queryMetric;编辑台只消费 id/name/bizName/modelId)。 */
export type FieldItem = { id?: number; name?: string; bizName?: string; modelId?: number } & Record<string, unknown>;

/** 数据集详情(GET /api/semantic/dataSet/{id};整行作编辑台保存基线)。 */
export function getDataSetDetail(id: number): Promise<DataSetRow> {
  return request<DataSetRow>(`/api/semantic/dataSet/${encodeURIComponent(id)}`);
}

/** 新建数据集(POST /api/semantic/dataSet;返回 DataSetResp 含 id)。 */
export function createDataSet(body: DataSetRow): Promise<DataSetRow> {
  return request<DataSetRow>('/api/semantic/dataSet', { method: 'POST', body: JSON.stringify(body) });
}

/** AI 智能填充描述(POST /api/semantic/dataSet/mockDataSetDescription;返回生成文本)。 */
export function mockDataSetDescription(body: Record<string, unknown>): Promise<string> {
  return request<string>('/api/semantic/dataSet/mockDataSetDescription', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 域下全部模型(GET /api/semantic/model/getAllModelByDomainId;legacy Detail 同源)。 */
export function getAllModelByDomainId(domainId: number): Promise<ModelLite[]> {
  return request<ModelLite[]>(`/api/semantic/model/getAllModelByDomainId?domainId=${encodeURIComponent(domainId)}`);
}

/** 模型维度列表(POST /api/semantic/dimension/queryDimension;modelId 时 legacy modelId+modelIds 双键,ids 时按 id 批量回填名称)。 */
export function queryDimensionList(modelId?: number, ids?: number[]): Promise<{ list?: FieldItem[] }> {
  return request<{ list?: FieldItem[] }>('/api/semantic/dimension/queryDimension', {
    method: 'POST',
    body: JSON.stringify({
      current: 1,
      pageSize: 999999,
      ...(modelId != null ? { modelId, modelIds: [modelId] } : {}),
      ...(ids && ids.length > 0 ? { ids } : {}),
    }),
  });
}

/** 模型指标列表(POST /api/semantic/metric/queryMetric;参数语义同 queryDimensionList)。 */
export function queryMetricList(modelId?: number, ids?: number[]): Promise<{ list?: FieldItem[] }> {
  return request<{ list?: FieldItem[] }>('/api/semantic/metric/queryMetric', {
    method: 'POST',
    body: JSON.stringify({
      current: 1,
      pageSize: 999999,
      ...(modelId != null ? { modelId, modelIds: [modelId] } : {}),
      ...(ids && ids.length > 0 ? { ids } : {}),
    }),
  });
}
