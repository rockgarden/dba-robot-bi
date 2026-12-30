// 模型创建/编辑向导模态(切片 p4b-1;legacy ModelCreateForm 913 行两步向导迁移:
// 类型卡→基本信息→字段配置;编辑按 queryType 跳过类型卡——摸底结论②;
// 保存体 buildModelSaveBody 恰键,编辑以 GET 详情行为基线 spread 防覆盖;
// 删字段预检 getUnAvailableItem(编辑态);AI 智能填充/AI 描述为真 LLM 能力
// (ModelController.java:78/47),真机验收只验按钮在场不真点——任务包红线;
// SQL 编辑用 textarea 非 CM6:CM6 不在签字范围且避免向导 chunk 超预算——§9 注记)。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNModel } from '../../shared/i18n/zh-CN-model';
import { Modal } from '../../shared/ui/modal';
import { reportAction } from '../telemetry/telemetry';
import {
  createModel,
  executeSqlForColumns,
  getCatalogs,
  getDbNames,
  getModel,
  getTableColumns,
  getTables,
  getUnAvailableItem,
  listDatabases,
  mockModelDescription,
  smartFillModelFields,
  updateModel,
} from './api';
import type { ModelDetailField, ModelRow, SqlParamItem, TableColumn } from './api';
import {
  AGG_OPTIONS,
  DATE_FORMATTER_OPTIONS,
  FIELD_TYPE_CATEGORICAL,
  FIELD_TYPE_MEASURES,
  FIELD_TYPE_PARTITION_TIME,
  FIELD_TYPE_PRIMARY,
  FIELD_TYPE_FOREIGN,
  FIELD_TYPE_TIME,
  applySmartFill,
  buildModelSaveBody,
  buildSmartFillBody,
  buildTableQuery,
  columnsToFields,
  validateWizardBasic,
} from './model-logic';
import type { WizardBasicDraft } from './model-logic';

export type ModelWizardModalProps = {
  domainId: number;
  mode: 'create' | 'edit';
  /** 列表行基线;详情(fields/queryType)以 getModel 结果为准。 */
  baseline?: ModelRow;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
};

type QueryType = 'table_query' | 'sql_query';

// 向导独立 chunk:模型域字典随本模块加载懒注册(幂等,与页签模块重复无害)。
registerMessages(zhCNModel);

const SEMANTIC_OPTIONS = [
  FIELD_TYPE_CATEGORICAL,
  FIELD_TYPE_TIME,
  FIELD_TYPE_MEASURES,
  FIELD_TYPE_PRIMARY,
  FIELD_TYPE_FOREIGN,
  FIELD_TYPE_PARTITION_TIME,
];

