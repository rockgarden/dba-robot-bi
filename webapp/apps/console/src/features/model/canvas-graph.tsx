// 模型语义画布封装(切片 p4b-1;G6 4 命令式 API,React 19 ref+effect 挂载,spike 同款模式;
// 与 features/graph-canvas 的差异:四类节点分色+节点/边点击回调,只读 modes 不变)。
import G6, { Graph, type GraphData } from '@antv/g6';
import { useEffect, useRef } from 'react';
import type { CanvasEdgeDatum, CanvasNodeDatum } from './model-logic';

export interface CanvasGraphProps {
  nodes: CanvasNodeDatum[];
  edges: CanvasEdgeDatum[];
  height?: number;
  onNodeClick?: (node: CanvasNodeDatum) => void;
  /** join 关系边点击(relaId 唯一回调入口;树边无 relaId 不触发)。 */
  onEdgeClick?: (edge: CanvasEdgeDatum) => void;
}

// canvas 2d context 不识别 CSS 变量,只能字面量色值(graph-canvas 同款约束);
// 四类语义色:域蓝/模型紫/维度青/指标橙。
const NODE_FILL: Record<CanvasNodeDatum['nodeType'], string> = {
  domain: '#1677ff',
  model: '#722ed1',
  dimension: '#13c2c2',
  metric: '#fa8c16',
};

G6.registerNode('s2-model-node', {
  draw(cfg, group) {
    const g = group!;
    const nodeType = (cfg as { nodeType?: CanvasNodeDatum['nodeType'] }).nodeType ?? 'model';
    const label = String(cfg?.label ?? cfg?.id ?? '');
    const width = Math.min(160, Math.max(90, label.length * 13 + 24));
    const shape = g.addShape('rect', {
      attrs: {
        x: -width / 2,
        y: -16,
        width,
        height: 32,
        fill: NODE_FILL[nodeType] ?? '#722ed1',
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
        fill: '#fff',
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
    const data: GraphData = { nodes: nodes as GraphData['nodes'], edges: edges as GraphData['edges'] };
    const graph = new Graph({
      container,
      width: container.clientWidth,
      height,
      layout: { type: 'dagre', rankdir: 'LR', nodesep: 18, ranksep: 70 },
      defaultNode: { type: 's2-model-node' },
      defaultEdge: {
        type: 'polyline',
        style: { stroke: '#bfbfbf', endArrow: true },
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
    return () => {
      graph.destroy();
      graphRef.current = null;
    };
  }, [nodes, edges, height]);

  return <div ref={containerRef} style={{ height, width: '100%' }} />;
}
