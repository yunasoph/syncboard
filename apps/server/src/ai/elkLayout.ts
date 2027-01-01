import type { CRDTElement } from '@syncboard/crdt';
import ELK from 'elkjs/lib/elk.bundled.js';
import type { AiDiagramGraph, AiDiagramNode } from './schema.js';

export interface LaidOutElementSpec {
  id: string;
  kind: CRDTElement['kind'];
  props: Record<string, unknown>;
}

const STICKY_PALETTE = ['#ffe45c', '#c7f9e8', '#ffd6d6', '#e5dbff', '#dbeafe'] as const;

const elk = new ELK();

function getNodeSize(kind: AiDiagramNode['kind']): { width: number; height: number } {
  if (kind === 'sticky') return { width: 192, height: 112 };
  if (kind === 'rect') return { width: 184, height: 72 };
  if (kind === 'diamond') return { width: 164, height: 96 };
  return { width: 196, height: 68 };
}

function choosePorts(
  src: { x: number; y: number; width: number; height: number },
  tgt: { x: number; y: number; width: number; height: number },
): { sourcePort: 'n' | 's' | 'e' | 'w'; targetPort: 'n' | 's' | 'e' | 'w' } {
  const scx = src.x + src.width / 2;
  const scy = src.y + src.height / 2;
  const tcx = tgt.x + tgt.width / 2;
  const tcy = tgt.y + tgt.height / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourcePort: 'e', targetPort: 'w' }
      : { sourcePort: 'w', targetPort: 'e' };
  }
  return dy >= 0
    ? { sourcePort: 's', targetPort: 'n' }
    : { sourcePort: 'n', targetPort: 's' };
}

function nodeToSpec(
  node: AiDiagramNode,
  elementId: string,
  rect: { x: number; y: number; width: number; height: number },
  idx: number,
): LaidOutElementSpec {
  if (node.kind === 'sticky') {
    return {
      id: elementId,
      kind: 'sticky',
      props: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: rect.width,
        height: rect.height,
        rotation: 0,
        noteColor: node.noteColor || STICKY_PALETTE[idx % STICKY_PALETTE.length],
        text: node.label,
      },
    };
  }
  if (node.kind === 'rect') {
    return {
      id: elementId,
      kind: 'rect',
      props: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: rect.width,
        height: rect.height,
        cornerRadius: 12,
        stroke: '#4438d6',
        fill: '#eef0ff',
        strokeWidth: 2,
        text: node.label,
      },
    };
  }
  if (node.kind === 'diamond') {
    return {
      id: elementId,
      kind: 'diamond',
      props: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: rect.width,
        height: rect.height,
        stroke: '#d97706',
        fill: '#fef3c7',
        strokeWidth: 2,
        text: node.label,
      },
    };
  }
  return {
    id: elementId,
    kind: 'arch_node',
    props: {
      archKind: node.kind,
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: rect.width,
      height: rect.height,
      label: node.label,
      techTag: node.techTag ?? '',
      metric: node.metric ?? '',
    },
  };
}

