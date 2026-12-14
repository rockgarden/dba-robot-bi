// 文件: D:\code\idea\supersonic-en\webapp\packages\supersonic-fe\src\pages\SemanticModel\View\components\DatasetCreateForm.tsx

import { useState, useEffect, useMemo, useRef, forwardRef, useImperativeHandle } from 'react';
import { Alert, Form, Input, Select, Spin, Space, Button, Tooltip } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';
import type { Ref } from 'react';
import styles from '../../components/style.less';
import { message } from 'antd';
import { formLayout } from '@/components/FormHelper/utils';
import {
  createView,
  updateView,
  getDimensionList,
  queryMetric,
  mockDataSetDescription,
} from '../../service';
import { ISemantic } from '../../data';
import FormItemTitle from '@/components/FormHelper/FormItemTitle';
import SelectTMEPerson from '@/components/SelectTMEPerson';
import ViewModelConfigTransfer from './ViewModelConfigTransfer';
import ManualCorrectionLock, {
  ManualCorrectionLockField,
} from '../../components/ManualCorrectionLock';
import FieldLabelWithActions from '../../components/FieldLabelWithActions';
import useManualCorrectionGenerate from '../../components/useManualCorrectionGenerate';
import { MANUAL_CORRECTION_KEYS } from '../../constant';
import {
  DATASET_DESC_MODEL_SNAPSHOTS_KEY,
  ModelDescriptionSnapshotMap,
  buildModelDescriptionSnapshots,
  detectStaleModelDescriptions,
  getActiveAssociatedModelIds,
  resolveSnapshotsForSave,
} from './datasetDescriptionSync';

const FormItem = Form.Item;

export type ModelCreateFormModalProps = {
  activeKey: string;
  domainId: number;
  datasetItem: any;
  modelList: ISemantic.IModelItem[];
  onCancel?: () => void;
  onSubmit?: (values: any) => void;
};

