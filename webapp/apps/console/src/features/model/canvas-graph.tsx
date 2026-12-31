// 模型语义画布封装(切片 p4b-1;G6 4 命令式 API,React 19 ref+effect 挂载;
// 白卡节点对齐 Mockup 语义画布(240×104 卡片+类型色竖条+选中 primary 描边)
// +join 关系 primary 虚线边带 joinType 标签+fitView 初始/容器变化双适配
// (运行时走查 P1-1:此前无 fitView,节点被右侧详情栏裁切)+节点/边点击回调)。
// canvas 2d 不识别 CSS 变量,色值取自 tokens.css 双主题值,与图例严格一一对应。
import G6, { Graph, type GraphData } from '@antv/g6';
import { useEffect, useRef } from 'react';
import { useTheme } from '../../app/theme';
import { t, type MessageKey } from '../../shared/i18n';
import type { CanvasEdgeDatum, CanvasNodeDatum } from './model-logic';

export interface CanvasGraphProps {
  nodes: CanvasNodeDatum[];
  edges: CanvasEdgeDatum[];
  height?: number;
  /** 选中节点 id(右栏详情联动;仅逐节点更新描边,不重建画布/不动视口)。 */
  selectedId?: string | null;
  onNodeClick?: (node: CanvasNodeDatum) => void;
  /** join 关系边点击(relaId 唯一回调入口;树边无 relaId 不触发)。 */
  onEdgeClick?: (edge: CanvasEdgeDatum) => void;
}

interface CanvasPalette {
  /** 节点白卡底(--s2-color-bg-container)。 */
  nodeFill: string;
  /** 节点描边(--s2-color-border)。 */
  nodeBorder: string;
  /** 主标题文字(--s2-color-text-primary)。 */
  title: string;
  /** 次级文字(--s2-color-text-secondary)。 */
  muted: string;
  /** 选中描边/join 边(--s2-color-primary)。 */
  primary: string;
  /** 类型色竖条,与 .s2-model-legend-* 四色点一一对应。 */
  accent: Record<CanvasNodeDatum['nodeType'], string>;
}

const LIGHT_PALETTE: CanvasPalette = {
  nodeFill: '#fff',
  nodeBorder: '#e6e4df',
  title: '#272622',
  muted: '#6b675f',
  primary: '#0f766e',
  accent: {
    domain: '#0f766e',
    model: '#c026d3',
    dimension: '#4d7c0f',
    metric: '#b45309',
  },
};

const DARK_PALETTE: CanvasPalette = {
  nodeFill: '#1d1c1a',
  nodeBorder: '#33302c',
  title: '#e8e6e1',
  muted: '#948f87',
  primary: '#2dd4bf',
  accent: {
    domain: '#2dd4bf',
    model: '#e879f9',
    dimension: '#a3e635',
    metric: '#fbbf24',
  },
};

// draw 闭包读不到 React state,渲染前按主题写入模块级调色板
let palette = LIGHT_PALETTE;

const NODE_WIDTH = 240;
const NODE_HEIGHT = 104;
const MAX_LABEL_CHARS = 16;

function truncateLabel(raw: string): string {
  return raw.length > MAX_LABEL_CHARS ? `${raw.slice(0, MAX_LABEL_CHARS - 1)}…` : raw;
}

const SUB_LABEL_KEY: Record<
  Exclude<CanvasNodeDatum['nodeType'], 'model'>,
  MessageKey
> = {
  domain: 'model.canvas.legend.domain',
  dimension: 'model.canvas.legend.dimension',
  metric: 'model.canvas.legend.metric',
};

// 次行文案:model 节点带字段数(对齐 Mockup「N 维度 · N 指标」行),其余为类型名
function nodeSubLabel(cfg: { nodeType?: CanvasNodeDatum['nodeType']; count?: number }): string {
  const nodeType = cfg.nodeType ?? 'model';
  if (nodeType === 'model') {
    return cfg.count != null
      ? t('model.canvas.node.fields', { n: cfg.count })
      : t('model.canvas.legend.model');
  }
  return t(SUB_LABEL_KEY[nodeType]);
}

