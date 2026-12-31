// 模型目录与向导纯逻辑(切片 p4b-1;契约证据 legacy ModelCreateForm.tsx 913 行
// inferFieldTypeInfo/getFieldsClassify/handleNext、ModelTable.tsx 客户端过滤、
// SemanticGraph saveRelationConfig。红线:不触 DOM,全可单测)。
import type {
  DomainSchemaRelaItem,
  ModelDetailField,
  ModelRelaRow,
  ModelRow,
  SqlParamItem,
  TableColumn,
  ViewInfoRow,
} from './api';

// StatusEnum(与 P4a-1 domain-logic 勘误一致:1 在线/2 停用/3 删除)。
export const MODEL_STATUS_ONLINE = 1;
export const MODEL_STATUS_OFFLINE = 2;
export const MODEL_STATUS_DELETED = 3;

/** 字段语义类型(legacy EnumDataSourceType 契约值,后端消费原字符串)。 */
export const FIELD_TYPE_CATEGORICAL = 'categorical';
export const FIELD_TYPE_TIME = 'time';
export const FIELD_TYPE_PARTITION_TIME = 'partition_time';
export const FIELD_TYPE_MEASURES = 'measures';
export const FIELD_TYPE_PRIMARY = 'primary';
export const FIELD_TYPE_FOREIGN = 'foreign';

export const AGG_OPTIONS = ['sum', 'max', 'min', 'avg', 'count', 'count_distinct', ''] as const;
export const DATE_FORMATTER_OPTIONS = [
  'yyyy-MM-dd',
  'yyyy-MM-dd HH:mm:ss',
  'yyyy-MM-dd HH:mm',
  'yyyy-MM-dd HH',
  'yyyyMMdd',
  'yyyy-MM',
  'yyyyMM',
  'yyyy',
] as const;

/** 模型列表过滤(legacy ModelTable 同语义:客户端 name includes)。 */
export function filterModels(rows: ModelRow[], keyword: string): ModelRow[] {
  const key = keyword.trim();
  if (!key) {
    return rows;
  }
  return rows.filter((row) => (row.name ?? '').includes(key));
}

/** 状态徽标键(1 online/2 offline/其他原样展示)。 */
export function modelStatusKey(status?: number): 'online' | 'offline' | null {
  if (status === MODEL_STATUS_ONLINE) {
    return 'online';
  }
  if (status === MODEL_STATUS_OFFLINE) {
    return 'offline';
  }
  return null;
}

/** 表格时间列(legacy dayjs 格式等价;空值连字符)。 */
export function formatUpdatedAt(value?: string): string {
  if (!value || value === '-') {
    return '-';
  }
  return value.replace('T', ' ').slice(0, 19);
}

// ---- 字段语义类型推断(legacy ModelCreateForm.inferFieldTypeInfo 1:1 移植)----

const NUMERIC_TOKENS = [
  'INT',
  'INTEGER',
  'BIGINT',
  'SMALLINT',
  'TINYINT',
  'FLOAT',
  'DOUBLE',
  'DECIMAL',
  'NUMERIC',
  'NUMBER',
  'REAL',
];
const TIME_TOKENS = ['DATE', 'TIME', 'TIMESTAMP', 'DATETIME', 'YEAR'];

export type InferredFieldInfo = {
  type: string;
  agg: string;
  dateFormat: string;
  timeGranularity: string;
  isCreateDimension: number;
  isCreateMetric: number;
};

/** 按字段名/数据库类型推断语义类型与批量创建默认勾选。 */
export function inferFieldTypeInfo(fieldName: string, dataType = ''): InferredFieldInfo {
  const lowerName = (fieldName || '').toLowerCase();
  const upperType = (dataType || '').toUpperCase();

  const isId =
    lowerName === 'id' || lowerName.endsWith('_id') || lowerName.startsWith('id_');
  const isTime =
    TIME_TOKENS.some((token) => upperType.includes(token)) ||
    lowerName.endsWith('_time') ||
    lowerName.endsWith('_date') ||
    lowerName.endsWith('time') ||
    lowerName.endsWith('date');
  const isMeasure =
    !isId && NUMERIC_TOKENS.some((token) => upperType.includes(token));

  if (isMeasure) {
    return {
      type: FIELD_TYPE_MEASURES,
      agg: 'sum',
      dateFormat: '',
      timeGranularity: '',
      isCreateDimension: 0,
      isCreateMetric: 1,
    };
  }
  if (isTime) {
    return {
      type: FIELD_TYPE_TIME,
      agg: '',
      dateFormat: DATE_FORMATTER_OPTIONS[0],
      timeGranularity: 'day',
      isCreateDimension: 1,
      isCreateMetric: 0,
    };
  }
  return {
    type: FIELD_TYPE_CATEGORICAL,
    agg: '',
    dateFormat: '',
    timeGranularity: '',
    isCreateDimension: 1,
    isCreateMetric: 0,
  };
}

