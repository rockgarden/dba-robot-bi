import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Input,
  Modal,
  Space,
  Spin,
  Steps,
  Switch,
  Table,
  Tag,
  Tooltip,
  message,
} from 'antd';
import { BulbOutlined, LockOutlined, ReloadOutlined } from '@ant-design/icons';
import { EnumDataSourceType } from '../constants';
import { mockModelDescription, smartFillModelFields } from '../../service';

const { Step } = Steps;
const { TextArea } = Input;

export type SmartFillFieldDraft = {
  bizName: string;
  name: string;
  nameSource: string;
  rawComment?: string;
  sampleValues?: string[];
  dataType?: string;
  type: EnumDataSourceType;
  agg?: string;
  dateFormat?: string;
  timeGranularity?: string;
  isCreateDimension?: number;
  isCreateMetric?: number;
  description: string;
  descriptionGenerated?: boolean;
  descriptionLocked?: boolean;
  alias: string;
  aliasGenerated?: boolean;
  aliasLocked?: boolean;
  status: string;
  errorMsg?: string;
};

type Props = {
  open: boolean;
  modelId?: number;
  databaseId?: number;
  modelName: string;
  modelBizName?: string;
  modelDescription?: string;
  modelDescriptionLocked?: boolean;
  queryType: 'table_query' | 'sql_query';
  tableQuery?: string;
  sqlQuery?: string;
  sqlVariables?: any[];
  fields: any[];
  onCancel: () => void;
  onApply: (payload: {
    fields: SmartFillFieldDraft[];
    selectedBizNames: string[];
    modelDescription?: string;
  }) => void;
};

const NAME_SOURCE_META: Record<string, { label: string; color: string }> = {
  DB_COMMENT: { label: '表注释', color: 'green' },
  DATA_INFERRED: { label: '数据推测', color: 'blue' },
  NAME_INFERRED: { label: '名称推测', color: 'cyan' },
  EXISTING: { label: '已有', color: 'default' },
  UNRESOLVED: { label: '未解析', color: 'red' },
};

const STATUS_META: Record<string, { label: string; color: string }> = {
  SUCCESS: { label: '已完成', color: 'success' },
  PARTIAL: { label: '部分完成', color: 'warning' },
  SKIPPED: { label: '未变更', color: 'default' },
  FAILED: { label: '失败', color: 'error' },
};