G6.registerNode('s2-model-node', {
  draw(cfg, group) {
    const g = group!;
    const nodeType = (cfg as { nodeType?: CanvasNodeDatum['nodeType'] }).nodeType ?? 'model';
    const selected = Boolean((cfg as { selected?: boolean }).selected);
    const label = truncateLabel(String(cfg?.label ?? cfg?.id ?? ''));
    const sub = nodeSubLabel(cfg as { nodeType?: CanvasNodeDatum['nodeType']; count?: number });
    const cardX = -NODE_WIDTH / 2;
    const cardY = -NODE_HEIGHT / 2;
    // 白卡(对齐 Mockup:240×104 rx12 card 底;选中 primary 2.5 描边)
    const shape = g.addShape('rect', {
      attrs: {
        x: cardX,
        y: cardY,
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        fill: palette.nodeFill,
        stroke: selected ? palette.primary : palette.nodeBorder,
        lineWidth: selected ? 2.5 : 1.2,
        radius: 12,
      },
      name: `s2-model-node-rect-${String(cfg?.id ?? '')}`,
    });
    // 左侧类型色竖条(保留四类分色语义)
    g.addShape('rect', {
      attrs: {
        x: cardX,
        y: cardY,
        width: 4,
        height: NODE_HEIGHT,
        fill: palette.accent[nodeType] ?? palette.accent.model,
        radius: [12, 0, 0, 12],
      },
      name: `s2-model-node-accent-${String(cfg?.id ?? '')}`,
    });
    g.addShape('text', {
      attrs: {
        text: label,
        x: cardX + 20,
        y: cardY + 26,
        textAlign: 'start',
        textBaseline: 'top',
        fill: selected ? palette.primary : palette.title,
        fontSize: 13,
        fontWeight: 600,
      },
      name: `s2-model-node-label-${String(cfg?.id ?? '')}`,
    });
    g.addShape('text', {
      attrs: {
        text: sub,
        x: cardX + 20,
        y: cardY + 52,
        textAlign: 'start',
        textBaseline: 'top',
        fill: palette.muted,
        fontSize: 11,
      },
      name: `s2-model-node-sub-${String(cfg?.id ?? '')}`,
    });
    return shape;
  },
});

export default function CanvasGraph({
  nodes,
  edges,
  height = 480,
  selectedId = null,
  onNodeClick,
  onEdgeClick,
}: CanvasGraphProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Graph | null>(null);
  // 回调走 ref,避免 data 不变时因回调新引用重建画布
  const handlersRef = useRef({ onNodeClick, onEdgeClick });
  handlersRef.current = { onNodeClick, onEdgeClick };
  // 选中 id 走 ref:重建画布时取当次值,又不进重建 deps
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
    const data: GraphData = {
      // G6 v4 GraphData['nodes'] 可选(undefined):props 恒为数组,空兜底后 map
      nodes: (nodes ?? []).map((n) => ({
        ...n,
        selected: n.id === selectedIdRef.current,
      })),
      edges: edges as GraphData['edges'],
    };
    const graph = new Graph({
      container,
      width: Math.max(container.clientWidth, 320),
      height,
      layout: { type: 'dagre', rankdir: 'LR', nodesep: 28, ranksep: 100 },
      defaultNode: { type: 's2-model-node' },
      // join 关系边对齐 Mockup:primary 曲线虚线(5 3)+白底标签;树边无 label 不显示
      defaultEdge: {
        type: 'cubic',
        style: { stroke: palette.primary, lineWidth: 2, lineDash: [5, 3], opacity: 0.65 },
        labelCfg: {
          style: { fill: palette.muted, fontSize: 11, fontFamily: 'monospace' },
          background: { fill: palette.nodeFill, stroke: palette.nodeBorder, radius: 6, padding: [2, 6] },
        },
      },
      modes: { default: ['drag-canvas', 'zoom-canvas'] },
      animate: false,
    });
    graph.data(data);
    graph.render();
    // 视口适配:全量节点收进可视区(右栏详情栏常驻,画布可用宽度被压缩)
    graph.fitView(24);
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
          // 容器尺寸变化(如右栏窄屏折叠)后重新适配,防节点再次溢出裁切
          graphRef.current.fitView(24);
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

  // 选中态联动:仅重绘受影响节点,不重建画布/不动已适配视口
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) {
      return;
    }
    nodes.forEach((n) => {
      const item = graph.findById(n.id);
      if (item) {
        graph.updateItem(item, { selected: n.id === selectedId });
      }
    });
  }, [selectedId, nodes]);

  return <div ref={containerRef} style={{ height, width: '100%' }} />;
}
