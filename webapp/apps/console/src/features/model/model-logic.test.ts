// model-logic 纯逻辑单测(切片 p4b-1;红线:fixture 全占位串零真实业务名)。
import { describe, expect, it } from 'vitest';
import type { DomainSchemaRelaItem, ModelDetailField, ModelRelaRow, ModelRow } from './api';
import {
  AGG_OPTIONS,
  buildCanvasData,
  buildModelSaveBody,
  buildRelaBody,
  buildSmartFillBody,
  buildTableQuery,
  classifyFields,
  columnsToFields,
  filterModels,
  formatUpdatedAt,
  inferFieldTypeInfo,
  modelStatusKey,
  parseViewInfoEdges,
  relaDraftFromRow,
  validateWizardBasic,
} from './model-logic';

const FIELD_A: ModelDetailField = {
  fieldName: 'field_alpha',
  dataType: 'varchar',
  type: 'categorical',
  isCreateDimension: 1,
  isCreateMetric: 0,
};
const FIELD_B: ModelDetailField = {
  fieldName: 'field_beta',
  dataType: 'bigint',
  type: 'measures',
  agg: 'sum',
  isCreateDimension: 0,
  isCreateMetric: 1,
};

describe('filterModels(客户端 name includes)', () => {
  const rows = [
    { id: 1, name: '占位模型甲' },
    { id: 2, name: '占位模型乙' },
  ] as ModelRow[];

  it('空关键词返回全量', () => {
    expect(filterModels(rows, '  ')).toHaveLength(2);
  });
  it('命中子串', () => {
    expect(filterModels(rows, '甲').map((row) => row.id)).toEqual([1]);
  });
  it('未命中返回空', () => {
    expect(filterModels(rows, '不存在')).toHaveLength(0);
  });
});

describe('modelStatusKey(StatusEnum 1|2|3)', () => {
  it('1=online 2=offline 3=null', () => {
    expect(modelStatusKey(1)).toBe('online');
    expect(modelStatusKey(2)).toBe('offline');
    expect(modelStatusKey(3)).toBe(null);
    expect(modelStatusKey(undefined)).toBe(null);
  });
});

describe('formatUpdatedAt', () => {
  it('T 转空格截 19 位;空值连字符', () => {
    expect(formatUpdatedAt('2026-12-27T10:00:00.000')).toBe('2026-12-27 10:00:00');
    expect(formatUpdatedAt(undefined)).toBe('-');
  });
});

describe('inferFieldTypeInfo(legacy 移植)', () => {
  it('数值列 → measures+sum+建指标默认勾选', () => {
    const info = inferFieldTypeInfo('amount_col', 'BIGINT');
    expect(info.type).toBe('measures');
    expect(info.agg).toBe('sum');
    expect(info.isCreateMetric).toBe(1);
    expect(info.isCreateDimension).toBe(0);
  });
  it('时间列(类型含 DATE)→ time+dateFormat 首项+day 粒度', () => {
    const info = inferFieldTypeInfo('created_stamp', 'DATETIME');
    expect(info.type).toBe('time');
    expect(info.dateFormat).toBe('yyyy-MM-dd');
    expect(info.timeGranularity).toBe('day');
    expect(info.isCreateDimension).toBe(1);
  });
  it('列名后缀 _time 亦判时间', () => {
    expect(inferFieldTypeInfo('order_time', 'varchar').type).toBe('time');
  });
  it('id 主键列优先于数值,不判度量', () => {
    const info = inferFieldTypeInfo('id', 'BIGINT');
    expect(info.type).not.toBe('measures');
  });
  it('其余列 → categorical', () => {
    expect(inferFieldTypeInfo('name_col', 'VARCHAR').type).toBe('categorical');
  });
  it('AGG_OPTIONS 首项 sum 且含空串(none)', () => {
    expect(AGG_OPTIONS[0]).toBe('sum');
    expect(AGG_OPTIONS).toContain('');
  });
});

describe('columnsToFields', () => {
  it('nameEn/type → 字段行带推断', () => {
    const fields = columnsToFields([{ nameEn: 'price_col', type: 'DECIMAL' }]);
    const first = fields[0];
    expect(first).toBeDefined();
    expect(first?.fieldName).toBe('price_col');
    expect(first?.type).toBe('measures');
    expect(first?.agg).toBe('sum');
  });
});

describe('buildTableQuery(catalog.db.table 拼接)', () => {
  it('三段齐全', () => {
    expect(buildTableQuery('cat_a', 'db_x', 'tbl_1')).toBe('cat_a.db_x.tbl_1');
  });
  it('无 catalog 两段', () => {
    expect(buildTableQuery('', 'db_x', 'tbl_1')).toBe('db_x.tbl_1');
  });
  it('缺表返回空', () => {
    expect(buildTableQuery('cat_a', 'db_x', '')).toBe('');
  });
});