const DatasetCreateForm = forwardRef(
  (
    { activeKey, datasetItem, domainId, onSubmit, modelList }: ModelCreateFormModalProps,
    ref: Ref<any>,
  ) => {
    const [, setSaveLoading] = useState<boolean>(false);
    const [dimensionLoading, setDimensionLoading] = useState<boolean>(false);
    const [descLlmLoading, setDescLlmLoading] = useState<boolean>(false);
    const [syncedSnapshots, setSyncedSnapshots] = useState<ModelDescriptionSnapshotMap | undefined>(
      () => datasetItem?.dataSetDetail?.ext?.[DATASET_DESC_MODEL_SNAPSHOTS_KEY],
    );
    const [activeModelConfigs, setActiveModelConfigs] = useState<
      ISemantic.IDatasetModelConfigItem[] | undefined
    >(() => datasetItem?.dataSetDetail?.dataSetModelConfigs);
    const [selectedModelItem, setSelectedModelItem] = useState<ISemantic.IModelItem | undefined>(
      modelList[0],
    );
    const [form] = Form.useForm();
    const manualDescription = Form.useWatch(
      ['dataSetDetail', 'ext', MANUAL_CORRECTION_KEYS.description],
      form,
    );
    const configTableRef = useRef<any>();

    useImperativeHandle(ref, () => ({
      onSave: () => {
        return handleConfirm();
      },
    }));

    useEffect(() => {
      if (Array.isArray(modelList) || !selectedModelItem) {
        setSelectedModelItem(modelList[0]);
      }
    }, [modelList]);

    useEffect(() => {
      form.setFieldsValue({
        ...datasetItem,
      });
      setSyncedSnapshots(datasetItem?.dataSetDetail?.ext?.[DATASET_DESC_MODEL_SNAPSHOTS_KEY]);
      setActiveModelConfigs(datasetItem?.dataSetDetail?.dataSetModelConfigs);
    }, [datasetItem]);

    const staleModelDescInfo = useMemo(
      () =>
        detectStaleModelDescriptions({
          datasetItem,
          activeModelConfigs,
          modelList,
          currentSnapshots: syncedSnapshots,
        }),
      [datasetItem, activeModelConfigs, modelList, syncedSnapshots],
    );

    const acknowledgeLatestModelSnapshots = () => {
      const effectiveConfigs = Array.isArray(activeModelConfigs)
        ? activeModelConfigs
        : datasetItem?.dataSetDetail?.dataSetModelConfigs;
      const activeIds = getActiveAssociatedModelIds(effectiveConfigs);
      setSyncedSnapshots(buildModelDescriptionSnapshots(activeIds, modelList));
    };

    const [dimensionList, setDimensionList] = useState<ISemantic.IDimensionItem[]>();
    const [metricList, setMetricList] = useState<ISemantic.IMetricItem[]>();

    useEffect(() => {
      if (selectedModelItem?.id) {
        queryDimensionList(selectedModelItem.id);
        queryMetricList(selectedModelItem.id);
      }
    }, [selectedModelItem]);

    const queryDimensionList = async (modelId: number) => {
      setDimensionLoading(true);
      const { code, data, msg } = await getDimensionList({ modelId });
      setDimensionLoading(false);
      if (code === 200 && Array.isArray(data?.list)) {
        setDimensionList(data.list);
      } else {
        message.error(msg);
      }
    };

    const queryMetricList = async (modelId: number) => {
      const { code, data, msg } = await queryMetric({ modelId });
      if (code === 200 && Array.isArray(data?.list)) {
        setMetricList(data.list);
      } else {
        message.error(msg);
      }
    };

    const generatorDataSetDescription = useManualCorrectionGenerate({
      form,
      lockPath: ['dataSetDetail', 'ext', MANUAL_CORRECTION_KEYS.description],
      targetField: 'description',
      generate: async () => {
        const fieldsValue = form.getFieldsValue();
        const viewModelConfigsMap = configTableRef?.current?.getViewModelConfigs?.() || {};
        return mockDataSetDescription({
          ...datasetItem,
          ...fieldsValue,
          dataSetDetail: {
            ...fieldsValue.dataSetDetail,
            dataSetModelConfigs: Object.values(viewModelConfigsMap),
          },
        });
      },
      setLoading: setDescLlmLoading,
      onSuccess: () => {
        acknowledgeLatestModelSnapshots();
      },
      messages: {
        locked: '数据集描述已锁定，未覆盖',
        success: '数据集描述已生成',
        requireName: '请先输入数据集名称',
        generateFailed: '生成数据集描述失败，请稍后重试',
      },
    });

    const handleConfirm = async () => {
      const fieldsValue = await form.validateFields();
      const viewModelConfigsMap = configTableRef?.current?.getViewModelConfigs?.() || {};
      const dataSetModelConfigs = Object.values(
        viewModelConfigsMap,
      ) as ISemantic.IDatasetModelConfigItem[];
      const activeModelIds = getActiveAssociatedModelIds(dataSetModelConfigs);
      const descriptionChanged =
        (fieldsValue.description || '').trim() !== (datasetItem?.description || '').trim();
      const currentStale = detectStaleModelDescriptions({
        datasetItem,
        activeModelConfigs: dataSetModelConfigs,
        modelList,
        currentSnapshots: syncedSnapshots,
      });
      const nextSnapshots = resolveSnapshotsForSave({
        isCreate: !datasetItem?.id,
        descriptionChanged,
        staleResult: currentStale,
        existingSnapshots: syncedSnapshots,
        activeModelIds,
        modelList,
      });

      const queryData: ISemantic.IModelItem = {
        ...datasetItem,
        ...fieldsValue,
        dataSetDetail: {
          ...(datasetItem?.dataSetDetail || {}),
          ...(fieldsValue.dataSetDetail || {}),
          ext: {
            ...(datasetItem?.dataSetDetail?.ext || {}),
            ...(fieldsValue.dataSetDetail?.ext || {}),
            [DATASET_DESC_MODEL_SNAPSHOTS_KEY]: nextSnapshots,
          },
          dataSetModelConfigs,
        },
        domainId,
      };
      setSaveLoading(true);
      const { code, msg } = await (!queryData.id ? createView : updateView)(queryData);
      setSaveLoading(false);
      if (code === 200) {
        setActiveModelConfigs(dataSetModelConfigs);
        setSyncedSnapshots(nextSnapshots);
        onSubmit?.(queryData);
        message.success('保存成功');
      } else {
        message.error(msg);
      }
    };

    const renderContent = () => {
      return (
        <>
          <div style={{ display: activeKey === 'relation' ? 'block' : 'none' }}>
            <Spin spinning={dimensionLoading}>
              <ViewModelConfigTransfer
                toolbarSolt={
                  <Space>
                    <span>切换模型: </span>
                    <Select
                      style={{
                        minWidth: 150,
                        textAlign: 'left',
                      }}
                      value={selectedModelItem?.id}
                      placeholder="请选择模型，获取当前模型下指标维度信息"
                      onChange={(val) => {
                        setDimensionList(undefined);
                        setMetricList(undefined);
                        const modelItem = modelList.find((item) => item.id === val);
                        setSelectedModelItem(modelItem);
                      }}
                      options={modelList.map((item) => {
                        return { label: item.name, value: item.id };
                      })}
                    />
                  </Space>
                }
                dimensionList={dimensionList}
                metricList={metricList}
                modelItem={selectedModelItem}
                viewItem={datasetItem}
                onConfigsChange={setActiveModelConfigs}
                ref={configTableRef}
              />
            </Spin>
          </div>
          <div style={{ display: activeKey === 'basic' ? 'block' : 'none' }}>
            <FormItem
              name="name"
              label="数据集名称"
              rules={[{ required: true, message: '请输入数据集名称！' }]}
            >
              <Input placeholder="数据集名称不可重复" />
            </FormItem>
            <FormItem
              name="bizName"
              label="数据集英文名称"
              rules={[{ required: true, message: '请输入数据集英文名称！' }]}
            >
              <Input placeholder="请输入数据集英文名称" />
            </FormItem>
            {/* <FormItem
            name="alias"
            label="别名"
            getValueFromEvent={(value) => {
              return Array.isArray(value) ? value.join(',') : '';
            }}
            getValueProps={(value) => {
              return {
                value: isString(value) ? value.split(',') : [],
              };
            }}
          >
            <Select
              mode="tags"
              placeholder="输入别名后回车确认，多别名输入、复制粘贴支持英文逗号自动分隔"
              tokenSeparators={[',']}
              maxTagCount={9}
            />
          </FormItem> */}
            <FormItem name="admins" label={<FormItemTitle title={'责任人'} />}>
              <SelectTMEPerson placeholder="请邀请团队成员" />
            </FormItem>
            <FormItem
              label={
                <FieldLabelWithActions
                  label="数据集描述"
                  actions={
                    <>
                      <ManualCorrectionLock
                        form={form}
                        name={['dataSetDetail', 'ext', MANUAL_CORRECTION_KEYS.description]}
                        fieldLabel="数据集描述"
                      />
                      <Button
                        type="link"
                        size="small"
                        loading={descLlmLoading}
                        disabled={manualDescription}
                        onClick={generatorDataSetDescription}
                      >
                        <Space>
                          智能填充
                          <Tooltip title="将根据数据集名称、关联模型及已选维度与指标的语义元数据，使用AI大模型生成规范的数据集业务描述">
                            <InfoCircleOutlined />
                          </Tooltip>
                        </Space>
                      </Button>
                    </>
                  }
                />
              }
            >
              <ManualCorrectionLockField
                name={['dataSetDetail', 'ext', MANUAL_CORRECTION_KEYS.description]}
              />
              {staleModelDescInfo.isStale && (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 8 }}
                  message={
                    manualDescription
                      ? `关联模型（${staleModelDescInfo.changedModels
                          .map((m) => m.name)
                          .join('、')}）的描述已更新；当前数据集描述已人工锁定，请按需核对或解锁后重新生成。`
                      : `关联模型（${staleModelDescInfo.changedModels
                          .map((m) => m.name)
                          .join('、')}）的描述已更新，建议重新生成或核对数据集描述。`
                  }
                  action={
                    <Space size={4}>
                      {!manualDescription && (
                        <Button
                          type="link"
                          size="small"
                          loading={descLlmLoading}
                          onClick={generatorDataSetDescription}
                        >
                          立即重新生成
                        </Button>
                      )}
                      <Button
                        type="link"
                        size="small"
                        onClick={acknowledgeLatestModelSnapshots}
                      >
                        {manualDescription ? '已知晓' : '忽略提醒'}
                      </Button>
                    </Space>
                  }
                />
              )}
              <FormItem name="description" noStyle>
                <Input.TextArea placeholder="请输入数据集描述" rows={3} />
              </FormItem>
            </FormItem>
          </div>
        </>
      );
    };

    return (
      <>
        <Form
          {...formLayout}
          form={form}
          className={styles.form}
        >
          {renderContent()}
        </Form>
      </>
    );
  },
);
export default DatasetCreateForm;
