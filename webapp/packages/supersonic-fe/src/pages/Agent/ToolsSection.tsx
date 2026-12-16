import { uuid } from '@/utils/utils';
import { DeleteOutlined, EditOutlined, ToolOutlined } from '@ant-design/icons';
import { Empty, Popconfirm, Space, message } from 'antd';
import { useState, useEffect } from 'react';
import styles from './style.less';
import ToolModal from './ToolModal';
import { getToolTypes } from './service';
import { AgentToolType, AgentType } from './type';
import MainTitleMark from '@/components/MainTitleMark';

type Props = {
  currentAgent?: AgentType;
  tools: AgentToolType[];
  createModalOpen?: boolean;
  onCloseCreateModal?: () => void;
  onToolsChange: (nextTools: AgentToolType[]) => void;
};

const ToolsSection: React.FC<Props> = ({
  currentAgent,
  tools,
  createModalOpen,
  onCloseCreateModal,
  onToolsChange,
}) => {
  const [modalVisible, setModalVisible] = useState(false);
  const [editTool, setEditTool] = useState<AgentToolType>();
  const [toolTypesOptions, setToolTypesOptions] = useState<OptionsItem[]>([]);

  useEffect(() => {
    queryToolTypes();
  }, []);

  useEffect(() => {
    if (createModalOpen) {
      setEditTool(undefined);
      setModalVisible(true);
    }
  }, [createModalOpen]);

  const queryToolTypes = async () => {
    const { code, data } = await getToolTypes();
    if (code === 200 && data) {
      const options = Object.keys(data).map((key: string) => ({
        label: data[key],
        value: key,
      }));
      setToolTypesOptions(options);
    } else {
      message.error('获取工具类型失败');
    }
  };

  const closeModal = () => {
    setModalVisible(false);
    setEditTool(undefined);
    onCloseCreateModal?.();
  };

  const onSaveTool = async (tool: AgentToolType) => {
    const nextTools = [...tools];
    if (tool.id) {
      const index = nextTools.findIndex((item) => item.id === tool.id);
      if (index >= 0) {
        nextTools[index] = tool;
      } else {
        nextTools.push(tool);
      }
    } else {
      nextTools.push({ ...tool, id: uuid() });
    }
    onToolsChange(nextTools);
    closeModal();
  };

  const onDeleteTool = (tool: AgentToolType) => {
    const nextTools = tools.filter((item) => item.id !== tool.id);
    onToolsChange(nextTools);
  };

  return (
    <>
      <div className={styles.toolSection}>
        <div className={styles.pipelineTitle}>
          <Space>
            工具调用能力 <MainTitleMark />
          </Space>
          <span className={styles.pipelineHint}>
            配置助理可调用的数据集、查询模式和插件；变更将与问答配置一起作为整包版本保存。
          </span>
        </div>
        {tools && tools.length > 0 ? (
          <div className={styles.toolsContent}>
            {tools.map((tool: AgentToolType) => {
              const toolType = toolTypesOptions.find((item) => item.value === tool.type)?.label;
              return (
                <div
                  className={styles.toolItem}
                  key={tool.id}
                  onClick={() => {
                    setEditTool(tool);
                    setModalVisible(true);
                  }}
                >
                  <ToolOutlined className={styles.toolIcon} />
                  <div className={styles.toolContent}>
                    <div className={styles.toolTopSection}>
                      <div className={styles.toolType}>{tool.name || toolType}</div>
                      <div className={styles.toolOperateIcons}>
                        <EditOutlined
                          className={styles.toolOperateIcon}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditTool(tool);
                            setModalVisible(true);
                          }}
                        />
                        <Popconfirm
                          title="确定删除吗？"
                          onCancel={(e) => {
                            e?.stopPropagation();
                          }}
                          onConfirm={(e) => {
                            e?.stopPropagation();
                            onDeleteTool(tool);
                          }}
                        >
                          <DeleteOutlined
                            className={styles.toolOperateIcon}
                            onClick={(e) => {
                              e.stopPropagation();
                            }}
                          />
                        </Popconfirm>
                      </div>
                    </div>
                    <div className={styles.toolDesc} title={toolType}>
                      {toolType}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className={styles.emptyHolder}>
            <Empty
              description={`${
                currentAgent?.name ? `【${currentAgent?.name}】` : ''
              }暂无工具，请新增工具`}
            />
          </div>
        )}
      </div>
      {modalVisible && (
        <ToolModal editTool={editTool} onSaveTool={onSaveTool} onCancel={closeModal} />
      )}
    </>
  );
};

export default ToolsSection;