describe('buildModelSaveBody(queryType 分流+恰键)', () => {
  const basic = {
    name: '占位模型甲',
    bizName: 'biz_model_a',
    description: '占位描述',
    databaseId: 9,
    catalog: '',
    dbName: 'db_x',
    tableName: 'tbl_1',
  };

  it('table_query:tableQuery 拼,sqlQuery 空;fields 双写[name/dataType]+classify 分组', () => {
    const body = buildModelSaveBody({
      basic,
      domainId: 5,
      sqlQuery: '',
      sqlVariables: [],
      fields: [FIELD_A, FIELD_B],
      queryType: 'table_query',
    }) as Record<string, unknown> & {
      modelDetail: Record<string, unknown>;
      dimensions: Record<string, unknown>[];
      measures: Record<string, unknown>[];
      identifiers: Record<string, unknown>[];
      fields: { fieldName: string; dataType: string }[];
    };
    expect(body.name).toBe('占位模型甲');
    expect(body.domainId).toBe(5);
    expect(body.databaseId).toBe(9);
    expect(body.modelDetail.queryType).toBe('table_query');
    expect(body.modelDetail.tableQuery).toBe('db_x.tbl_1');
    expect(body.modelDetail.sqlQuery).toBe('');
    expect(body.fields).toEqual([
      { fieldName: 'field_alpha', dataType: 'varchar' },
      { fieldName: 'field_beta', dataType: 'bigint' },
    ]);
    expect(body.dimensions).toHaveLength(1);
    expect(body.dimensions[0]).toMatchObject({ bizName: 'field_alpha', type: 'categorical' });
    expect(body.measures[0]).toMatchObject({ bizName: 'field_beta', agg: 'sum' });
    expect(body.identifiers).toHaveLength(0);
  });

  it('sql_query:sqlQuery 带值,tableQuery 空', () => {
    const body = buildModelSaveBody({
      basic,
      domainId: 5,
      sqlQuery: 'select 1 as col_one',
      sqlVariables: [{ name: 'var_day', type: 'DATE', value: '2026-01-01' }],
      fields: [FIELD_A],
      queryType: 'sql_query',
    }) as Record<string, unknown> & { modelDetail: Record<string, unknown> };
    expect(body.modelDetail.sqlQuery).toBe('select 1 as col_one');
    expect(body.modelDetail.tableQuery).toBe('');
    expect(body.modelDetail.sqlVariables).toEqual([{ name: 'var_day', type: 'DATE', value: '2026-01-01' }]);
  });

  it('编辑态:baseline spread 透传未消费键且不被覆盖', () => {
    const baseline = {
      id: 3,
      databaseId: 9,
      filterSql: 'filter_expr',
      tagObjectId: 77,
      status: 1,
      modelDetail: { queryType: 'table_query', tableQuery: 'db_old.tbl_old', keepFlag: 'keep' },
    } as ModelRow;
    const body = buildModelSaveBody({
      basic,
      domainId: 5,
      baseline,
      sqlQuery: '',
      sqlVariables: [],
      fields: [FIELD_A],
      queryType: 'table_query',
    }) as Record<string, unknown> & { id?: number; filterSql?: string; modelDetail: Record<string, unknown> };
    expect(body.id).toBe(3);
    expect(body.filterSql).toBe('filter_expr');
    expect(body.tagObjectId).toBe(77);
    expect(body.modelDetail.keepFlag).toBe('keep');
    expect(body.modelDetail.tableQuery).toBe('db_x.tbl_1');
  });
});

describe('classifyFields(legacy 四分支键集)', () => {
  it('categorical 带 isTag;time 带 dateFormat+typeParams;primary 入 identifiers;measures 带 agg', () => {
    const timeField: ModelDetailField = {
      fieldName: 'day_key',
      dataType: 'DATE',
      type: 'time',
      dateFormat: 'yyyy-MM-dd',
      timeGranularity: 'day',
      isCreateDimension: 1,
    };
    const idField: ModelDetailField = {
      fieldName: 'uid_key',
      dataType: 'bigint',
      type: 'primary',
      isCreateDimension: 1,
    };
    const result = classifyFields([FIELD_A, FIELD_B, timeField, idField], 42);
    expect(result.dimensions[0]).toMatchObject({ bizName: 'field_alpha', isTag: 0 });
    expect(result.dimensions[1]).toMatchObject({
      bizName: 'day_key',
      typeParams: { isPrimary: true, timeGranularity: 'day' },
    });
    expect(result.identifiers[0]).toMatchObject({ bizName: 'uid_key', tagObjectId: 42 });
    expect(result.measures[0]).toMatchObject({ bizName: 'field_beta', agg: 'sum' });
  });
});

