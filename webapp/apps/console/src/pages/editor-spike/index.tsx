import { Suspense, lazy, useState } from 'react';
import { Card, Spin, Typography } from 'antd';
import { t } from '../../shared/i18n';
import styles from './editor-spike.module.css';

// P0 编辑器选型结论（ADR-0003）：CodeMirror 6 胜出（142.4 vs Ace 149.8 gzip，
// 且无第三方 React 包装器、原生 ESM 可随 extension 裁剪）；react-ace/ace-builds 依赖已移除。
// 懒加载独立 chunk，不进首屏（计划 §4.2 编辑器行）。
const CodemirrorSqlEditor = lazy(() => import('../../features/code-editor/codemirror-sql-editor'));

const SAMPLE_SQL = [
  'SELECT metric_name, COUNT(*) AS cnt',
  'FROM metric_query_log',
  "WHERE dt >= '2026-12-01'",
  'GROUP BY metric_name',
  'ORDER BY cnt DESC',
  'LIMIT 20;',
].join('\n');

function EditorFallback() {
  return (
    <div className={styles.fallback}>
      <Spin aria-label={t('common.loading')} />
    </div>
  );
}

// P0 spike 页（ADR-0003 证据页）：CodeMirror 6 的 SQL 渲染与编辑；P2 由真实 SQL/提示词编辑切片替代。
export default function EditorSpikePage() {
  const [value, setValue] = useState(SAMPLE_SQL);

  return (
    <main className={styles.page}>
      <Typography.Title level={3}>{t('editor-spike.heading')}</Typography.Title>
      <Typography.Paragraph type="secondary">{t('editor-spike.description')}</Typography.Paragraph>
      <Card variant="outlined" title={t('editor-spike.cm6.label')} className={styles['editor-card']}>
        <Suspense fallback={<EditorFallback />}>
          <CodemirrorSqlEditor value={value} onChange={setValue} />
        </Suspense>
      </Card>
    </main>
  );
}
