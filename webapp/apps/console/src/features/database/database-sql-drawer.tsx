// SQL 查询抽屉(切片 p2-2 §1;Mockup §2.10 免建表数据源)。
// CodeMirror 6 转正(ADR-0003):CM6 无 React 包装器,用 ref+effect 封装,卸载时 destroy
// (P0 spike 已验证 StrictMode 双挂载安全);本模块整体懒加载,CM6 不进首屏。
// 单标签(任务包 §3:多标签自动补全浮层为演示行为,不实现)。
import { useEffect, useRef, useState } from 'react';
import { basicSetup, EditorView } from 'codemirror';
import { sql } from '@codemirror/lang-sql';
import { useMessage } from '../../shared/ui/toast';
import { t } from '../../shared/i18n';
import { reportAction } from '../telemetry/telemetry';
import { executeSql } from './api';

interface Props {
  id: number;
  connections?: Array<{ id?: number; name?: string; type?: string }>;
  onClose: () => void;
}

interface ResultState {
  columns: string[];
  rows: Record<string, unknown>[];
}

const TEMPLATE_VARS = ['{{ds}}', '{{metric}}', '{{dimension}}', '{{where}}', '{{date}}'] as const;

export default function DatabaseSqlDrawer({ id, connections, onClose }: Props) {
  const message = useMessage();
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [activeId, setActiveId] = useState(id);
  const [running, setRunning] = useState(false);
  const [stats, setStats] = useState({ lines: 1, chars: 0 });
  const [result, setResult] = useState<ResultState | null>(null);

  useEffect(() => {
    setActiveId(id);
    setResult(null);
  }, [id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !running) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [running, onClose]);

  useEffect(() => {
    if (!editorRef.current) {
      return undefined;
    }
    const view = new EditorView({
      extensions: [
        basicSetup,
        sql(),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            setStats({ lines: update.state.doc.lines, chars: update.state.doc.length });
          }
        }),
      ],
      parent: editorRef.current,
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  const insertVar = (token: string) => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: token },
      selection: { anchor: from + token.length },
    });
    view.focus();
  };

  const onRun = async () => {
    const sqlText = viewRef.current?.state.doc.toString().trim() ?? '';
    if (running || !sqlText) {
      return;
    }
    setRunning(true);
    const start = Date.now();
    try {
      const resp = await executeSql({ id: activeId, sql: sqlText, limit: 100 });
      const columns = (resp.columns ?? []).map((column) => column.nameEn ?? column.name ?? '');
      setResult({ columns, rows: resp.resultList ?? [] });
      reportAction('database.sql', 'success', Date.now() - start);
    } catch (error) {
      reportAction('database.sql', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('database.sql.fail'));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="s2-sql-drawer-mask" onClick={() => !running && onClose()}>
      <div
        className="s2-sql-drawer s2-db-sql-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('database.sql.title')}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="s2-sql-head">
          <div className="s2-db-sql-head-left">
            <h3 className="s2-sql-title">{t('database.sql.title')}</h3>
            {connections && connections.length > 0 && (
              <select
                className="s2-input s2-qa-select"
                aria-label={t('database.sql.target')}
                value={activeId}
                onChange={(event) => {
                  setActiveId(Number(event.target.value));
                  setResult(null);
                }}
              >
                {connections.map((conn) =>
                  conn.id !== undefined ? (
                    <option key={conn.id} value={conn.id}>
                      {conn.name ?? `#${conn.id}`}
                      {conn.type ? ` (${conn.type})` : ''}
                    </option>
                  ) : null,
                )}
              </select>
            )}
          </div>
          <div className="s2-sql-actions">
            <button type="button" className="s2-btn" disabled={running} onClick={() => void onRun()}>
              {running ? t('database.sql.running') : t('database.sql.run')}
            </button>
            <button type="button" className="s2-link" onClick={onClose}>
              {t('database.sql.close')}
            </button>
          </div>
        </header>

        <div className="s2-db-sql-bar">
          <div className="s2-db-sql-vars">
            <span className="s2-hint">{t('database.sql.vars')}</span>
            {TEMPLATE_VARS.map((token) => (
              <button
                key={token}
                type="button"
                className="s2-chip s2-mono"
                onClick={() => insertVar(token)}
              >
                {token}
              </button>
            ))}
          </div>
          <span className="s2-hint">
            {t('database.sql.stats', { lines: stats.lines, chars: stats.chars })} · {t('database.sql.shortcut')}
          </span>
        </div>

        <div
          className="s2-sql-editor"
          ref={editorRef}
          aria-label={t('database.sql.placeholder')}
          onKeyDownCapture={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              void onRun();
            }
          }}
        />
        <div className="s2-sql-result">
          {result ? (
            <table className="s2-table">
              <thead>
                <tr>
                  {result.columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {result.columns.map((column) => (
                      <td key={column}>{String(row[column] ?? '')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="s2-empty">{t('database.sql.empty')}</div>
          )}
        </div>
      </div>
    </div>
  );
}