/** 表列/SQL 列 → 字段行(带语义推断;legacy fetchColumns 后 infer 同源)。 */
export function columnsToFields(columns: TableColumn[]): ModelDetailField[] {
  return columns.map((column) => {
    const fieldName = String(column.nameEn ?? column.bizName ?? '');
    const dataType = String(column.type ?? '');
    return {
      fieldName,
      dataType,
      ...inferFieldTypeInfo(fieldName, dataType),
    };
  });
}

// ---- 保存体构建(handleNext 恰键;整对象覆盖场景——编辑体以 GET 行基线 spread)----

export type WizardBasicDraft = {
  name: string;
  bizName: string;
  description: string;
  databaseId?: number;
  catalog?: string;
  dbName?: string;
  tableName?: string;
};

export type ModelSaveBodyInput = {
  basic: WizardBasicDraft;
  domainId: number;
  /** 编辑态:GET 行基线(防覆盖 databaseId/filterSql/tagObjectId/modelDetail 未消费键)。 */
  baseline?: ModelRow;
  sqlQuery: string;
  sqlVariables: SqlParamItem[];
  fields: ModelDetailField[];
  queryType: 'table_query' | 'sql_query';
  tagObjectId?: number;
};

/** classify 分组(legacy getFieldsClassify 1:1:按语义类型分入 identifiers/dimensions/measures)。 */
export function classifyFields(fields: ModelDetailField[], tagObjectId?: number) {
  const classify: {
    identifiers: Record<string, unknown>[];
    dimensions: Record<string, unknown>[];
    measures: Record<string, unknown>[];
  } = { identifiers: [], dimensions: [], measures: [] };
  fields.forEach((item) => {
    const isCreateDimension = item.isCreateDimension ? 1 : 0;
    const isCreateMetric = item.isCreateMetric ? 1 : 0;
    const common = {
      bizName: item.fieldName,
      name: item.name ?? '',
      description: (item as { description?: string }).description ?? '',
      alias: item.alias ?? '',
    };
    switch (item.type) {
      case FIELD_TYPE_CATEGORICAL:
        classify.dimensions.push({
          ...common,
          type: item.type,
          isCreateDimension,
          isTag: 0,
        });
        break;
      case FIELD_TYPE_TIME:
      case FIELD_TYPE_PARTITION_TIME:
        classify.dimensions.push({
          ...common,
          type: item.type,
          isCreateDimension,
          dateFormat: item.dateFormat ?? '',
          typeParams: { isPrimary: true, timeGranularity: item.timeGranularity ?? '' },
        });
        break;
      case FIELD_TYPE_FOREIGN:
      case FIELD_TYPE_PRIMARY:
        classify.identifiers.push({
          ...common,
          type: item.type,
          isCreateDimension,
          tagObjectId,
        });
        break;
      case FIELD_TYPE_MEASURES:
        classify.measures.push({
          ...common,
          type: item.type,
          agg: item.agg ?? '',
          isCreateMetric,
        });
        break;
      default:
        break;
    }
  });
  return classify;
}

/** 拼表路径(legacy resolveCurrentTableQuery:catalog.db.table | db.table)。 */
export function buildTableQuery(
  catalog?: string,
  dbName?: string,
  tableName?: string,
): string {
  if (catalog && dbName && tableName) {
    return `${catalog}.${dbName}.${tableName}`;
  }
  if (dbName && tableName) {
    return `${dbName}.${tableName}`;
  }
  return '';
}

