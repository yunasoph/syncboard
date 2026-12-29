import { CRDTStore } from '@syncboard/crdt';
import { describe, expect, it } from 'vitest';
import {
  buildRoutedConnector,
  findNearestSnapPort,
  resolveConnector,
} from '../src/canvas/connectors';

describe('Smart connectors & magnetic anchor ports', () => {
  it('snaps to the nearest magnetic N/S/E/W port within threshold', () => {
    const store = new CRDTStore('snap');
    store.createElement({
      id: 'redis',
      kind: 'arch_node',
      props: { archKind: 'redis_cache', x: 100, y: 100, width: 200, height: 80 },
    });

    const snap = findNearestSnapPort({ x: 308, y: 142 }, store.getElements(), 25);
    expect(snap).not.toBeNull();
    expect(snap?.elementId).toBe('redis');
    expect(snap?.port).toBe('e');
    expect(snap?.position).toEqual({ x: 300, y: 140 });
  });

  it('tracks dragged nodes dynamically via sourceId/targetId bindings', () => {
    const store = new CRDTStore('track');
    store.createElement({
      id: 'a',
      kind: 'arch_node',
      props: { archKind: 'client', x: 0, y: 0, width: 100, height: 60 },
    });
    store.createElement({
      id: 'b',
      kind: 'arch_node',
      props: { archKind: 'api_gateway', x: 300, y: 0, width: 100, height: 60 },
    });
    store.createElement({
      id: 'edge',
      kind: 'arrow',
      props: {
        start: { x: 0, y: 0 },
        end: { x: 0, y: 0 },
        sourceId: 'a',
        sourcePort: 'e',
        targetId: 'b',
        targetPort: 'w',
        routing: 'elbow',
      },
    });

    // Move target node b
    store.updateElementProps('b', { x: 450, y: 200 });
    const byId = new Map(store.getElements().map((e) => [e.id, e]));
    const routed = resolveConnector(byId.get('edge')!, byId);

    expect(routed.start).toEqual({ x: 100, y: 30 });
    expect(routed.end).toEqual({ x: 450, y: 230 });
    expect(routed.polyline.length).toBeGreaterThanOrEqual(4);
  });

  it('builds orthogonal segments for elbow routing', () => {
    const routed = buildRoutedConnector(
      { x: 0, y: 0 },
      { x: 200, y: 120 },
      'elbow',
      { x: 1, y: 0 },
      { x: -1, y: 0 },
    );

    for (let i = 0; i < routed.polyline.length - 1; i += 1) {
      const a = routed.polyline[i]!;
      const b = routed.polyline[i + 1]!;
      const isHorizontal = Math.abs(a.y - b.y) < 0.001;
      const isVertical = Math.abs(a.x - b.x) < 0.001;
      expect(isHorizontal || isVertical).toBe(true);
    }
  });
});
