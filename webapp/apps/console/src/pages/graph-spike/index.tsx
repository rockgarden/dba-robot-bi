import type { GraphData } from '@antv/g6';
import { Card, Typography } from 'antd';
import GraphCanvas from '../../features/graph-canvas/graph-canvas';
import { t } from '../../shared/i18n';
import styles from './graph-spike.module.css';

// 模型关系形状的样例数据：主题域 → 模型 → 指标/维度（只读概览，与 P4b 形态一致）
const SAMPLE_DATA: GraphData = {
  nodes: [
    { id: 'domain', label: '主题域：交易' },
    { id: 'model-order', label: '模型：订单' },
    { id: 'model-user', label: '模型：用户' },
    { id: 'metric-amount', label: '指标：下单金额' },
    { id: 'metric-count', label: '指标：订单数' },
    { id: 'dim-date', label: '维度：日期' },
    { id: 'dim-region', label: '维度：区域' },
  ],
  edges: [
    { source: 'domain', target: 'model-order' },
    { source: 'domain', target: 'model-user' },
    { source: 'model-order', target: 'metric-amount' },
    { source: 'model-order', target: 'metric-count' },
    { source: 'model-user', target: 'metric-count' },
    { source: 'model-order', target: 'dim-date' },
    { source: 'model-order', target: 'dim-region' },
    { source: 'model-user', target: 'dim-region' },
  ],
};

// P0 spike 页（ADR-0002 证据页）：验证 G6 4.8 在 Vite 6 / React 19 / 严格 TS 下可封装、
// 可懒加载为独立 chunk，自定义节点与 dagre 布局可用；P4b 由真实概览画布替代。
export default function GraphSpikePage() {
  return (
    <main className={styles.page}>
      <Typography.Title level={3}>{t('graph-spike.heading')}</Typography.Title>
      <Typography.Paragraph type="secondary">{t('graph-spike.description')}</Typography.Paragraph>
      <Card variant="outlined" className={styles['canvas-card']}>
        <GraphCanvas data={SAMPLE_DATA} />
      </Card>
      <Typography.Paragraph type="secondary" className={styles.hint}>
        {t('graph-spike.hint')}
      </Typography.Paragraph>
    </main>
  );
}
