import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Space, message } from 'antd';
import { getLlmJsonConfig, saveLlmJsonConfig } from '@/services/system';
import {
  LLM_API_KEY_MASK,
  LLM_SUPPORTED_PROVIDERS,
  LlmJsonConnection,
  buildLlmJsonChanges,
  parseLlmJsonConnections,
  stringifyLlmJsonConnections,
} from './llmJsonConfig';

type Props = {
  onCancel: () => void;
  onSaved: () => void;
};

const JsonConfigModal: React.FC<Props> = ({ onCancel, onSaved }) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [baseline, setBaseline] = useState<any[]>([]);
  const [jsonText, setJsonText] = useState<string>('[]');
  const [initialText, setInitialText] = useState<string>('[]');
  const [validationError, setValidationError] = useState<string>('');

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setValidationError('');
    try {
      const { code, data, msg } = await getLlmJsonConfig();
      if (code === 200) {
        const models = Array.isArray(data) ? data : [];
        const text = stringifyLlmJsonConnections(models);
        setBaseline(models);
        setJsonText(text);
        setInitialText(text);
      } else {
        message.error(msg || '读取 JSON 模型配置失败');
      }
    } catch (error) {
      message.error('读取 JSON 模型配置失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const isDirty = jsonText !== initialText;

  const handleFormat = () => {
    try {
      const connections = parseLlmJsonConnections(jsonText);
      setJsonText(JSON.stringify(connections, null, 2));
      setValidationError('');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      setValidationError(errorMessage);
      message.error('JSON 校验失败，请查看错误提示');
    }
  };

  const handleCancel = () => {
    if (saving) {
      return;
    }
    if (!isDirty) {
      onCancel();
      return;
    }
    Modal.confirm({
      title: '放弃未保存的修改？',
      content: '当前 JSON 文本的修改尚未保存，关闭后将丢失。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: onCancel,
    });
  };

  const handleReload = () => {
    if (!isDirty) {
      loadConfig();
      return;
    }
    Modal.confirm({
      title: '重新读取模型配置？',
      content: '重新读取将覆盖当前 JSON 文本中尚未保存的修改。',
      okText: '重新读取',
      cancelText: '取消',
      onOk: loadConfig,
    });
  };

  const applySave = async (models: LlmJsonConnection[], deleteIds: number[]) => {
    setSaving(true);
    setValidationError('');
    try {
      const { code, msg } = await saveLlmJsonConfig({ models, deleteIds });
      if (code === 200) {
        message.success('模型配置保存成功');
        onSaved();
      } else {
        const errorMessage = msg || '模型配置保存失败';
        setValidationError(errorMessage);
        message.error(errorMessage);
      }
    } catch (error) {
      const errorMessage = '模型配置保存失败，请稍后重试';
      setValidationError(errorMessage);
      message.error(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (loading || saving) {
      return;
    }
    let connections: LlmJsonConnection[];
    try {
      connections = parseLlmJsonConnections(jsonText);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      setValidationError(errorMessage);
      message.error('JSON 校验失败，请查看错误提示');
      return;
    }
    setValidationError('');
    const changes = buildLlmJsonChanges(baseline, connections);
    const summary = (
      <div>
        <p style={{ marginBottom: 8 }}>
          将保存 {connections.length} 个可管理连接：新增 {changes.added} 个、修改 {changes.updated}{' '}
          个、未变化 {changes.unchanged} 个、删除 {changes.deleted} 个。
        </p>
        {changes.deleted > 0 && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 8 }}
            message={`将从当前环境删除 ${changes.deleted} 个连接（ID：${changes.deleteIds.join(
              '、',
            )}），删除后不可恢复。`}
          />
        )}
        <div>保存仅影响当前账号可管理的连接，不会改动其他可见连接。</div>
      </div>
    );
    Modal.confirm({
      title: '确认保存 JSON 模型配置？',
      content: summary,
      width: 560,
      okText: '保存并应用',
      cancelText: '取消',
      onOk: () => applySave(connections, changes.deleteIds),
    });
  };

  return (
    <Modal
      open
      width={1000}
      title="JSON 文本配置"
      destroyOnClose
      maskClosable={false}
      keyboard={!saving}
      onCancel={handleCancel}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <Button onClick={handleFormat} disabled={loading || saving}>
            格式化 / 校验
          </Button>
          <Space>
            <Button onClick={handleCancel} disabled={saving}>
              取消
            </Button>
            <Button onClick={handleReload} loading={loading} disabled={saving}>
              重新读取
            </Button>
            <Button type="primary" onClick={handleSave} loading={saving} disabled={loading}>
              保存并应用
            </Button>
          </Space>
        </div>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message={
          <span>
            JSON 最外层必须是连接数组，字段与新建/编辑连接一致：id（可选，新增时省略）、name、
            description、config。config.provider 可选：{LLM_SUPPORTED_PROVIDERS.join('、')}。
          </span>
        }
        description={
          <span>
            仅展示当前账号有管理权限的连接；在文本中移除已有连接会删除它。已有 API Key 以{' '}
            {LLM_API_KEY_MASK} 占位，表示保存时沿用原值（删除该字段也会沿用）；将其改为空字符串 ""
            可清空密钥，新增连接请填写真实 API Key 或留空。
          </span>
        }
      />
      {validationError && (
        <Alert
          type="error"
          showIcon
          closable
          style={{ marginBottom: 12 }}
          message="JSON 校验失败"
          description={validationError}
          onClose={() => setValidationError('')}
        />
      )}
      <Input.TextArea
        aria-label="JSON 模型配置"
        value={jsonText}
        onChange={(event) => {
          setJsonText(event.target.value);
          if (validationError) {
            setValidationError('');
          }
        }}
        disabled={loading || saving}
        spellCheck={false}
        rows={24}
        style={{
          fontFamily: 'SFMono-Regular, Consolas, "Liberation Mono", Menlo, monospace',
          fontSize: 12,
          lineHeight: 1.55,
          resize: 'vertical',
        }}
      />
    </Modal>
  );
};

export default JsonConfigModal;