export function ModelWizardModal({ domainId, mode, baseline, onClose, onSaved }: ModelWizardModalProps) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const modelId = baseline?.id;

  // ---- 阶段:类型卡(仅新建)→ 基本信息 → 字段配置 ----
  const [stage, setStage] = useState<'type' | 'basic' | 'fields'>(mode === 'edit' ? 'basic' : 'type');
  const [queryType, setQueryType] = useState<QueryType>('table_query');
  const initialBasic: WizardBasicDraft = {
    name: baseline?.name ?? '',
    bizName: baseline?.bizName ?? '',
    description: baseline?.description ?? '',
    databaseId: undefined,
    catalog: '',
    dbName: '',
    tableName: '',
  };
  const [basic, setBasic] = useState<WizardBasicDraft>(initialBasic);
  const [sqlQuery, setSqlQuery] = useState('');
  const [sqlVariables, setSqlVariables] = useState<SqlParamItem[]>([]);
  const [fields, setFields] = useState<ModelDetailField[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [fillLoading, setFillLoading] = useState(false);
  const [descLoading, setDescLoading] = useState(false);
  const [sqlRunning, setSqlRunning] = useState(false);
  /** 编辑态删除字段预检结果(确认后执行 pendingRemove)。 */
  const [preflight, setPreflight] = useState<{ index: number; metricCount: number; dimensionCount: number } | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  /** 详情加载完成后是否已初始化(编辑模式一次)。 */
  const [hydrated, setHydrated] = useState(mode === 'create');
  /** 干净快照(取消守卫基线):与初始化状态同拍落定，避免跨 render 误把用户输入当成干净基线。 */
  const [dirtySnapshot, setDirtySnapshot] = useState<string | null>(() =>
    mode === 'create'
      ? JSON.stringify({ basic: initialBasic, sqlQuery: '', sqlVariables: [], fields: [] })
      : null,
  );

  // ---- 编辑模式:详情基线(fields/queryType/sql)以 GET 结果为准 ----
  const detailQuery = useQuery({
    queryKey: ['model', 'detail', modelId],
    queryFn: () => getModel(modelId as number),
    enabled: mode === 'edit' && modelId != null,
  });
  useEffect(() => {
    if (hydrated || mode !== 'edit' || !detailQuery.data) {
      return;
    }
    const detail = detailQuery.data.modelDetail ?? {};
    const nextQueryType = detail.queryType === 'sql_query' ? 'sql_query' : 'table_query';
    const nextBasic: WizardBasicDraft = {
      name: detailQuery.data.name ?? '',
      bizName: detailQuery.data.bizName ?? '',
      description: detailQuery.data.description ?? '',
      databaseId: detailQuery.data.databaseId,
      catalog: '',
      dbName: '',
      tableName: '',
    };
    const nextSqlQuery = detail.sqlQuery ?? '';
    const nextSqlVariables = detail.sqlVariables ?? [];
    const nextFields = detail.fields ?? [];
    setQueryType(nextQueryType);
    setBasic(nextBasic);
    setSqlQuery(nextSqlQuery);
    setSqlVariables(nextSqlVariables);
    setFields(nextFields);
    setDirtySnapshot(
      JSON.stringify({
        basic: nextBasic,
        sqlQuery: nextSqlQuery,
        sqlVariables: nextSqlVariables,
        fields: nextFields,
      }),
    );
    setHydrated(true);
  }, [detailQuery.data, hydrated, mode]);

  // ---- 快速模式级联:database → catalog → db → table → 列 ----
  const databasesQuery = useQuery({ queryKey: ['database', 'list'], queryFn: listDatabases });
  const catalogsQuery = useQuery({
    queryKey: ['database', 'catalogs', basic.databaseId],
    queryFn: () => getCatalogs(basic.databaseId as number),
    enabled: basic.databaseId != null,
  });
  const dbNamesQuery = useQuery({
    queryKey: ['database', 'dbNames', basic.databaseId, basic.catalog],
    queryFn: () => getDbNames(basic.databaseId as number, basic.catalog ?? ''),
    enabled: basic.databaseId != null,
  });
  const tablesQuery = useQuery({
    queryKey: ['database', 'tables', basic.databaseId, basic.catalog, basic.dbName],
    queryFn: () => getTables(basic.databaseId as number, basic.catalog ?? '', basic.dbName ?? ''),
    enabled: basic.databaseId != null && basic.dbName !== '',
  });

  const applyColumns = (columns: TableColumn[]) => {
    const next = columnsToFields(columns);
    setFields(next);
    return next.length;
  };

  // 选定表后自动取列(legacy 快速模式同语义)
  useEffect(() => {
    if (queryType !== 'table_query' || stage !== 'basic' || basic.databaseId == null) {
      return;
    }
    const tableName = basic.tableName;
    if (!tableName || fields.length > 0) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const columns = await getTableColumns(
          basic.databaseId as number,
          basic.catalog ?? '',
          basic.dbName ?? '',
          tableName,
        );
        if (!cancelled) {
          const count = applyColumns(columns);
          if (count > 0) {
            message.success(t('model.wizard.sql.run.success').replace('{n}', String(count)));
          }
        }
      } catch {
        if (!cancelled) {
          message.error(t('model.load.error'));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 选表自动取列只在表名/阶段变化时触发
  }, [basic.tableName, queryType, stage]);

  const onDatabaseChange = (value: string) => {
    const databaseId = value === '' ? undefined : Number(value);
    setBasic({ ...basic, databaseId, catalog: '', dbName: '', tableName: '' });
    setFields([]);
  };

  const onRunSql = async () => {
    if (!basic.databaseId || !sqlQuery.trim() || sqlRunning) {
      return;
    }
    setSqlRunning(true);
    try {
      const resp = await executeSqlForColumns({
        id: basic.databaseId,
        sql: sqlQuery.trim(),
        sqlVariables: sqlVariables.filter((item) => item.name?.trim()),
        limit: 1,
      });
      const columns = (resp.columns ?? []).map((column) => ({
        nameEn: column.nameEn ?? column.name ?? column.bizName ?? '',
        type: column.type ?? '',
      }));
      const count = applyColumns(columns);
      reportAction('model.wizard.run_sql', 'success');
      message.success(t('model.wizard.sql.run.success').replace('{n}', String(count)));
    } catch (error) {
      reportAction('model.wizard.run_sql', 'fail');
      message.error(error instanceof Error ? error.message : t('model.load.error'));
    } finally {
      setSqlRunning(false);
    }
  };

  // ---- AI 能力(真 LLM;真机验收只验按钮在场) ----
  const smartFill = async () => {
    if (fillLoading) {
      return;
    }
    setFillLoading(true);
    try {
      const resp = await smartFillModelFields(
        buildSmartFillBody({
          modelId,
          databaseId: basic.databaseId,
          name: basic.name,
          bizName: basic.bizName,
          description: basic.description,
          queryType,
          tableQuery: buildTableQuery(basic.catalog, basic.dbName, basic.tableName),
          sqlQuery,
          sqlVariables,
          fields,
        }),
      );
      const { fields: next, filledCount } = applySmartFill(fields, resp.fields ?? []);
      setFields(next);
      reportAction('model.wizard.smart_fill', 'success');
      message.success(
        filledCount > 0
          ? t('model.wizard.smartFill.success').replace('{n}', String(filledCount))
          : t('model.wizard.smartFill.none'),
      );
    } catch {
      reportAction('model.wizard.smart_fill', 'fail');
      message.error(t('model.wizard.smartFill.fail'));
    } finally {
      setFillLoading(false);
    }
  };

  const aiDescribe = async () => {
    if (descLoading) {
      return;
    }
    setDescLoading(true);
    try {
      const description = await mockModelDescription({
        modelId,
        domainId,
        name: basic.name,
        bizName: basic.bizName,
      });
      setBasic((prev) => ({ ...prev, description: description || prev.description }));
      reportAction('model.wizard.ai_desc', 'success');
      message.success(t('model.wizard.aiDesc.success'));
    } catch {
      reportAction('model.wizard.ai_desc', 'fail');
      message.error(t('model.wizard.aiDesc.fail'));
    } finally {
      setDescLoading(false);
    }
  };

  // ---- 字段配置 ----
  const patchField = (index: number, patch: Partial<ModelDetailField>) => {
    setFields((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const removeField = async (index: number) => {
    const removed = fields[index];
    if (!removed) {
      return;
    }
    // 编辑态且已有模型 id:预检受影响指标/维度(legacy getUnAvailableItem 同语义)
    if (modelId != null) {
      try {
        const impact = await getUnAvailableItem({ modelId, fields: [removed.fieldName] });
        const metricCount = impact.metricResps?.length ?? 0;
        const dimensionCount = impact.dimensionResps?.length ?? 0;
        if (metricCount + dimensionCount > 0) {
          setPreflight({ index, metricCount, dimensionCount });
          return;
        }
      } catch {
        // 预检失败不阻塞删除(legacy 静默同语义)
      }
    }
    setFields((prev) => prev.filter((_, i) => i !== index));
  };

  const confirmRemove = () => {
    if (!preflight) {
      return;
    }
    const index = preflight.index;
    setPreflight(null);
    setFields((prev) => prev.filter((_, i) => i !== index));
  };

  // ---- 步进 ----
  const goFields = () => {
    // 编辑态详情只存 tableQuery 串不回填级联,不强制重选表名
    const nextErrors = validateWizardBasic(basic, queryType, { skipTableRequired: mode === 'edit' });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    if (queryType === 'sql_query' && !sqlQuery.trim()) {
      setErrors({ sqlQuery: 'required' });
      return;
    }
    setErrors({});
    setStage('fields');
  };

  const currentSnapshot = JSON.stringify({ basic, sqlQuery, sqlVariables, fields });
  const dirty = dirtySnapshot !== null && currentSnapshot !== dirtySnapshot;

  const onCancel = () => {
    if (dirty) {
      setConfirmCancel(true);
      return;
    }
    onClose();
  };

  const finish = async () => {
    if (saving || !hydrated) {
      return;
    }
    const nextErrors = validateWizardBasic(basic, queryType, { skipTableRequired: mode === 'edit' });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setStage('basic');
      return;
    }
    setSaving(true);
    try {
      const body = buildModelSaveBody({
        basic,
        domainId,
        // 编辑以 GET 详情行为基线 spread 防覆盖未消费键(filterSql/tagObjectId/modelDetail 保留键)
        baseline: mode === 'edit' ? detailQuery.data ?? baseline : undefined,
        sqlQuery,
        sqlVariables,
        fields,
        queryType,
        tagObjectId: baseline?.tagObjectId,
      });
      if (mode === 'create') {
        await createModel(body);
      } else {
        await updateModel(body);
      }
      reportAction(mode === 'create' ? 'model.create' : 'model.update', 'success');
      message.success(t('model.wizard.save.success'));
      await queryClient.invalidateQueries({ queryKey: ['model', 'list', domainId] });
      await onSaved();
    } catch (error) {
      reportAction(mode === 'create' ? 'model.create' : 'model.update', 'fail');
      message.error(error instanceof Error ? error.message : t('model.wizard.save.fail'));
    } finally {
      setSaving(false);
    }
  };

  const semanticLabel = (type?: string) => {
    switch (type) {
      case FIELD_TYPE_MEASURES:
        return t('model.wizard.semantic.measures');
      case FIELD_TYPE_TIME:
      case FIELD_TYPE_PARTITION_TIME:
        return t('model.wizard.semantic.time');
      case FIELD_TYPE_PRIMARY:
      case FIELD_TYPE_FOREIGN:
        return t('model.wizard.semantic.dimension');
      default:
        return t('model.wizard.semantic.categorical');
    }
  };

  const tableLabel = useMemo(
    () => (queryType === 'table_query' ? basic.tableName || t('model.wizard.table.pickFirst') : ''),
    [basic.tableName, queryType],
  );

  const steps =
    mode === 'create'
      ? ([
          { key: 'type', num: '①', label: t('model.wizard.step.type') },
          { key: 'basic', num: '②', label: t('model.wizard.step.basicFull') },
          { key: 'fields', num: '③', label: t('model.wizard.step.fieldsFull') },
        ] as const)
      : ([
          { key: 'basic', num: '①', label: t('model.wizard.step.basic') },
          { key: 'fields', num: '②', label: t('model.wizard.step.fieldsFull') },
        ] as const);
  const currentStepIdx = steps.findIndex((item) => item.key === stage);

  return (
    <Modal
      open
      onClose={onCancel}
      busy={saving}
      ariaLabel={mode === 'create' ? t('model.wizard.create.title') : t('model.wizard.edit.title')}
      testId="model-wizard"
      dialogClassName="s2-modal s2-modal-wide"
    >
      <div className="s2-modal-body">
          <div className="s2-model-wiz-head">
            <div className="s2-model-wiz-head-left">
              <span className="s2-badge s2-badge-primary">
                {mode === 'create' ? t('model.wizard.create.title') : t('model.wizard.edit.title')}
              </span>
              <p className="s2-sql-title">
                {mode === 'create' ? t('model.wizard.create.title') : t('model.wizard.edit.title')}
              </p>
            </div>
            <div className="s2-model-wiz-steps" data-testid="model-wizard-steps">
              {steps.map((step, idx) => {
                const badgeClass =
                  idx === currentStepIdx
                    ? 's2-badge s2-badge-primary'
                    : idx < currentStepIdx
                      ? 's2-badge s2-badge-success'
                      : 's2-badge s2-badge-muted';
                return (
                  <span key={step.key} className="s2-model-wiz-step-item">
                    {idx > 0 && <span className="s2-hint" aria-hidden="true">→</span>}
                    <span className={badgeClass}>
                      {step.num} {step.label}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>

          {stage === 'type' && (
            <div className="s2-model-type-cards" data-testid="model-wizard-type">
              <button
                type="button"
                className={`s2-model-type-card${queryType === 'table_query' ? ' s2-selected' : ''}`}
                data-testid="model-wizard-type-fast"
                onClick={() => {
                  setQueryType('table_query');
                  setStage('basic');
                }}
              >
                <span className="s2-model-type-icon" aria-hidden="true">⚡</span>
                <span className="s2-model-type-name">{t('model.wizard.type.fast')}</span>
                <span className="s2-hint">{t('model.wizard.type.fast.hint')}</span>
              </button>
              <button
                type="button"
                className={`s2-model-type-card${queryType === 'sql_query' ? ' s2-selected' : ''}`}
                data-testid="model-wizard-type-sql"
                onClick={() => {
                  setQueryType('sql_query');
                  setStage('basic');
                }}
              >
                <span className="s2-model-type-icon" aria-hidden="true">📝</span>
                <span className="s2-model-type-name">{t('model.wizard.type.sql')}</span>
                <span className="s2-hint">{t('model.wizard.type.sql.hint')}</span>
              </button>
            </div>
          )}

          {stage === 'basic' && (
            <div data-testid="model-wizard-basic">
              <p className="s2-hint">
                {t('model.wizard.step.basic')}
                {queryType === 'table_query' ? ` · ${t('model.wizard.type.fast')}` : ` · ${t('model.wizard.type.sql')}`}
              </p>

              <div className="s2-field">
                <label className="s2-field-label" htmlFor="model-wizard-name">{t('model.wizard.field.name')}</label>
                <input
                  id="model-wizard-name"
                  className="s2-input"
                  data-testid="model-wizard-name"
                  value={basic.name}
                  onChange={(event) => setBasic({ ...basic, name: event.target.value })}
                />
                {errors.name && <p className="s2-field-error">{t('model.wizard.field.name.required')}</p>}
              </div>

              <div className="s2-field">
                <label className="s2-field-label" htmlFor="model-wizard-bizname">{t('model.wizard.field.bizName')}</label>
                <input
                  id="model-wizard-bizname"
                  className="s2-input"
                  data-testid="model-wizard-bizname"
                  value={basic.bizName}
                  onChange={(event) => setBasic({ ...basic, bizName: event.target.value })}
                />
                {errors.bizName && <p className="s2-field-error">{t('model.wizard.field.bizName.required')}</p>}
              </div>

              <div className="s2-field">
                <label className="s2-field-label" htmlFor="model-wizard-desc">{t('model.wizard.field.description')}</label>
                <div className="s2-model-desc-row">
                  <input
                    id="model-wizard-desc"
                    className="s2-input"
                    data-testid="model-wizard-desc"
                    value={basic.description}
                    onChange={(event) => setBasic({ ...basic, description: event.target.value })}
                  />
                  {/* 真 LLM 能力:mockModelDescription(ModelController.java:47);真机验收不真点 */}
                  <button
                    type="button"
                    className="s2-btn s2-btn-secondary"
                    data-testid="model-wizard-aidesc"
                    disabled={descLoading || !basic.name}
                    onClick={() => void aiDescribe()}
                  >
                    {descLoading ? t('model.wizard.smartFill.loading') : t('model.wizard.aiDesc')}
                  </button>
                </div>
              </div>

              {/* 数据库连接两种 queryType 共用(SQL 执行/表列拉取都需要 databaseId) */}
              <div className="s2-field">
                <label className="s2-field-label" htmlFor="model-wizard-database">{t('model.wizard.field.database')}</label>
                <select
                  id="model-wizard-database"
                  className="s2-input"
                  data-testid="model-wizard-database"
                  value={basic.databaseId != null ? String(basic.databaseId) : ''}
                  onChange={(event) => onDatabaseChange(event.target.value)}
                >
                  <option value="">{t('model.wizard.field.database.placeholder')}</option>
                  {(databasesQuery.data ?? []).map((database) => (
                    <option key={database.id} value={String(database.id)}>{database.name || String(database.id)}</option>
                  ))}
                </select>
              </div>

              {queryType === 'table_query' ? (
                <>
                  {basic.databaseId != null && (
                    <div className="s2-model-cascade">
                      {(catalogsQuery.data ?? []).length > 0 && (
                        <div className="s2-field">
                          <label className="s2-field-label" htmlFor="model-wizard-catalog">{t('model.wizard.field.catalog')}</label>
                          <select
                            id="model-wizard-catalog"
                            className="s2-input"
                            data-testid="model-wizard-catalog"
                            value={basic.catalog}
                            onChange={(event) => setBasic({ ...basic, catalog: event.target.value, dbName: '', tableName: '' })}
                          >
                            <option value="">--</option>
                            {(catalogsQuery.data ?? []).map((catalog) => (
                              <option key={catalog} value={catalog}>{catalog}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div className="s2-field">
                        <label className="s2-field-label" htmlFor="model-wizard-db">{t('model.wizard.field.db')}</label>
                        <select
                          id="model-wizard-db"
                          className="s2-input"
                          data-testid="model-wizard-db"
                          value={basic.dbName}
                          onChange={(event) => setBasic({ ...basic, dbName: event.target.value, tableName: '' })}
                        >
                          <option value="">--</option>
                          {(dbNamesQuery.data ?? []).map((dbName) => (
                            <option key={dbName} value={dbName}>{dbName}</option>
                          ))}
                        </select>
                      </div>
                      <div className="s2-field">
                        <label className="s2-field-label" htmlFor="model-wizard-table">{t('model.wizard.field.table')}</label>
                        <select
                          id="model-wizard-table"
                          className="s2-input"
                          data-testid="model-wizard-table"
                          value={basic.tableName}
                          onChange={(event) => setBasic({ ...basic, tableName: event.target.value })}
                        >
                          <option value="">--</option>
                          {(tablesQuery.data ?? []).map((table) => (
                            <option key={table} value={table}>{table}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                  <p className="s2-hint" data-testid="model-wizard-table-hint">{tableLabel}</p>
                </>
              ) : (
                <>
                  <div className="s2-field">
                    <label className="s2-field-label" htmlFor="model-wizard-sql">{t('model.wizard.field.sql')}</label>
                    <textarea
                      id="model-wizard-sql"
                      className="s2-input s2-model-sql"
                      data-testid="model-wizard-sql"
                      rows={6}
                      value={sqlQuery}
                      onChange={(event) => setSqlQuery(event.target.value)}
                    />
                    {errors.sqlQuery && <p className="s2-field-error">{t('model.wizard.field.sql.required')}</p>}
                  </div>
                  <div className="s2-field">
                    <span className="s2-field-label">{t('model.wizard.field.sqlParams')}</span>
                    {(sqlVariables.length > 0 && (
                      <table className="s2-table s2-model-sqlparams">
                        <thead>
                          <tr>
                            <th>{t('model.wizard.sqlParams.name')}</th>
                            <th>{t('model.wizard.sqlParams.type')}</th>
                            <th>{t('model.wizard.sqlParams.value')}</th>
                            <th className="s2-col-action" />
                          </tr>
                        </thead>
                        <tbody>
                          {sqlVariables.map((item, index) => (
                            <tr key={index} data-testid={`model-wizard-sqlparam-${index}`}>
                              <td>
                                <input
                                  className="s2-input"
                                  aria-label={t('model.wizard.sqlParams.name')}
                                  data-testid={`model-wizard-sqlparam-name-${index}`}
                                  value={item.name ?? ''}
                                  onChange={(event) =>
                                    setSqlVariables((prev) => prev.map((p, i) => (i === index ? { ...p, name: event.target.value } : p)))
                                  }
                                />
                              </td>
                              <td>
                                <input
                                  className="s2-input"
                                  aria-label={t('model.wizard.sqlParams.type')}
                                  data-testid={`model-wizard-sqlparam-type-${index}`}
                                  value={item.type ?? ''}
                                  onChange={(event) =>
                                    setSqlVariables((prev) => prev.map((p, i) => (i === index ? { ...p, type: event.target.value } : p)))
                                  }
                                />
                              </td>
                              <td>
                                <input
                                  className="s2-input"
                                  aria-label={t('model.wizard.sqlParams.value')}
                                  data-testid={`model-wizard-sqlparam-value-${index}`}
                                  value={item.value ?? ''}
                                  onChange={(event) =>
                                    setSqlVariables((prev) => prev.map((p, i) => (i === index ? { ...p, value: event.target.value } : p)))
                                  }
                                />
                              </td>
                              <td className="s2-col-action">
                                <button
                                  type="button"
                                  className="s2-link s2-link-danger"
                                  data-testid={`model-wizard-sqlparam-remove-${index}`}
                                  onClick={() => setSqlVariables((prev) => prev.filter((_, i) => i !== index))}
                                >
                                  {t('model.action.delete')}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ))}
                    <button
                      type="button"
                      className="s2-link"
                      data-testid="model-wizard-sqlparam-add"
                      onClick={() => setSqlVariables((prev) => [...prev, { name: '', type: '', value: '' }])}
                    >
                      {t('model.wizard.sqlParams.add')}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="s2-btn s2-btn-secondary"
                    data-testid="model-wizard-run-sql"
                    disabled={sqlRunning || !basic.databaseId || !sqlQuery.trim()}
                    onClick={() => void onRunSql()}
                  >
                    {sqlRunning ? t('common.loading') : t('model.wizard.sql.run')}
                  </button>
                </>
              )}

              <div className="s2-editor-foot">
                {mode === 'create' && (
                  <button
                    type="button"
                    className="s2-btn s2-btn-secondary"
                    data-testid="model-wizard-prev"
                    onClick={() => setStage('type')}
                  >
                    {t('model.wizard.prev')}
                  </button>
                )}
                <button type="button" className="s2-btn" data-testid="model-wizard-next" onClick={goFields}>
                  {t('model.wizard.next')}
                </button>
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="model-wizard-cancel"
                  onClick={onCancel}
                >
                  {t('database.action.cancel')}
                </button>
              </div>
            </div>
          )}

          {stage === 'fields' && (
            <div data-testid="model-wizard-fields">
              <p className="s2-hint">
                {t('model.wizard.step.fields')} · {fields.length > 0 ? `${fields.length}` : ''}
                {tableLabel && queryType === 'table_query' ? ` · ${tableLabel}` : ''}
              </p>
              {/* 真 LLM 能力:smartFillFields(ModelController.java:78);真机验收不真点 */}
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="model-wizard-smartfill"
                disabled={fillLoading || fields.length === 0}
                onClick={() => void smartFill()}
              >
                {fillLoading ? t('model.wizard.smartFill.loading') : t('model.wizard.smartFill')}
              </button>
              {fields.length === 0 ? (
                <p className="s2-empty">{t('model.wizard.fields.empty')}</p>
              ) : (
                <div className="s2-table-scroll s2-model-fields-wrap">
                <table className="s2-table s2-model-fields">
                  <thead>
                    <tr>
                      <th>{t('model.wizard.fields.col.name')}</th>
                      <th>{t('model.wizard.fields.col.displayName')}</th>
                      <th>{t('model.wizard.fields.col.type')}</th>
                      <th>{t('model.wizard.fields.col.semanticType')}</th>
                      <th>{t('model.wizard.fields.col.agg')}</th>
                      <th>{t('model.wizard.fields.col.dateFormat')}</th>
                      <th>{t('model.wizard.fields.col.alias')}</th>
                      <th>{t('model.wizard.fields.col.fastCreate.dim')}</th>
                      <th>{t('model.wizard.fields.col.fastCreate.metric')}</th>
                      <th className="s2-col-action">{t('model.col.actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fields.map((field, index) => (
                      <tr key={`${field.fieldName}-${index}`} data-testid={`model-wizard-field-${index}`}>
                        <td className="s2-col-desc">{field.fieldName}</td>
                        {/* 业务名称(AI 智能填充回填目标;legacy「字段名称」列同语义) */}
                        <td className="s2-col-desc" data-testid={`model-wizard-field-display-${index}`}>
                          {field.name || '-'}
                        </td>
                        <td>{field.dataType || '-'}</td>
                        <td>
                          <select
                            className="s2-input"
                            aria-label={`${field.fieldName} ${t('model.wizard.fields.col.semanticType')}`}
                            data-testid={`model-wizard-field-type-${index}`}
                            value={field.type ?? FIELD_TYPE_CATEGORICAL}
                            onChange={(event) => patchField(index, { type: event.target.value })}
                          >
                            {SEMANTIC_OPTIONS.map((option) => (
                              <option key={option} value={option}>{semanticLabel(option)}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          {field.type === FIELD_TYPE_MEASURES && (
                            <select
                              className="s2-input"
                              aria-label={`${field.fieldName} ${t('model.wizard.fields.col.agg')}`}
                              data-testid={`model-wizard-field-agg-${index}`}
                              value={field.agg ?? ''}
                              onChange={(event) => patchField(index, { agg: event.target.value })}
                            >
                              {AGG_OPTIONS.map((option) => (
                                <option key={option || 'none'} value={option}>{option || 'none'}</option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td>
                          {(field.type === FIELD_TYPE_TIME || field.type === FIELD_TYPE_PARTITION_TIME) && (
                            <select
                              className="s2-input"
                              aria-label={`${field.fieldName} ${t('model.wizard.fields.col.dateFormat')}`}
                              data-testid={`model-wizard-field-date-${index}`}
                              value={field.dateFormat ?? ''}
                              onChange={(event) => patchField(index, { dateFormat: event.target.value })}
                            >
                              {DATE_FORMATTER_OPTIONS.map((option) => (
                                <option key={option} value={option}>{option}</option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td>
                          <input
                            className="s2-input"
                            aria-label={`${field.fieldName} ${t('model.wizard.fields.col.alias')}`}
                            data-testid={`model-wizard-field-alias-${index}`}
                            value={field.alias ?? ''}
                            onChange={(event) => patchField(index, { alias: event.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`${field.fieldName} ${t('model.wizard.fields.col.fastCreate.dim')}`}
                            data-testid={`model-wizard-field-dim-${index}`}
                            checked={field.isCreateDimension === 1}
                            onChange={(event) => patchField(index, { isCreateDimension: event.target.checked ? 1 : 0 })}
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`${field.fieldName} ${t('model.wizard.fields.col.fastCreate.metric')}`}
                            data-testid={`model-wizard-field-metric-${index}`}
                            checked={field.isCreateMetric === 1}
                            onChange={(event) => patchField(index, { isCreateMetric: event.target.checked ? 1 : 0 })}
                          />
                        </td>
                        <td className="s2-col-action">
                          <button
                            type="button"
                            className="s2-link s2-link-danger"
                            data-testid={`model-wizard-field-remove-${index}`}
                            onClick={() => void removeField(index)}
                          >
                            {t('model.action.delete')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}

              <div className="s2-editor-foot">
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="model-wizard-back"
                  onClick={() => setStage('basic')}
                >
                  {t('model.wizard.prev')}
                </button>
                <button
                  type="button"
                  className="s2-btn"
                  data-testid="model-wizard-finish"
                  disabled={saving || fields.length === 0}
                  onClick={() => void finish()}
                >
                  {saving ? t('model.wizard.saving') : t('model.wizard.finish')}
                </button>
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="model-wizard-cancel-2"
                  onClick={onCancel}
                >
                  {t('database.action.cancel')}
                </button>
              </div>
            </div>
          )}
        </div>

        {preflight && (
          <Modal
            open
            onClose={() => setPreflight(null)}
            ariaLabel={t('model.wizard.preflight.title')}
            testId="model-wizard-preflight"
          >
            <div className="s2-modal-body">
              <p className="s2-sql-title">{t('model.wizard.preflight.title')}</p>
              <p className="s2-json-hint">
                {t('model.wizard.preflight.body')
                  .replace('{n}', String(preflight.metricCount + preflight.dimensionCount))}
              </p>
              <div className="s2-editor-foot">
                <button
                  type="button"
                  className="s2-btn"
                  data-testid="model-wizard-preflight-confirm"
                  onClick={confirmRemove}
                >
                  {t('model.wizard.preflight.confirm')}
                </button>
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="model-wizard-preflight-cancel"
                  onClick={() => setPreflight(null)}
                >
                  {t('database.action.cancel')}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {confirmCancel && (
          <Modal
            open
            onClose={() => setConfirmCancel(false)}
            ariaLabel={t('model.wizard.cancel.title')}
            testId="model-wizard-cancel-modal"
          >
            <div className="s2-modal-body">
              <p className="s2-sql-title">{t('model.wizard.cancel.title')}</p>
              <p className="s2-json-hint">{t('model.wizard.cancel.body')}</p>
              <div className="s2-editor-foot">
                <button
                  type="button"
                  className="s2-btn s2-btn-danger"
                  data-testid="model-wizard-cancel-discard"
                  onClick={onClose}
                >
                  {t('model.wizard.cancel.discard')}
                </button>
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="model-wizard-cancel-stay"
                  onClick={() => setConfirmCancel(false)}
                >
                  {t('model.wizard.cancel.stay')}
                </button>
              </div>
            </div>
          </Modal>
        )}
    </Modal>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default ModelWizardModal;