function layoutGridColumns(
  graph: AiDiagramGraph,
  origin: { x: number; y: number },
  runId: string,
): LaidOutElementSpec[] {
  const groups =
    graph.groups.length > 0
      ? graph.groups
      : [
          { id: 'col-1', label: 'Backlog', kind: 'frame' as const },
          { id: 'col-2', label: 'In Progress', kind: 'frame' as const },
          { id: 'col-3', label: 'Done', kind: 'frame' as const },
        ];

  const colWidth = 264;
  const colGap = 32;
  const padX = 18;
  const headerH = 52;
  const cardH = 104;
  const cardGap = 16;

  const byGroup = new Map<string, AiDiagramNode[]>();
  for (const g of groups) byGroup.set(g.id, []);
  graph.nodes.forEach((node, idx) => {
    const targetGroup =
      node.groupId && byGroup.has(node.groupId) ? node.groupId : groups[idx % groups.length]!.id;
    byGroup.get(targetGroup)!.push(node);
  });

  let maxCards = 1;
  for (const list of byGroup.values()) {
    if (list.length > maxCards) maxCards = list.length;
  }
  const colHeight = Math.max(300, headerH + maxCards * (cardH + cardGap) + 20);

  const elements: LaidOutElementSpec[] = [];
  const childSpecs: LaidOutElementSpec[] = [];

  groups.forEach((group, colIdx) => {
    const gx = Math.round(origin.x + colIdx * (colWidth + colGap));
    const gy = Math.round(origin.y);
    elements.push({
      id: `ai-${runId}-grp-${group.id}`,
      kind: 'frame',
      props: {
        x: gx,
        y: gy,
        width: colWidth,
        height: colHeight,
        title: group.label,
        fill: 'rgba(247, 248, 252, 0.75)',
        stroke: '#cfd3e6',
      },
    });

    const items = byGroup.get(group.id) ?? [];
    items.forEach((node, rowIdx) => {
      const elId = `ai-${runId}-${node.id}`;
      childSpecs.push(
        nodeToSpec(
          node,
          elId,
          {
            x: gx + padX,
            y: gy + headerH + rowIdx * (cardH + cardGap),
            width: colWidth - padX * 2,
            height: cardH,
          },
          colIdx + rowIdx,
        ),
      );
    });
  });

  return [...elements, ...childSpecs];
}