/** 模型保存体(新建/编辑统一;编辑时 baseline spread 原样透传未消费键)。 */
export function buildModelSaveBody(input: ModelSaveBodyInput): Record<string, unknown> {
  const { basic, domainId, baseline, sqlQuery, sqlVariables, fields, queryType, tagObjectId } = input;
  const tableQuery = buildTableQuery(basic.catalog, basic.dbName, basic.tableName);
  const modelDetail = {
    ...(baseline?.modelDetail ?? {}),
    queryType,
    tableQuery: queryType === 'table_query' ? tableQuery : '',
    sqlQuery: queryType === 'sql_query' ? sqlQuery : '',
    sqlVariables,
    fields: fields.map((item) => ({ fieldName: item.fieldName, dataType: item.dataType })),
    identifiers: fields.filter((item) => item.type === FIELD_TYPE_PRIMARY || item.type === FIELD_TYPE_FOREIGN),
  };
  return {
    ...(baseline ?? {}),
    name: basic.name.trim(),
    bizName: basic.bizName.trim(),
    description: basic.description.trim(),
    domainId,
    databaseId: basic.databaseId ?? baseline?.databaseId,
    tagObjectId: tagObjectId ?? baseline?.tagObjectId,
    modelDetail,
    fields: fields.map((item) => ({ fieldName: item.fieldName, dataType: item.dataType })),
    ...classifyFields(fields, tagObjectId ?? baseline?.tagObjectId),
  };
}

/** AI 字段填充请求体(legacy handleAutoFillFieldNames 恰键;includeSampleData/overwriteExisting 固定)。 */
export function buildSmartFillBody(input: {
  modelId?: number;
  databaseId?: number;
  name: string;
  bizName: string;
  description: string;
  queryType: 'table_query' | 'sql_query';
  tableQuery: string;
  sqlQuery: string;
  sqlVariables: SqlParamItem[];
  fields: ModelDetailField[];
}): Record<string, unknown> {
  return {
    modelId: input.modelId,
    databaseId: input.databaseId,
    name: input.name,
    bizName: input.bizName,
    description: input.description,
    queryType: input.queryType,
    tableQuery: input.tableQuery,
    sqlQuery: input.sqlQuery,
    sqlVariables: input.sqlVariables,
    fields: input.fields.map((item) => ({
      bizName: item.bizName || item.fieldName,
      name: item.name || '',
      comment: item.comment || '',
      dataType: item.dataType,
      type: item.type,
      agg: item.agg,
      dateFormat: item.dateFormat,
      timeGranularity: item.timeGranularity,
      isCreateDimension: item.isCreateDimension,
      isCreateMetric: item.isCreateMetric,
      description: (item as { description?: string }).description || '',
      alias: item.alias || '',
    })),
    fillNames: true,
    fillDescriptions: false,
    fillAliases: false,
    includeSampleData: true,
    overwriteExisting: false,
  };
}

/** AI 填充结果按 bizName 回填字段名(legacy resultMap 同源;返回填补数量)。 */
export function applySmartFill(
  fields: ModelDetailField[],
  respFields: (ModelDetailField & { rawComment?: string })[],
): { fields: ModelDetailField[]; filledCount: number } {
  const resultMap = new Map<string, ModelDetailField & { rawComment?: string }>();
  respFields.forEach((item) => {
    if (item?.bizName) {
      resultMap.set(item.bizName.toLowerCase(), item);
    }
  });
  let filledCount = 0;
  const next = fields.map((field) => {
    const matched = resultMap.get((field.bizName || field.fieldName || '').toLowerCase());
    if (!matched) {
      return field;
    }
    const nextName = field.name || matched.name || '';
    if (!field.name && matched.name) {
      filledCount += 1;
    }
    return {
      ...field,
      name: nextName,
      comment: field.comment || matched.rawComment || '',
      nameSource: matched.nameSource,
    };
  });
  return { fields: next, filledCount };
}

/** 基本校验(向导下一步/完成前置;skipTableRequired=编辑态——详情只存 tableQuery 串
 * 不回填级联选择,强制重选表名会卡死编辑流)。 */
export function validateWizardBasic(
  draft: WizardBasicDraft,
  queryType: 'table_query' | 'sql_query',
  opts?: { skipTableRequired?: boolean },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.name.trim()) {
    errors.name = 'required';
  }
  if (!draft.bizName.trim()) {
    errors.bizName = 'required';
  }
  if (queryType === 'table_query' && !opts?.skipTableRequired && draft.databaseId != null && !draft.tableName) {
    errors.tableName = 'required';
  }
  return errors;
}

// ---- 画布数据映射(getDomainSchemaRela → G6 数据;modelRela → join 边)----

/** 只读画布节点(域→模型→维度/指标;每组 limit 20 防 legacy 大域爆图)。 */
export const CANVAS_CHILDREN_LIMIT = 20;

export type CanvasNodeDatum = {
  id: string;
  label: string;
  nodeType: 'domain' | 'model' | 'dimension' | 'metric';
  /** model 节点附带模型 id,供关系抽屉定位。 */
  modelId?: number;
  count?: number;
};

