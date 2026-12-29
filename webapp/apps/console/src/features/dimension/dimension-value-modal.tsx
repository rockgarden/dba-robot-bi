// 维度值设置模态(切片 p4b-3;legacy DimensionValueSettingModal 427 行+Entity/ 373 行,
// 范围=签字点 1 A 最小可用:值列表(getDictData 分页+keyValue 搜索)+行内别名编辑
// (updateDimensionAliasValue 逐行)+黑/白名单批量(editDictConfig)+导入开关(无配置
// createDictConfig/有配置 editDictConfig status 切换)。裁掉:导入任务管理组
// (knowledge/task/* 五接口)与维度值过滤规则模态(ruleList)——任务包 §3 记录。
// 提交态手写(禁 useMutation)。
import { useEffect, useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { reportAction } from '../telemetry/telemetry';
import {
  createDictConfig,
  editDictConfig,
  getDictData,
  searchDictConfig,
  updateDimensionAliasValue,
} from './api';
import type { DimensionRow, DimensionValueItem } from './api';

const PAGE_SIZE = 10;

/** 黑白名单并集(legacy uniqueArray)。 */
function union(list: string[], next: string[]): string[] {
  return [...new Set([...list, ...next])];
}

export type DimensionValueModalProps = {
  dimension: DimensionRow;
  editable: boolean;
  onClose: () => void;
};

export function DimensionValueModal({ dimension, editable, onClose }: DimensionValueModalProps) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const dimensionId = dimension.id as number;

  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [selectedValues, setSelectedValues] = useState<string[]>([]);
  const [configBusy, setConfigBusy] = useState(false);
  const [editingValue, setEditingValue] = useState<string | null>(null);
  const [aliasInput, setAliasInput] = useState('');
  const [aliasSaving, setAliasSaving] = useState(false);

  const configQuery = useQuery({
    queryKey: ['dimension', 'dictConfig', dimensionId],
    queryFn: () => searchDictConfig(dimensionId),
  });
  const config = configQuery.data ?? null;
  const imported = config?.status === 'ONLINE';

  const dictQuery = useQuery({
    queryKey: ['dimension', 'dict', dimensionId, page, keyword],
    queryFn: () =>
      getDictData({
        modelId: dimension.modelId as number,
        itemId: dimensionId,
        keyValue: keyword || undefined,
        current: page,
        pageSize: PAGE_SIZE,
      }),
    enabled: imported,
  });

  useEffect(() => {
    reportAction('dimension.value.page_view', 'success');
  }, []);

  const rows = useMemo(() => dictQuery.data?.list ?? [], [dictQuery.data]);
  const total = dictQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    setSelectedValues([]);
  }, [keyword, page]);

  const invalidateDict = () =>
    queryClient.invalidateQueries({ queryKey: ['dimension', 'dict', dimensionId] });

  /** 配置保存统一壳(开关/黑白名单;手写提交态+reportAction)。 */
  const saveConfig = async (action: string, body: Record<string, unknown>, tip: string) => {
    if (configBusy) {
      return;
    }
    setConfigBusy(true);
    try {
      await editDictConfig(body);
      reportAction(`dimension.value.${action}`, 'success');
      message.success(tip);
      await queryClient.invalidateQueries({ queryKey: ['dimension', 'dictConfig', dimensionId] });
    } catch {
      reportAction(`dimension.value.${action}`, 'fail');
      message.error(t('dimension.value.config.fail'));
    } finally {
      setConfigBusy(false);
    }
  };

  /** 导入开关:无配置走 create(POST),有配置走 edit(PUT status 切换;legacy DimensionValueSettingForm)。 */
  const onToggleImport = () => {
    if (!editable) {
      return;
    }
    if (!config?.id) {
      void (async () => {
        if (configBusy) {
          return;
        }
        setConfigBusy(true);
        try {
          await createDictConfig(dimensionId);
          reportAction('dimension.value.import.on', 'success');
          message.success(t('dimension.value.config.success'));
          await queryClient.invalidateQueries({
            queryKey: ['dimension', 'dictConfig', dimensionId],
          });
        } catch {
          reportAction('dimension.value.import.on', 'fail');
          message.error(t('dimension.value.config.fail'));
        } finally {
          setConfigBusy(false);
        }
      })();
      return;
    }
    void saveConfig(
      imported ? 'import.off' : 'import.on',
      {
        ...(config as Record<string, unknown>),
        config: { ...(config.config || {}) },
        status: imported ? 'OFFLINE' : 'ONLINE',
      },
      t('dimension.value.config.success'),
    );
  };

  /** 黑/白名单批量加入或移除(legacy onMenuClick 四 case:并集加入/过滤移除)。 */
  const onBatchList = (key: 'blackList' | 'whiteList', add: boolean) => {
    if (selectedValues.length === 0 || !config?.id) {
      if (selectedValues.length === 0) {
        message.warning(t('dimension.value.batch.empty'));
      }
      return;
    }
    const current = config.config?.[key] ?? [];
    const next = add ? union(current, selectedValues) : current.filter((item) => !selectedValues.includes(item));
    void saveConfig(
      `${add ? 'add' : 'remove'}_${key}`,
      {
        ...(config as Record<string, unknown>),
        config: { ...(config.config || {}), [key]: next },
        status: config.status,
      },
      t('dimension.value.config.success'),
    );
  };

  /** 行内别名保存(legacy onRecordSave:updateDimensionAliasValue {id,dimValueMaps:[行]}——逐行)。 */
  const onAliasSave = async (row: DimensionValueItem) => {
    if (!row.value || aliasSaving) {
      return;
    }
    setAliasSaving(true);
    try {
      await updateDimensionAliasValue({
        id: dimensionId,
        dimValueMaps: [
          {
            ...row,
            alias: aliasInput
              .split(',')
              .map((part) => part.trim())
              .filter((part) => part.length > 0),
          },
        ],
      });
      reportAction('dimension.value.alias', 'success');
      message.success(t('dimension.value.alias.success'));
      setEditingValue(null);
      await invalidateDict();
    } catch {
      reportAction('dimension.value.alias', 'fail');
      message.error(t('dimension.value.alias.fail'));
    } finally {
      setAliasSaving(false);
    }
  };

  const blackSet = new Set(config?.config?.blackList ?? []);
  const whiteSet = new Set(config?.config?.whiteList ?? []);

  return (
    <Modal
      open
      onClose={onClose}
      busy={configBusy || aliasSaving}
      ariaLabel={t('dimension.value.modal.title')}
      testId="dimension-value-modal"
      dialogClassName="s2-modal s2-modal-wide"
    >
      <div className="s2-modal-body">
          <p className="s2-sql-title">
            {t('dimension.value.modal.title').replace('{name}', dimension.name ?? '')}
          </p>

          <div className="s2-qa-toolbar">
            <label className="s2-field-check" data-testid="dimension-value-import">
              <input
                type="checkbox"
                aria-label={t('dimension.value.import')}
                disabled={!editable || configBusy || configQuery.isLoading}
                checked={imported}
                onChange={onToggleImport}
              />
              <span className="s2-field-label">{t('dimension.value.import')}</span>
            </label>
            {imported && editable && (
              <div className="s2-qa-filters">
                <input
                  className="s2-input s2-qa-search"
                  type="search"
                  placeholder={t('dimension.value.search')}
                  aria-label={t('dimension.value.search')}
                  data-testid="dimension-value-search"
                  value={keywordInput}
                  onChange={(event) => setKeywordInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      setKeyword(keywordInput.trim());
                      setPage(1);
                    }
                  }}
                />
                <button
                  type="button"
                  className="s2-btn s2-btn-secondary"
                  data-testid="dimension-value-search-btn"
                  onClick={() => {
                    setKeyword(keywordInput.trim());
                    setPage(1);
                  }}
                >
                  {t('dimension.search.btn')}
                </button>
              </div>
            )}
          </div>

          {imported && editable && (
            <div className="s2-batch-bar" data-testid="dimension-value-batch-bar">
              <span className="s2-hint">
                {t('dimension.batch.selected').replace('{count}', String(selectedValues.length))}
              </span>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dimension-value-add-black"
                disabled={configBusy}
                onClick={() => onBatchList('blackList', true)}
              >
                {t('dimension.value.black.add')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dimension-value-remove-black"
                disabled={configBusy}
                onClick={() => onBatchList('blackList', false)}
              >
                {t('dimension.value.black.remove')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dimension-value-add-white"
                disabled={configBusy}
                onClick={() => onBatchList('whiteList', true)}
              >
                {t('dimension.value.white.add')}
              </button>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dimension-value-remove-white"
                disabled={configBusy}
                onClick={() => onBatchList('whiteList', false)}
              >
                {t('dimension.value.white.remove')}
              </button>
            </div>
          )}

          {imported ? (
            dictQuery.isLoading ? (
              <p className="s2-empty">{t('common.loading')}</p>
            ) : dictQuery.isError ? (
              <p className="s2-empty">{t('dimension.value.load.error')}</p>
            ) : rows.length === 0 ? (
              <p className="s2-empty" data-testid="dimension-value-empty">
                {keyword ? t('dimension.filter.empty') : t('dimension.value.empty')}
              </p>
            ) : (
              <table className="s2-table">
                <thead>
                  <tr>
                    {editable && (
                      <th className="s2-col-check">
                        <input
                          type="checkbox"
                          aria-label={t('dimension.select.all')}
                          data-testid="dimension-value-select-all"
                          checked={rows.length > 0 && rows.every((row) => row.value != null && selectedValues.includes(row.value))}
                          onChange={() => {
                            const rowValues = rows.map((row) => row.value).filter((v): v is string => v != null);
                            const allIn = rowValues.length > 0 && rowValues.every((v) => selectedValues.includes(v));
                            setSelectedValues(allIn ? [] : [...new Set([...selectedValues, ...rowValues])]);
                          }}
                        />
                      </th>
                    )}
                    <th>{t('dimension.value.col.value')}</th>
                    <th>{t('dimension.value.col.alias')}</th>
                    <th>{t('dimension.value.col.black')}</th>
                    <th>{t('dimension.value.col.white')}</th>
                    {editable && <th className="s2-col-action">{t('dimension.col.actions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.value} data-testid={`dimension-value-row-${row.value}`}>
                      {editable && (
                        <td className="s2-col-check">
                          <input
                            type="checkbox"
                            aria-label={row.value}
                            data-testid={`dimension-value-select-${row.value}`}
                            checked={row.value != null && selectedValues.includes(row.value)}
                            onChange={(event) =>
                              setSelectedValues((prev) =>
                                event.target.checked && row.value != null
                                  ? [...new Set([...prev, row.value])]
                                  : prev.filter((item) => item !== row.value),
                              )
                            }
                          />
                        </td>
                      )}
                      <td>{row.value}</td>
                      <td className="s2-col-desc">
                        {editingValue === row.value ? (
                          <span className="s2-value-alias-edit">
                            <input
                              className="s2-input s2-input-narrow"
                              data-testid={`dimension-value-alias-input-${row.value}`}
                              value={aliasInput}
                              onChange={(event) => setAliasInput(event.target.value)}
                            />
                            <button
                              type="button"
                              className="s2-link"
                              data-testid={`dimension-value-alias-save-${row.value}`}
                              disabled={aliasSaving}
                              onClick={() => void onAliasSave(row)}
                            >
                              {t('database.action.confirm')}
                            </button>
                            <button
                              type="button"
                              className="s2-link"
                              data-testid={`dimension-value-alias-cancel-${row.value}`}
                              onClick={() => setEditingValue(null)}
                            >
                              {t('database.action.cancel')}
                            </button>
                          </span>
                        ) : (
                          (row.alias ?? []).join(',')
                        )}
                      </td>
                      <td>{row.value != null && blackSet.has(row.value) ? t('dimension.value.yes') : '-'}</td>
                      <td>{row.value != null && whiteSet.has(row.value) ? t('dimension.value.yes') : '-'}</td>
                      {editable && (
                        <td className="s2-col-action">
                          <button
                            type="button"
                            className="s2-link"
                            data-testid={`dimension-value-alias-edit-${row.value}`}
                            onClick={() => {
                              setEditingValue(row.value ?? null);
                              setAliasInput((row.alias ?? []).join(','));
                            }}
                          >
                            {t('dimension.value.alias.edit')}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : (
            <p className="s2-empty" data-testid="dimension-value-off">
              {t('dimension.value.off.hint')}
            </p>
          )}

          {imported && total > 0 && (
            <div className="s2-pager" data-testid="dimension-value-pager">
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dimension-value-page-prev"
                disabled={page <= 1 || dictQuery.isLoading}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              >
                {t('dimension.page.prev')}
              </button>
              <span className="s2-hint">
                {t('dimension.page.info')
                  .replace('{page}', String(page))
                  .replace('{pages}', String(totalPages))
                  .replace('{total}', String(total))}
              </span>
              <button
                type="button"
                className="s2-btn s2-btn-secondary"
                data-testid="dimension-value-page-next"
                disabled={page >= totalPages || dictQuery.isLoading}
                onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
              >
                {t('dimension.page.next')}
              </button>
            </div>
          )}

          <div className="s2-editor-foot">
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              data-testid="dimension-value-close"
              disabled={configBusy || aliasSaving}
              onClick={onClose}
            >
              {t('database.action.cancel')}
            </button>
          </div>
      </div>
    </Modal>
  );
}

// 测试用具名导出(本组件非 lazy 边界,仅具名)。