export async function layoutSemanticGraphWithElk(
  graph: AiDiagramGraph,
  origin: { x: number; y: number } = { x: 80, y: 80 },
): Promise<{ elements: LaidOutElementSpec[]; layoutMs: number }> {
  const started = performance.now();
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  if (graph.layoutMode === 'grid_columns') {
    const elements = layoutGridColumns(graph, origin, runId);
    return {
      elements,
      layoutMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  const groupIds = new Set(graph.groups.map((g) => g.id));
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const direction = graph.layoutMode === 'layered_tb' ? 'DOWN' : 'RIGHT';

  interface ElkChild {
    id: string;
    width?: number;
    height?: number;
    x?: number;
    y?: number;
    layoutOptions?: Record<string, string>;
    children?: ElkChild[];
  }

  const topChildren: ElkChild[] = [];
  const groupChildrenMap = new Map<string, ElkChild[]>();

  for (const g of graph.groups) {
    const kids: ElkChild[] = [];
    groupChildrenMap.set(g.id, kids);
    topChildren.push({
      id: `grp:${g.id}`,
      layoutOptions: {
        'elk.padding': '[top=60,left=36,bottom=36,right=36]',
        'elk.layered.spacing.nodeNodeBetweenLayers': '116',
        'elk.spacing.nodeNode': '54',
      },
      children: kids,
    });
  }

  for (const n of graph.nodes) {
    const size = getNodeSize(n.kind);
    const elkNode: ElkChild = { id: n.id, width: size.width, height: size.height };
    if (n.groupId && groupIds.has(n.groupId)) {
      groupChildrenMap.get(n.groupId)!.push(elkNode);
    } else {
      topChildren.push(elkNode);
    }
  }

  // Drop empty groups so ELK doesn't render zero-size boxes.
  const filteredTop = topChildren.filter((c) => !c.id.startsWith('grp:') || (c.children && c.children.length > 0));

  const elkEdges = graph.edges.map((e, idx) => ({
    id: `e-${idx}`,
    sources: [e.sourceId],
    targets: [e.targetId],
  }));

  const laidOut = (await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.layered.spacing.nodeNodeBetweenLayers': '124',
      'elk.spacing.nodeNode': '56',
      'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
    },
    children: filteredTop,
    edges: elkEdges,
  })) as { children?: ElkChild[] };

  const containerSpecs: LaidOutElementSpec[] = [];
  const nodeSpecs: LaidOutElementSpec[] = [];
  const absRects = new Map<string, { x: number; y: number; width: number; height: number }>();
  const idMap = new Map<string, string>();
  let nodeIdx = 0;

  for (const child of laidOut.children ?? []) {
    if (child.id.startsWith('grp:')) {
      const rawGroupId = child.id.slice(4);
      const groupDef = graph.groups.find((g) => g.id === rawGroupId);
      if (!groupDef) continue;
      const gx = Math.round(origin.x + (child.x ?? 0));
      const gy = Math.round(origin.y + (child.y ?? 0));
      const gw = Math.round(child.width ?? 360);
      const gh = Math.round(child.height ?? 220);

      containerSpecs.push({
        id: `ai-${runId}-grp-${rawGroupId}`,
        kind: groupDef.kind === 'frame' ? 'frame' : 'arch_node',
        props:
          groupDef.kind === 'frame'
            ? {
                x: gx,
                y: gy,
                width: gw,
                height: gh,
                title: groupDef.label,
                fill: 'rgba(247, 248, 252, 0.72)',
                stroke: '#cfd3e6',
              }
            : {
                archKind: 'vpc_group',
                x: gx,
                y: gy,
                width: gw,
                height: gh,
                label: groupDef.label,
                techTag: groupDef.techTag ?? 'Private Subnet',
                metric: groupDef.metric ?? 'us-east-1',
              },
      });

      for (const grand of child.children ?? []) {
        const nodeDef = nodeMap.get(grand.id);
        if (!nodeDef) continue;
        const size = getNodeSize(nodeDef.kind);
        const rect = {
          x: gx + (grand.x ?? 0),
          y: gy + (grand.y ?? 0),
          width: grand.width ?? size.width,
          height: grand.height ?? size.height,
        };
        const elId = `ai-${runId}-${nodeDef.id}`;
        idMap.set(nodeDef.id, elId);
        absRects.set(nodeDef.id, rect);
        nodeSpecs.push(nodeToSpec(nodeDef, elId, rect, nodeIdx));
        nodeIdx += 1;
      }
    } else {
      const nodeDef = nodeMap.get(child.id);
      if (!nodeDef) continue;
      const size = getNodeSize(nodeDef.kind);
      const rect = {
        x: origin.x + (child.x ?? 0),
        y: origin.y + (child.y ?? 0),
        width: child.width ?? size.width,
        height: child.height ?? size.height,
      };
      const elId = `ai-${runId}-${nodeDef.id}`;
      idMap.set(nodeDef.id, elId);
      absRects.set(nodeDef.id, rect);
      nodeSpecs.push(nodeToSpec(nodeDef, elId, rect, nodeIdx));
      nodeIdx += 1;
    }
  }

  const edgeSpecs: LaidOutElementSpec[] = [];
  graph.edges.forEach((edge, idx) => {
    const srcElId = idMap.get(edge.sourceId);
    const tgtElId = idMap.get(edge.targetId);
    const srcRect = absRects.get(edge.sourceId);
    const tgtRect = absRects.get(edge.targetId);
    if (!srcElId || !tgtElId || !srcRect || !tgtRect) return;

    const { sourcePort, targetPort } = choosePorts(srcRect, tgtRect);
    edgeSpecs.push({
      id: `ai-${runId}-edge-${idx}`,
      kind: 'arrow',
      props: {
        start: { x: Math.round(srcRect.x + srcRect.width / 2), y: Math.round(srcRect.y + srcRect.height / 2) },
        end: { x: Math.round(tgtRect.x + tgtRect.width / 2), y: Math.round(tgtRect.y + tgtRect.height / 2) },
        sourceId: srcElId,
        sourcePort,
        targetId: tgtElId,
        targetPort,
        routing: edge.routing ?? 'curved',
        endArrow: true,
        animated: edge.animated ?? true,
        label: edge.label ?? '',
        stroke: '#5a5e8a',
        strokeWidth: 2,
        strokeStyle: (edge.animated ?? true) ? 'dashed' : 'solid',
      },
    });
  });

  return {
    elements: [...containerSpecs, ...nodeSpecs, ...edgeSpecs],
    layoutMs: Math.round((performance.now() - started) * 100) / 100,
  };
}