export type CanvasEdgeDatum = {
  source: string;
  target: string;
  /** join 边带 relaId,供边点击打开关系抽屉。 */
  relaId?: number;
  /** join 边展示 join 类型(对齐 Mockup 画布 join 边中点标签);树边无。 */
  label?: string;
};

/** 树+join 边数据装配(纯函数;root id 固定 'domain-root')。 */
export function buildCanvasData(
  domainName: string,
  relaItems: DomainSchemaRelaItem[],
  relaRows: ModelRelaRow[],
): { nodes: CanvasNodeDatum[]; edges: CanvasEdgeDatum[] } {
  const nodes: CanvasNodeDatum[] = [
    { id: 'domain-root', label: domainName || '-', nodeType: 'domain' },
  ];
  const edges: CanvasEdgeDatum[] = [];
  relaItems.forEach((item) => {
    const model = item.model;
    if (!model?.id) {
      return;
    }
    const modelNodeId = `model-${model.id}`;
    nodes.push({
      id: modelNodeId,
      label: model.name ?? String(model.id),
      nodeType: 'model',
      modelId: model.id,
      count: (item.dimensions?.length ?? 0) + (item.metrics?.length ?? 0),
    });
    edges.push({ source: 'domain-root', target: modelNodeId });
    (item.dimensions ?? []).slice(0, CANVAS_CHILDREN_LIMIT).forEach((dim, index) => {
      const nodeId = `dim-${model.id}-${dim.id ?? index}`;
      nodes.push({ id: nodeId, label: dim.name ?? '-', nodeType: 'dimension' });
      edges.push({ source: modelNodeId, target: nodeId });
    });
    (item.metrics ?? []).slice(0, CANVAS_CHILDREN_LIMIT).forEach((metric, index) => {
      const nodeId = `metric-${model.id}-${metric.id ?? index}`;
      nodes.push({ id: nodeId, label: metric.name ?? '-', nodeType: 'metric' });
      edges.push({ source: modelNodeId, target: nodeId });
    });
  });
  // join 边(modelRela 结构化数据为真源;viewInfo 存量快照不叠加以免重复——见任务包 §9 注记)。
  relaRows.forEach((rela) => {
    if (rela.fromModelId == null || rela.toModelId == null) {
      return;
    }
    edges.push({
      source: `model-${rela.fromModelId}`,
      target: `model-${rela.toModelId}`,
      relaId: rela.id,
      label: rela.joinType,
    });
  });
  return { nodes, edges };
}

/** legacy viewInfo 存量边解析(只读兼容:命中模型节点才返回;解析失败返回空)。 */
export function parseViewInfoEdges(row?: ViewInfoRow): { source: string; target: string }[] {
  if (!row?.config || row.type !== 'modelEdgeRelation') {
    return [];
  }
  try {
    const parsed = JSON.parse(row.config) as { source?: string | { id?: string }; target?: string | { id?: string } }[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((edge) => ({
        source: typeof edge.source === 'string' ? edge.source : String(edge.source?.id ?? ''),
        target: typeof edge.target === 'string' ? edge.target : String(edge.target?.id ?? ''),
      }))
      .filter((edge) => edge.source.startsWith('model-') && edge.target.startsWith('model-'));
  } catch {
    return [];
  }
}

/** 关系抽屉保存体(legacy ModelRelationFormDrawer.saveRelation 恰键)。 */
export function buildRelaBody(input: {
  id?: number;
  domainId: number;
  fromModelId: number;
  toModelId: number;
  joinType: string;
  leftField: string;
  rightField: string;
  operator: string;
}): ModelRelaRow {
  return {
    id: input.id,
    domainId: input.domainId,
    fromModelId: input.fromModelId,
    toModelId: input.toModelId,
    joinType: input.joinType,
    joinConditions: [
      { leftField: input.leftField, rightField: input.rightField, operator: input.operator },
    ],
  };
}

/** 编辑态回填(首条 joinCondition 展开;legacy 同源)。 */
export function relaDraftFromRow(row: ModelRelaRow) {
  const first = row.joinConditions?.[0] ?? {};
  return {
    leftField: first.leftField ?? '',
    rightField: first.rightField ?? '',
    operator: first.operator ?? '=',
    joinType: row.joinType ?? 'left join',
  };
}

export const RELA_OPERATORS = ['=', '!=', '>', '>=', '<', '<='] as const;
export const RELA_JOIN_TYPES = ['left join', 'inner join', 'right join', 'outer join'] as const;
