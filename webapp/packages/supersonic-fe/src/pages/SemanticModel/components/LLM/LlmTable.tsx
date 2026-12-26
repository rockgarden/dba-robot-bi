import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { message, Button, Space, Popconfirm, Tag } from 'antd';
import React, { useRef, useState, useEffect } from 'react';
import LlmSettingModal from './LlmSettingModal';
import LlmJsonConfigModal from './LlmJsonConfigModal';
import LlmDebugDrawer, { LlmModelUsage } from './LlmDebugDrawer';
import { ISemantic } from '../../data';
import { deleteLlmConfig } from '../../service';
import { getLlmList, getLlmUsages } from '@/services/system';
import dayjs from 'dayjs';

type Props = Record<string, never>;

const LlmTable: React.FC<Props> = ({}) => {
  const [createModalVisible, setCreateModalVisible] = useState<boolean>(false);
  const [jsonModalVisible, setJsonModalVisible] = useState<boolean>(false);
  const [debugDrawerVisible, setDebugDrawerVisible] = useState<boolean>(false);
  const [debugModelId, setDebugModelId] = useState<number>();
  const [llmItem, setLlmItem] = useState<ISemantic.IDatabaseItem>();
  const [dataBaseList, setDataBaseList] = useState<any[]>([]);
  const [usageMap, setUsageMap] = useState<Record<string, LlmModelUsage>>({});

  const debugLlmItem = dataBaseList.find((item) => item.id === debugModelId);

  const actionRef = useRef<ActionType>();

  const queryLlmList = async () => {
    const { code, data, msg } = await getLlmList();
    if (code === 200) {
      setDataBaseList(data);
    } else {
      message.error(msg);
    }
    try {
      const usageRes = await getLlmUsages();
      if (usageRes?.code === 200 && usageRes?.data) {
        setUsageMap(usageRes.data);
      }
    } catch (e) {
      // 引用统计查询失败不影响模型列表展示
    }
  };

  useEffect(() => {
    queryLlmList();
  }, []);

  const columns: ProColumns[] = [
    {
      dataIndex: 'id',
      title: 'ID',
      width: 80,
    },
    {
      dataIndex: 'name',
      title: '连接名称',
    },
    {
      dataIndex: ['config', 'modelName'],
      title: '模型名称',
      search: false,
    },
    {
      dataIndex: ['config', 'provider'],
      title: '接口协议',
      search: false,
    },
    {
      dataIndex: 'createdBy',
      title: '创建人',
      search: false,
    },

    {
      dataIndex: 'description',
      title: '描述',
      search: false,
    },

    {
      dataIndex: 'updatedAt',
      title: '更新时间',
      search: false,
      render: (value: any) => {
        return value && value !== '-' ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : '-';
      },
    },

    {
      title: '关联助理',
      dataIndex: 'usage',
      search: false,
      width: 185,
      render: (_, record) => {
        const usage = usageMap[String(record.id)];
        const openDebug = () => {
          setDebugModelId(record.id);
          setDebugDrawerVisible(true);
        };
        if (!usage || usage.agentCount === 0) {
          return (
            <a style={{ color: '#8c8c8c' }} onClick={openDebug}>
              未被助理使用
            </a>
          );
        }
        if (usage.enabledAppCount === 0) {
          return (
            <a onClick={openDebug}>
              <Tag style={{ cursor: 'pointer', marginRight: 0, color: '#8c8c8c' }}>
                {usage.agentCount} 个助理（均未启用）
              </Tag>
            </a>
          );
        }
        return (
          <a onClick={openDebug}>
            <Tag color="blue" style={{ cursor: 'pointer', marginRight: 0 }}>
              {usage.agentCount} 个助理 / {usage.enabledAppCount} 启用场景
            </Tag>
          </a>
        );
      },
    },

    {
      title: '操作',
      dataIndex: 'x',
      valueType: 'option',
      width: 140,
      render: (_, record) => {
        const usage = usageMap[String(record.id)];
        let deleteConfirmTitle = '确认删除？';
        if (usage && usage.enabledAppCount > 0) {
          deleteConfirmTitle = `当前有 ${usage.agentCount} 个助理（${usage.enabledAppCount} 个启用场景）正在使用该模型，确认删除？`;
        } else if (usage && usage.agentCount > 0) {
          deleteConfirmTitle = `当前有 ${usage.agentCount} 个助理存在未启用场景绑定该模型，确认删除？`;
        }
        return (
          <Space>
            <a
              key="llmDebugBtn"
              onClick={() => {
                setDebugModelId(record.id);
                setDebugDrawerVisible(true);
              }}
            >
              调试
            </a>
            <a
              key="dimensionEditBtn"
              onClick={() => {
                setLlmItem(record);
                setCreateModalVisible(true);
              }}
            >
              编辑
            </a>
            <Popconfirm
              title={deleteConfirmTitle}
              okText="是"
              cancelText="否"
              onConfirm={async () => {
                const { code, msg } = await deleteLlmConfig(record.id);
                if (code === 200) {
                  setLlmItem(undefined);
                  queryLlmList();
                } else {
                  message.error(msg);
                }
              }}
            >
              <a
                key="dimensionDeleteEditBtn"
                onClick={() => {
                  setLlmItem(record);
                }}
              >
                删除
              </a>
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  return (
    <div style={{ margin: 20 }}>
      <ProTable
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        dataSource={dataBaseList}
        search={false}
        tableAlertRender={() => {
          return false;
        }}
        size="small"
        options={{ reload: false, density: false, fullScreen: false }}
        toolBarRender={() => [
          <Button key="jsonConfig" onClick={() => setJsonModalVisible(true)}>
            JSON 文本配置
          </Button>,
          <Button
            key="create"
            type="primary"
            onClick={() => {
              setLlmItem(undefined);
              setCreateModalVisible(true);
            }}
          >
            创建大模型连接
          </Button>,
        ]}
      />
      {createModalVisible && (
        <LlmSettingModal
          open={createModalVisible}
          llmItem={llmItem}
          onCancel={() => {
            setCreateModalVisible(false);
          }}
          onSubmit={() => {
            setCreateModalVisible(false);
            queryLlmList();
          }}
        />
      )}
      {jsonModalVisible && (
        <LlmJsonConfigModal
          onCancel={() => {
            setJsonModalVisible(false);
          }}
          onSaved={() => {
            setJsonModalVisible(false);
            queryLlmList();
          }}
        />
      )}
      <LlmDebugDrawer
        open={debugDrawerVisible}
        llmItem={debugLlmItem}
        usage={debugLlmItem ? usageMap[String(debugLlmItem.id)] : undefined}
        onClose={() => {
          setDebugDrawerVisible(false);
        }}
      />
    </div>
  );
};
export default LlmTable;
