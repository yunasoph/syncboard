import type { CRDTStore } from '@syncboard/crdt';
import { ARCH_NODE_CATALOG } from '../nodes/catalog';
import { STICKY_COLORS } from './elementModels';

/**
 * Generates `count` mixed elements (architecture nodes, attached connectors,
 * sticky notes, shapes, freehand strokes, text labels, and frames) across a
 * structured multi-cluster grid in a single undoable CRDT batch.
 */
export function seedStressTestElements(store: CRDTStore, count = 1500): void {
  const batchId = `stress-seed-${count}`;
  const cols = 38;
  const cellW = 240;
  const cellH = 140;
  const archKinds = ARCH_NODE_CATALOG.filter((d) => !d.isContainer);
  let created = 0;

  // Sprinkle frames across clusters first
  const frameCount = Math.min(12, Math.floor(count / 120));
  for (let f = 0; f < frameCount && created < count; f += 1) {
    const fc = f % 4;
    const fr = Math.floor(f / 4);
    store.createElement({
      id: `stress-frame-${f}`,
      kind: 'frame',
      batchId,
      props: {
        x: fc * 2280 - 40,
        y: fr * 1820 - 50,
        width: 2180,
        height: 1700,
        title: `Cluster ${f + 1} · Region Zone`,
        stroke: '#656b92',
        fill: 'transparent',
      },
    });
    created += 1;
  }

  const placedNodes: string[] = [];

  for (let i = 0; created < count; i += 1) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = col * cellW;
    const y = row * cellH;
    const bucket = i % 10;

    if (bucket < 3) {
      const def = archKinds[i % archKinds.length]!;
      const id = `stress-node-${i}`;
      store.createElement({
        id,
        kind: 'arch_node',
        batchId,
        props: {
          archKind: def.kind,
          x,
          y,
          width: 196,
          height: 68,
          label: `${def.title} #${i}`,
          techTag: def.defaultTechTag,
          metric: `${(i % 9) + 1}.${i % 9}ms`,
        },
      });
      placedNodes.push(id);
      created += 1;

      // Connect every other pair of nodes with a smart connector
      if (placedNodes.length >= 2 && i % 2 === 0 && created < count) {
        const prevId = placedNodes[placedNodes.length - 2]!;
        store.createElement({
          id: `stress-arrow-${i}`,
          kind: 'arrow',
          batchId,
          props: {
            start: { x: 0, y: 0 },
            end: { x: 100, y: 0 },
            sourceId: prevId,
            sourcePort: 'e',
            targetId: id,
            targetPort: 'w',
            routing: i % 4 === 0 ? 'elbow' : 'curved',
            endArrow: true,
            animated: false,
            stroke: '#656b92',
            strokeWidth: 2,
            strokeStyle: 'solid',
          },
        });
        created += 1;
      }
    } else if (bucket < 5) {
      store.createElement({
        id: `stress-sticky-${i}`,
        kind: 'sticky',
        batchId,
        props: {
          x,
          y,
          width: 170,
          height: 92,
          noteColor: STICKY_COLORS[i % STICKY_COLORS.length],
          rotation: ((i % 5) - 2) * 0.015,
          text: `Note ${i}: p99 target < 40ms`,
        },
      });
      created += 1;
    } else if (bucket === 5) {
      store.createElement({
        id: `stress-rect-${i}`,
        kind: 'rect',
        batchId,
        props: {
          x,
          y,
          width: 160,
          height: 84,
          stroke: '#4655f5',
          fill: '#eef0ff',
          strokeWidth: 2,
          text: `Rect ${i}`,
        },
      });
      created += 1;
    } else if (bucket === 6) {
      store.createElement({
        id: `stress-ellipse-${i}`,
        kind: 'ellipse',
        batchId,
        props: {
          x,
          y,
          width: 140,
          height: 82,
          stroke: '#0fae86',
          fill: '#e1f8f1',
          strokeWidth: 2,
          text: `Pool ${i}`,
        },
      });
      created += 1;
    } else if (bucket === 7) {
      store.createElement({
        id: `stress-diamond-${i}`,
        kind: 'diamond',
        batchId,
        props: {
          x,
          y,
          width: 150,
          height: 88,
          stroke: '#f2a20c',
          fill: '#fef3c7',
          strokeWidth: 2,
          text: `Gate ${i}`,
        },
      });
      created += 1;
    } else if (bucket === 8) {
      const pts: [number, number][] = [];
      for (let s = 0; s < 10; s += 1) {
        pts.push([x + s * 16, y + 40 + Math.sin(s * 0.8 + i) * 22]);
      }
      store.createElement({
        id: `stress-ink-${i}`,
        kind: 'freehand',
        batchId,
        props: {
          points: pts,
          stroke: i % 16 === 8 ? '#ff6b6b' : '#4655f5',
          strokeWidth: 3,
          isHighlighter: false,
        },
      });
      created += 1;
    } else {
      store.createElement({
        id: `stress-text-${i}`,
        kind: 'text',
        batchId,
        props: {
          x,
          y: y + 26,
          width: 180,
          height: 36,
          fontSize: 16,
          text: `Shard Label #${i}`,
          stroke: '#1b2150',
        },
      });
      created += 1;
    }
  }
}