describe('validateWizardBasic', () => {
  it('name/bizName 必填;table_query 缺表名报错', () => {
    expect(validateWizardBasic({ name: '甲', bizName: 'a', description: '' }, 'table_query')).toEqual({});
    expect(validateWizardBasic({ name: '', bizName: 'a', description: '' }, 'sql_query')).toEqual({ name: 'required' });
    expect(
      validateWizardBasic({ name: '甲', bizName: 'a', description: '', databaseId: 1 }, 'table_query'),
    ).toEqual({ tableName: 'required' });
    // 编辑态:tableQuery 串既有,级联未重选不报错
    expect(
      validateWizardBasic({ name: '甲', bizName: 'a', description: '', databaseId: 1 }, 'table_query', { skipTableRequired: true }),
    ).toEqual({});
  });
});

describe('buildSmartFillBody(legacy 恰键)', () => {
  it('开关固定 fillNames+includeSampleData,fields 映射 bizName 优先', () => {
    const body = buildSmartFillBody({
      modelId: undefined,
      databaseId: 9,
      name: '占位模型甲',
      bizName: 'biz_model_a',
      description: '',
      queryType: 'table_query',
      tableQuery: 'db_x.tbl_1',
      sqlQuery: '',
      sqlVariables: [],
      fields: [{ ...FIELD_A, bizName: 'field_alpha', name: '' }],
    }) as Record<string, unknown> & { fields: Record<string, unknown>[] };
    expect(body.fillNames).toBe(true);
    expect(body.fillDescriptions).toBe(false);
    expect(body.includeSampleData).toBe(true);
    expect(body.overwriteExisting).toBe(false);
    expect(body.fields[0]).toMatchObject({ bizName: 'field_alpha', dataType: 'varchar' });
  });
});

describe('buildCanvasData(树+join 边)', () => {
  const relaItems: DomainSchemaRelaItem[] = [
    {
      model: { id: 11, name: '占位模型甲' },
      dimensions: Array.from({ length: 22 }, (_, i) => ({ id: i + 1, name: `维度占位${i}` })),
      metrics: [{ id: 301, name: '指标占位甲' }],
    },
  ];
  const relaRows: ModelRelaRow[] = [
    { id: 8, domainId: 5, fromModelId: 11, toModelId: 12, joinType: 'left join' },
  ];

  it('根+模型+维度/指标各限 20,join 边带 relaId', () => {
    const { nodes, edges } = buildCanvasData('占位域甲', relaItems, relaRows);
    expect(nodes[0]).toMatchObject({ id: 'domain-root', nodeType: 'domain' });
    expect(nodes.filter((n) => n.nodeType === 'dimension')).toHaveLength(20);
    expect(nodes.filter((n) => n.nodeType === 'metric')).toHaveLength(1);
    expect(edges).toContainEqual({ source: 'domain-root', target: 'model-11' });
    expect(edges).toContainEqual({ source: 'model-11', target: 'model-12', relaId: 8, label: 'left join' });
  });

  it('join 边仅指向已存在模型节点时仍保留(画布以 rela 数据为真源)', () => {
    const { edges } = buildCanvasData('占位域甲', [], relaRows);
    expect(edges).toHaveLength(1);
    expect(edges[0]?.relaId).toBe(8);
  });
});

describe('parseViewInfoEdges(legacy 存量快照容错)', () => {
  it('非 modelEdgeRelation 返回空', () => {
    expect(parseViewInfoEdges({ type: 'other', config: '[]' })).toEqual([]);
    expect(parseViewInfoEdges(undefined)).toEqual([]);
  });
  it('对象形 source/target 提取 id 且仅保留 model- 前缀', () => {
    const row = {
      type: 'modelEdgeRelation',
      config: JSON.stringify([
        { source: { id: 'model-11' }, target: { id: 'model-12' } },
        { source: { id: 'dim-1' }, target: { id: 'model-12' } },
      ]),
    };
    expect(parseViewInfoEdges(row)).toEqual([{ source: 'model-11', target: 'model-12' }]);
  });
  it('坏 JSON 返回空不抛', () => {
    expect(parseViewInfoEdges({ type: 'modelEdgeRelation', config: '{bad' })).toEqual([]);
  });
});

describe('buildRelaBody/relaDraftFromRow(关系抽屉恰键)', () => {
  it('保存体恰键:joinConditions 单条', () => {
    const body = buildRelaBody({
      id: 8,
      domainId: 5,
      fromModelId: 11,
      toModelId: 12,
      joinType: 'inner join',
      leftField: 'uid_key',
      rightField: 'user_id',
      operator: '=',
    });
    expect(body).toMatchObject({
      id: 8,
      domainId: 5,
      fromModelId: 11,
      toModelId: 12,
      joinType: 'inner join',
    });
    expect(body.joinConditions).toEqual([
      { leftField: 'uid_key', rightField: 'user_id', operator: '=' },
    ]);
  });
  it('编辑回填取首条 joinCondition,空行兜底', () => {
    expect(relaDraftFromRow({ joinConditions: [{ leftField: 'a', rightField: 'b', operator: '>' }] })).toEqual({
      leftField: 'a',
      rightField: 'b',
      operator: '>',
      joinType: 'left join',
    });
    expect(relaDraftFromRow({})).toMatchObject({ leftField: '', operator: '=', joinType: 'left join' });
  });
});
