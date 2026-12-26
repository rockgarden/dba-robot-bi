import G6, { Graph, type GraphData } from '@antv/g6';
import { useEffect, useRef } from 'react';

/**
 * 只读概览画布封装（P0 spike，ADR-0002）：G6 4 为命令式 DOM 库、不依赖 React 版本，
 * React 19 下用 ref + effect 挂载/销毁即可，StrictMode 双挂载依赖 destroy 清理。
 * P4b 再把旧工程 CustomNodeRegister 的节点绘制抽为纯模块复用（计划 §4.2），
 * 本组件仅用最小自定义节点证明 registerNode 的 API 面在新栈下可用。
 */
export interface GraphCanvasProps {
  data: GraphData;
  /** 画布高度（px），宽度取容器实际宽度 */
  height?: number;
  /** graph.render() 完成后回调，值为渲染耗时（ms），供 spike 记录加载性能 */
  onReady?: (renderMs: number) => void;
}

// 自定义节点（spike 最小版）：圆角矩形 + 居中文本，证明自定义绘制在新栈可用
G6.registerNode('console-overview-node', {
  draw(cfg, group) {
    const g = group!;
    const label = String(cfg?.label ?? cfg?.id ?? '');
    const shape = g.addShape('rect', {
      attrs: {
        x: -70,
        y: -18,
        width: 140,
        height: 36,
        fill: '#1677ff',
        radius: 6,
        stroke: '#0958d9',
      },
      name: `node-rect-${String(cfg?.id ?? '')}`,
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
      name: `node-label-${String(cfg?.id ?? '')}`,
    });
    return shape;
  },
});

export default function GraphCanvas({ data, height = 420, onReady }: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Graph | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const start = performance.now();
    const graph = new Graph({
      container,
      width: container.clientWidth,
      height,
      // dagre 由 @antv/g6 内置（@antv/layout），无需额外安装
      layout: { type: 'dagre', rankdir: 'LR', nodesep: 24, ranksep: 64 },
      defaultNode: { type: 'console-overview-node' },
      defaultEdge: {
        type: 'polyline',
        // 注意：G6 画在 canvas 上，CSS 变量在 canvas 2d context 无效，这里只能用字面量色值
        style: { stroke: '#bfbfbf', endArrow: true },
      },
      // 只读概览：仅画布拖拽与缩放，节点不可拖动（计划 §4.2「关系/字段编辑用表单抽屉」）
      modes: { default: ['drag-canvas', 'zoom-canvas'] },
      animate: false,
    });
    graph.data(data);
    graph.render();
    graphRef.current = graph;
    onReadyRef.current?.(Math.round(performance.now() - start));
    return () => {
      graph.destroy();
      graphRef.current = null;
    };
  }, [data, height]);

  return <div ref={containerRef} style={{ height, width: '100%' }} />;
}
