// 批量编辑 JSON 模态(切片 p2-3 混合 UX 次级入口;旧版 LlmJsonConfigModal 的 CM6 升级)。
// 密钥红线(任务包 §2 ⑤):GET /json 的 apiKey 已被后端 mask 为 "******";secretKey 后端
// 不脱敏(§0.b-3)——渲染前前端替换为 "******" 占位,旧值仅存内存;保存时按 id 恢复
// (用户改写为其他值视为新值;字段被删也恢复,防误清空)。前端不实现任何解密路径。
import { useMemo, useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { useQueryClient } from '@tanstack/react-query';
import { t } from '../../shared/i18n';
import { reportAction } from '../telemetry/telemetry';
import CodemirrorJsonEditor from '../code-editor/codemirror-json-editor';
import { API_KEY_MASK, saveChatModelJsonConfig, type ChatModel } from './api';

interface Props {
  models: ChatModel[];
  onSaved: () => void;
  onClose: () => void;
}

/** 渲染文本:secretKey → "******"(apiKey 后端已 mask);返回文本与内存映射。 */
export function serializeForEditor(models: ChatModel[]): {
  text: string;
  secretKeys: Map<number, string>;
} {
  const secretKeys = new Map<number, string>();
  const masked = models.map((model) => {
    if (model.id !== undefined && model.config?.secretKey) {
      secretKeys.set(model.id, model.config.secretKey);
    }
    return {
      ...model,
      config: model.config
        ? Object.fromEntries(
            Object.entries(model.config).map(([key, value]) =>
              key === 'secretKey' && value !== null && value !== undefined ? [key, API_KEY_MASK] : [key, value],
            ),
          )
        : model.config,
    };
  });
  return { text: JSON.stringify(masked, null, 2), secretKeys };
}

/** 保存前恢复:originals 为打开模态时的列表快照——有 id 记忆的条目,secretKey 为
 * 占位/缺失/空 → 内存原值;其余保留用户输入。从数组消失的原有条目进 deleteIds。 */
export function restoreSecretKeys(
  parsed: ChatModel[],
  originals: ChatModel[],
): { models: ChatModel[]; deleteIds: number[] } {
  const secretKeys = new Map<number, string>();
  for (const model of originals) {
    if (model.id !== undefined && model.config?.secretKey) {
      secretKeys.set(model.id, model.config.secretKey);
    }
  }
  const models = parsed.map((model) => {
    if (model.id === undefined || !secretKeys.has(model.id)) {
      return model;
    }
    const secret = model.config?.secretKey;
    if (!secret || secret === API_KEY_MASK) {
      return {
        ...model,
        config: { ...model.config, secretKey: secretKeys.get(model.id) },
      };
    }
    return model;
  });
  // 原有条目从数组消失 → 视为删除,进 deleteIds(全量事务语义,任务包用例 7)
  const originalIds = originals
    .map((model) => model.id)
    .filter((id): id is number => id !== undefined);
  const parsedIds = new Set(parsed.map((model) => model.id).filter((id): id is number => id !== undefined));
  const deleteIds = originalIds.filter((id) => !parsedIds.has(id));
  return { models, deleteIds };
}

export default function LlmJsonModal({ models, onSaved, onClose }: Props) {
  const message = useMessage();
  const queryClient = useQueryClient();
  const initial = useMemo(() => serializeForEditor(models), [models]);
  const [text, setText] = useState(initial.text);
  const [syntaxError, setSyntaxError] = useState('');
  const [saving, setSaving] = useState(false);

  const onChangeText = (next: string) => {
    setText(next);
    try {
      const parsed: unknown = JSON.parse(next);
      if (!Array.isArray(parsed)) {
        setSyntaxError(t('llm.json.error.array'));
      } else {
        setSyntaxError('');
      }
    } catch (error) {
      setSyntaxError(error instanceof Error ? error.message : t('llm.json.error.syntax'));
    }
  };

  const onSave = async () => {
    if (saving || syntaxError) {
      return;
    }
    setSaving(true);
    const start = Date.now();
    try {
      const parsed = JSON.parse(text) as ChatModel[];
      // 新增条目(无 id)不允许 "******" 占位(后端会拒,前端先行拦截,任务包用例 4 同语义)
      const maskedNew = parsed.some(
        (model) => model.id === undefined && model.config?.apiKey === API_KEY_MASK,
      );
      if (maskedNew) {
        throw new Error(t('llm.json.error.maskNew'));
      }
      const { models: restored, deleteIds } = restoreSecretKeys(parsed, models);
      await saveChatModelJsonConfig({ models: restored, deleteIds });
      reportAction('llm.json.save', 'success', Date.now() - start);
      void message.success(t('llm.editor.save.success'));
      await queryClient.refetchQueries({ queryKey: ['llm', 'list'] });
      onSaved();
    } catch (error) {
      reportAction('llm.json.save', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('llm.editor.save.fail'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="s2-modal-mask" role="dialog" aria-modal="true" aria-label={t('llm.json.title')}>
      <div className="s2-modal" data-testid="llm-json-modal">
        <header className="s2-sql-head">
          <h2 className="s2-sql-title">{t('llm.json.title')}</h2>
          <button type="button" className="s2-link" onClick={onClose} aria-label={t('llm.close')}>
            ✕
          </button>
        </header>
        <div className="s2-modal-body">
          <p className="s2-json-hint">{t('llm.json.hint')}</p>
          <CodemirrorJsonEditor value={text} onChange={onChangeText} />
          {syntaxError && (
            <p className="s2-field-error" role="alert" data-testid="llm-json-syntax-error">
              {t('llm.json.error.prefix')}
              {syntaxError}
            </p>
          )}
        </div>
        <footer className="s2-editor-foot">
          <button
            type="button"
            className="s2-btn"
            disabled={saving || Boolean(syntaxError)}
            onClick={() => void onSave()}
          >
            {saving ? t('llm.editor.saving') : t('llm.editor.save')}
          </button>
          <button type="button" className="s2-link" onClick={onClose}>
            {t('database.action.cancel')}
          </button>
        </footer>
      </div>
    </div>
  );
}