const ModelSmartFillWizardModal: React.FC<Props> = ({
  open,
  modelId,
  databaseId,
  modelName,
  modelBizName,
  modelDescription,
  modelDescriptionLocked,
  queryType,
  tableQuery,
  sqlQuery,
  sqlVariables,
  fields,
  onCancel,
  onApply,
}) => {
  const [step, setStep] = useState<number>(0);
  const [loadingFields, setLoadingFields] = useState<boolean>(false);
  const [retryingBizName, setRetryingBizName] = useState<string | null>(null);
  const [loadingModelDesc, setLoadingModelDesc] = useState<boolean>(false);
  const [includeSampleData, setIncludeSampleData] = useState<boolean>(true);
  const [sampledRowCount, setSampledRowCount] = useState<number>(0);
  const [samplingWarning, setSamplingWarning] = useState<string>();
  const [drafts, setDrafts] = useState<SmartFillFieldDraft[]>([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [modelDescDraft, setModelDescDraft] = useState<string>(modelDescription || '');
  const [modelDescGenerated, setModelDescGenerated] = useState<boolean>(false);

  const buildRequestFields = (sourceFields: any[]) =>
    (sourceFields || []).map((f) => ({
      bizName: f.bizName || f.fieldName,
      name: f.name || '',
      comment: f.comment || f.rawComment || '',
      dataType: f.dataType || '',
      type: f.type,
      agg: f.agg,
      dateFormat: f.dateFormat,
      timeGranularity: f.timeGranularity,
      isCreateDimension: f.isCreateDimension,
      isCreateMetric: f.isCreateMetric,
      description: f.description || '',
      alias: f.alias || '',
    }));

  const runBatchSmartFill = async (useSampleData: boolean) => {
    if (!Array.isArray(fields) || fields.length === 0) {
      message.warning('当前没有可补全的字段');
      return;
    }
    setLoadingFields(true);
    try {
      const { code, data, msg } = await smartFillModelFields({
        modelId,
        databaseId,
        name: modelName,
        bizName: modelBizName,
        description: modelDescription,
        queryType,
        tableQuery,
        sqlQuery,
        sqlVariables,
        fields: buildRequestFields(fields),
        fillNames: true,
        fillDescriptions: true,
        fillAliases: true,
        includeSampleData: useSampleData,
        overwriteExisting: false,
      });
      if (code === 200 && data) {
        const fieldByBiz = new Map<string, any>();
        fields.forEach((f) => {
          const key = (f.bizName || f.fieldName || '').toLowerCase();
          if (key) {
            fieldByBiz.set(key, f);
          }
        });
        const mergedDrafts: SmartFillFieldDraft[] = (data.fields || []).map((item: any) => {
          const orig = fieldByBiz.get((item.bizName || '').toLowerCase()) || {};
          return {
            ...orig,
            ...item,
            bizName: item.bizName,
            name: item.name || '',
            nameSource: item.nameSource || 'EXISTING',
            description: item.description || '',
            alias: item.alias || '',
            status: item.status || 'SKIPPED',
          };
        });
        setDrafts(mergedDrafts);
        setSampledRowCount(data.sampledRowCount || 0);
        setSamplingWarning(data.samplingWarning);
        const defaultSelected = mergedDrafts
          .filter(
            (d) =>
              d.descriptionGenerated ||
              d.aliasGenerated ||
              ['DB_COMMENT', 'DATA_INFERRED', 'NAME_INFERRED'].includes(d.nameSource),
          )
          .map((d) => d.bizName);
        setSelectedRowKeys(defaultSelected);
      } else {
        message.error(msg || '批量智能补全失败，请稍后重试');
      }
    } catch (error) {
      message.error('批量智能补全请求异常，请稍后重试');
    } finally {
      setLoadingFields(false);
    }
  };

  useEffect(() => {
    if (open) {
      setStep(0);
      setModelDescDraft(modelDescription || '');
      setModelDescGenerated(false);
      runBatchSmartFill(includeSampleData);
    }
  }, [open]);

  const handleRetrySingleRow = async (record: SmartFillFieldDraft) => {
    const hasName = Boolean(record.name?.trim());
    if (hasName && record.descriptionLocked && record.aliasLocked) {
      message.info(`「${record.bizName}」的描述与别名均已人工锁定，未重新生成`);
      return;
    }
    setRetryingBizName(record.bizName);
    try {
      const { code, data, msg } = await smartFillModelFields({
        modelId,
        databaseId,
        name: modelName,
        bizName: modelBizName,
        description: modelDescription,
        queryType,
        tableQuery,
        sqlQuery,
        sqlVariables,
        fields: buildRequestFields(drafts),
        // 保留用户已有或手工修改的字段名，仅在字段名为空时重新推测名称
        fillNames: !hasName,
        fillDescriptions: true,
        fillAliases: true,
        includeSampleData,
        overwriteExisting: true,
        targetBizNames: [record.bizName],
      });
      if (code === 200 && Array.isArray(data?.fields)) {
        const updatedItem = data.fields.find(
          (f: any) => (f.bizName || '').toLowerCase() === record.bizName.toLowerCase(),
        );
        if (updatedItem) {
          setDrafts((prev) =>
            prev.map((d) =>
              d.bizName === record.bizName
                ? {
                    ...d,
                    ...updatedItem,
                    name: updatedItem.name || d.name,
                    description: updatedItem.description || d.description,
                    alias: updatedItem.alias || d.alias,
                  }
                : d,
            ),
          );
          if (!selectedRowKeys.includes(record.bizName)) {
            setSelectedRowKeys((prev) => [...prev, record.bizName]);
          }
          message.success(`已重新生成「${record.bizName}」`);
        }
      } else {
        message.error(msg || '单行重试失败');
      }
    } catch (e) {
      message.error('单行重试异常，请稍后重试');
    } finally {
      setRetryingBizName(null);
    }
  };

  const handleDraftEdit = (
    bizName: string,
    patch: Partial<Pick<SmartFillFieldDraft, 'name' | 'description' | 'alias'>>,
  ) => {
    setDrafts((prev) => prev.map((d) => (d.bizName === bizName ? { ...d, ...patch } : d)));
    if (!selectedRowKeys.includes(bizName)) {
      setSelectedRowKeys((prev) => [...prev, bizName]);
    }
  };

  const generateDraftModelDescription = async () => {
    if (modelDescriptionLocked) {
      message.info('模型描述已人工锁定，未覆盖');
      return;
    }
    if (!modelName?.trim()) {
      message.warning('请先在第 1 步填写模型名称');
      return;
    }
    setLoadingModelDesc(true);
    try {
      const selectedSet = new Set(selectedRowKeys.map(String));
      const effectiveRows = drafts.map((d) => {
        if (selectedSet.has(d.bizName)) {
          return d;
        }
        const orig = fields.find((f) => (f.bizName || f.fieldName) === d.bizName) || d;
        return {
          ...d,
          name: orig.name || d.name,
          description: orig.description || '',
          alias: orig.alias || '',
        };
      });

      const dimensions: any[] = [];
      const metrics: any[] = [];
      const identifiers: any[] = [];
      const measures: any[] = [];

      effectiveRows.forEach((row) => {
        const displayName = row.name || row.bizName;
        if (
          row.type === EnumDataSourceType.PRIMARY ||
          row.type === EnumDataSourceType.FOREIGN
        ) {
          identifiers.push({
            name: displayName,
            bizName: row.bizName,
            type: row.type,
            isCreateDimension: 1,
            description: row.description,
            alias: row.alias,
          });
          dimensions.push({
            name: displayName,
            bizName: row.bizName,
            description: row.description,
          });
        } else if (row.type === EnumDataSourceType.MEASURES) {
          const isCreateMetric = row.isCreateMetric !== 0 ? 1 : 0;
          measures.push({
            name: displayName,
            bizName: row.bizName,
            agg: row.agg,
            expr: row.bizName,
            isCreateMetric,
            description: row.description,
            alias: row.alias,
          });
          if (isCreateMetric === 1) {
            metrics.push({
              name: displayName,
              bizName: row.bizName,
              description: row.description,
            });
          }
        } else if (
          [
            EnumDataSourceType.CATEGORICAL,
            EnumDataSourceType.TIME,
            EnumDataSourceType.PARTITION_TIME,
          ].includes(row.type)
        ) {
          if (row.isCreateDimension !== 0) {
            dimensions.push({
              name: displayName,
              bizName: row.bizName,
              description: row.description,
            });
          }
        }
      });

      const { code, data, msg } = await mockModelDescription({
        modelId,
        name: modelName,
        bizName: modelBizName,
        tableName: tableQuery,
        description: modelDescDraft || modelDescription,
        identifiers,
        measures,
        dimensions,
        metrics,
      });
      if (code === 200 && data) {
        setModelDescDraft(data);
        setModelDescGenerated(true);
        message.success('模型描述已生成');
      } else {
        message.error(msg || '生成模型描述失败');
      }
    } catch (e) {
      message.error('生成模型描述请求异常，请稍后重试');
    } finally {
      setLoadingModelDesc(false);
    }
  };

  const handleGoToStep2 = () => {
    setStep(1);
    if (!modelDescriptionLocked && !modelDescGenerated) {
      generateDraftModelDescription();
    }
  };

  const stats = useMemo(() => {
    let fromComment = 0;
    let fromData = 0;
    let descGen = 0;
    let aliasGen = 0;
    let lockedCount = 0;
    drafts.forEach((d) => {
      if (d.nameSource === 'DB_COMMENT') fromComment += 1;
      if (d.nameSource === 'DATA_INFERRED' || d.nameSource === 'NAME_INFERRED') fromData += 1;
      if (d.descriptionGenerated) descGen += 1;
      if (d.aliasGenerated) aliasGen += 1;
      if (d.descriptionLocked || d.aliasLocked) lockedCount += 1;
    });
    return { fromComment, fromData, descGen, aliasGen, lockedCount };
  }, [drafts]);

  const columns = [
    {
      title: '字段',
      dataIndex: 'bizName',
      width: 200,
      render: (_: any, record: SmartFillFieldDraft) => (
        <Space direction="vertical" size={2}>
          <Space size={4}>
            <span style={{ fontWeight: 500 }}>{record.bizName}</span>
            {record.dataType && <Tag style={{ marginInlineEnd: 0 }}>{record.dataType}</Tag>}
          </Space>
          {Array.isArray(record.sampleValues) && record.sampleValues.length > 0 && (
            <Tooltip title={`抽样值：${record.sampleValues.join(' | ')}`}>
              <span
                style={{
                  fontSize: 12,
                  color: '#8c8c8c',
                  maxWidth: 180,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  display: 'inline-block',
                }}
              >
                样例：{record.sampleValues.slice(0, 3).join('、')}
              </span>
            </Tooltip>
          )}
        </Space>
      ),
    },
    {
      title: '中文名称',
      dataIndex: 'name',
      width: 210,
      render: (_: any, record: SmartFillFieldDraft) => {
        const sourceMeta = NAME_SOURCE_META[record.nameSource] || NAME_SOURCE_META.EXISTING;
        return (
          <Space direction="vertical" size={4} style={{ width: '100%' }}>
            <Input
              size="small"
              value={record.name}
              placeholder="请填写名称"
              onChange={(e) => handleDraftEdit(record.bizName, { name: e.target.value })}
            />
            <Space size={4}>
              <Tag color={sourceMeta.color} style={{ marginInlineEnd: 0 }}>
                {sourceMeta.label}
              </Tag>
              {record.rawComment && (
                <Tooltip title={`表注释：${record.rawComment}`}>
                  <span style={{ fontSize: 12, color: '#8c8c8c' }}>查看注释</span>
                </Tooltip>
              )}
            </Space>
          </Space>
        );
      },
    },
    {
      title: '维度描述 / 指标口径',
      dataIndex: 'description',
      width: 340,
      render: (_: any, record: SmartFillFieldDraft) => (
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          <TextArea
            autoSize={{ minRows: 2, maxRows: 4 }}
            size="small"
            value={record.description}
            disabled={record.descriptionLocked}
            placeholder={record.descriptionLocked ? '已人工锁定' : '输入或由 AI 自动生成'}
            onChange={(e) => handleDraftEdit(record.bizName, { description: e.target.value })}
          />
          {record.descriptionLocked && (
            <Tag icon={<LockOutlined />} color="orange">
              已人工锁定（跳过）
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: '业务别名（逗号分隔）',
      dataIndex: 'alias',
      width: 190,
      render: (_: any, record: SmartFillFieldDraft) => (
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          <Input
            size="small"
            value={record.alias}
            disabled={record.aliasLocked}
            placeholder={record.aliasLocked ? '已人工锁定' : '别名1,别名2'}
            onChange={(e) => handleDraftEdit(record.bizName, { alias: e.target.value })}
          />
          {record.aliasLocked && (
            <Tag icon={<LockOutlined />} color="orange">
              别名已锁定
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (_: any, record: SmartFillFieldDraft) => {
        const meta = STATUS_META[record.status] || STATUS_META.SKIPPED;
        return (
          <Space direction="vertical" size={2}>
            <Tooltip title={record.errorMsg}>
              <Tag color={meta.color}>{meta.label}</Tag>
            </Tooltip>
            <Button
              type="link"
              size="small"
              style={{ padding: 0 }}
              icon={<ReloadOutlined />}
              loading={retryingBizName === record.bizName}
              onClick={() => handleRetrySingleRow(record)}
            >
              重新生成
            </Button>
          </Space>
        );
      },
    },
  ];

  const handleApplyAll = (includeModelDesc: boolean) => {
    onApply({
      fields: drafts,
      selectedBizNames: selectedRowKeys.map(String),
      modelDescription: includeModelDesc && !modelDescriptionLocked ? modelDescDraft : undefined,
    });
  };

  return (
    <Modal
      open={open}
      width={1180}
      title={
        <Space>
          <BulbOutlined style={{ color: '#1890ff' }} />
          <span>AI 智能补全向导（先审阅，后应用保存）</span>
        </Space>
      }
      maskClosable={false}
      destroyOnClose
      onCancel={onCancel}
      footer={
        step === 0 ? (
          <Space>
            <Button onClick={onCancel}>取消</Button>
            <Button
              disabled={loadingFields}
              onClick={() => handleApplyAll(false)}
            >
              仅应用已选字段
            </Button>
            <Button
              type="primary"
              disabled={loadingFields}
              onClick={handleGoToStep2}
            >
              下一步：生成模型描述
            </Button>
          </Space>
        ) : (
          <Space>
            <Button onClick={() => setStep(0)}>上一步</Button>
            <Button onClick={onCancel}>取消</Button>
            <Button
              type="primary"
              disabled={loadingModelDesc}
              onClick={() => handleApplyAll(true)}
            >
              应用到模型表单
            </Button>
          </Space>
        )
      }
    >
      <Steps size="small" current={step} style={{ marginBottom: 16 }}>
        <Step title="批量补全字段名、维指描述与别名" />
        <Step title="吸收维指口径生成模型描述" />
      </Steps>

      {step === 0 && (
        <Spin spinning={loadingFields} tip="正在读取表注释、安全抽样并批量生成字段元数据...">
          <Space
            style={{
              width: '100%',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <Space size={8} wrap>
              <Tag color="processing">共 {drafts.length} 列</Tag>
              <Tag color="green">表注释命名 {stats.fromComment}</Tag>
              <Tag color="blue">数据/名称推测 {stats.fromData}</Tag>
              <Tag color="purple">新生成描述 {stats.descGen}</Tag>
              <Tag color="geekblue">新生成别名 {stats.aliasGen}</Tag>
              {stats.lockedCount > 0 && <Tag color="orange">人工锁定跳过 {stats.lockedCount}</Tag>}
              {sampledRowCount > 0 && <Tag>已安全采样 {sampledRowCount} 行</Tag>}
            </Space>
            <Space>
              <span>启用前5行数据采样：</span>
              <Switch
                size="small"
                checked={includeSampleData}
                onChange={(checked) => setIncludeSampleData(checked)}
              />
              <Button
                size="small"
                icon={<ReloadOutlined />}
                loading={loadingFields}
                onClick={() => runBatchSmartFill(includeSampleData)}
              >
                重新补全空白项
              </Button>
            </Space>
          </Space>

          {samplingWarning && (
            <Alert
              type="info"
              showIcon
              message={samplingWarning}
              style={{ marginBottom: 12 }}
            />
          )}

          <Table<SmartFillFieldDraft>
            rowKey="bizName"
            size="small"
            columns={columns}
            dataSource={drafts}
            pagination={false}
            scroll={{ y: 420 }}
            rowSelection={{
              selectedRowKeys,
              onChange: (keys) => setSelectedRowKeys(keys),
            }}
          />
        </Spin>
      )}

      {step === 1 && (
        <Spin spinning={loadingModelDesc} tip="正在综合已审阅的维度与指标口径生成模型描述...">
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message={`已勾选 ${selectedRowKeys.length} 个字段将回填到模型表单；下方模型描述已综合上述最新字段名称、描述与物理表上下文生成，您可直接修改后点击「应用到模型表单」。`}
          />
          {modelDescriptionLocked && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message="当前模型描述已人工锁定，向导不会覆盖您的模型描述（仍可应用已勾选的字段元数据）。"
            />
          )}
          <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 500 }}>模型业务描述（可编辑）</span>
            <Button
              type="link"
              size="small"
              icon={<ReloadOutlined />}
              disabled={modelDescriptionLocked}
              loading={loadingModelDesc}
              onClick={generateDraftModelDescription}
            >
              重新生成模型描述
            </Button>
          </div>
          <TextArea
            rows={5}
            value={modelDescDraft}
            disabled={modelDescriptionLocked}
            placeholder="请输入模型业务描述"
            onChange={(e) => setModelDescDraft(e.target.value)}
          />
        </Spin>
      )}
    </Modal>
  );
};

export default ModelSmartFillWizardModal;
