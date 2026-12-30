// 模型语义画布封装(切片 p4b-1;G6 4 命令式 API,React 19 ref+effect 挂载;
// 四类节点分色+标签省略号截断+ResizeObserver 自适应+主题边色适配+节点/边点击回调)。
import G6, { Graph, type GraphData } from '@antv/g6';
import { useEffect, useRef } from 'react';
import { useTheme } from '../../app/theme';
import type { CanvasEdgeDatum, CanvasNodeDatum } from './model-logic';

export interface CanvasGraphProps {
  nodes: CanvasNodeDatum[];
  edges: CanvasEdgeDatum[];
  height?: number;
  onNodeClick?: (node: CanvasNodeDatum) => void;
  /** join 关系边点击(relaId 唯一回调入口;树边无 relaId 不触发)。 */
  onEdgeClick?: (edge: CanvasEdgeDatum) => void;
}

// canvas 2d context 不识别 CSS 变量,采用与 Mockup 与图例严格一一对应的语义色值
const NODE_FILL: Record<CanvasNodeDatum['nodeType'], string> = {
  domain: '#0f766e',
  model: '#6d28d9',
  dimension: '#15803d',
  metric: '#d97706',
};

const MAX_LABEL_CHARS = 14;

function truncateLabel(raw: string): string {
  return raw.length > MAX_LABEL_CHARS ? `${raw.slice(0, MAX_LABEL_CHARS - 1)}…` : raw;
}

G6.registerNode('s2-model-node', {
  draw(cfg, group) {
    const g = group!;
    const nodeType = (cfg as { nodeType?: CanvasNodeDatum['nodeType'] }).nodeType ?? 'model';
    const rawLabel = String(cfg?.label ?? cfg?.id ?? '');
    const label = truncateLabel(rawLabel);
    const width = Math.min(180, Math.max(96, label.length * 12 + 24));
    const shape = g.addShape('rect', {
      attrs: {
        x: -width / 2,
        y: -16,
        width,
        height: 32,
        fill: NODE_FILL[nodeType] ?? '#6d28d9',
        radius: 6,
      },
      name: `s2-model-node-rect-${String(cfg?.id ?? '')}`,
    });
    g.addShape('text', {
      attrs: {
        text: label,
        x: 0,
        y: 0,
        textAlign: 'center',
        textBaseline: 'middle',
        fill: '#ffffff',
        fontSize: 12,
      },
      name: `s2-model-node-label-${String(cfg?.id ?? '')}`,
    });
    return shape;
  },
});

export default function CanvasGraph({
  nodes,
  edges,
  height = 480,
  onNodeClick,
  onEdgeClick,
}: CanvasGraphProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Graph | null>(null);
  // 回调走 ref,避免 data 不变时因回调新引用重建画布
  const handlersRef = useRef({ onNodeClick, onEdgeClick });
  handlersRef.current = { onNodeClick, onEdgeClick };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const edgeStroke = theme === 'dark' ? '#5c5852' : '#bfbfbf';
    const data: GraphData = { nodes: nodes as GraphData['nodes'], edges: edges as GraphData['edges'] };
    const graph = new Graph({
      container,
      width: Math.max(container.clientWidth, 320),
      height,
      layout: { type: 'dagre', rankdir: 'LR', nodesep: 18, ranksep: 70 },
      defaultNode: { type: 's2-model-node' },
      defaultEdge: {
        type: 'polyline',
        style: { stroke: edgeStroke, endArrow: true },
      },
      modes: { default: ['drag-canvas', 'zoom-canvas'] },
      animate: false,
    });
    graph.data(data);
    graph.render();
    graph.on('node:click', (event: { item: unknown }) => {
      const model = graph.findById((event.item as { get?: (key: string) => unknown })?.get?.('id') as string)?.getModel() as
        | (CanvasNodeDatum & { id: string })
        | undefined;
      if (model) {
        handlersRef.current.onNodeClick?.(model);
      }
    });
    graph.on('edge:click', (event: { item: unknown }) => {
      const model = graph.findById((event.item as { get?: (key: string) => unknown })?.get?.('id') as string)?.getModel() as
        | (CanvasEdgeDatum & { id?: string })
        | undefined;
      if (model?.relaId != null) {
        handlersRef.current.onEdgeClick?.(model);
      }
    });
    graphRef.current = graph;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (container.clientWidth > 0 && graphRef.current) {
          graphRef.current.changeSize(container.clientWidth, height);
        }
      });
      observer.observe(container);
    }

    return () => {
      observer?.disconnect();
      graph.destroy();
      graphRef.current = null;
    };
  }, [nodes, edges, height, theme]);

  return <div ref={containerRef} style={{ height, width: '100%' }} />;
}
