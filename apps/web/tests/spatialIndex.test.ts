import { CRDTStore } from '@syncboard/crdt';
import { describe, expect, it } from 'vitest';
import { CanvasSpatialIndex } from '../src/canvas/spatialIndex';
import { seedStressTestElements } from '../src/canvas/stressSeed';

describe('CanvasSpatialIndex (RBush R-tree)', () => {
  it('culls 1,500 elements efficiently for a viewport query', () => {
    const store = new CRDTStore('spatial-test');
    seedStressTestElements(store, 1500);

    const index = new CanvasSpatialIndex();
    index.rebuild(store.getElements());

    expect(index.getTotalCount()).toBe(1500);

    const visible = index.queryViewport({ minX: 0, minY: 0, maxX: 900, maxY: 600 });
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(120);
  });

  it('returns topmost element in Z-order on hitTestPoint', () => {
    const store = new CRDTStore('z-hit');
    store.createElement({
      id: 'bottom',
      kind: 'rect',
      zIndex: 'a0',
      props: { x: 0, y: 0, width: 200, height: 200 },
    });
    store.createElement({
      id: 'top',
      kind: 'rect',
      zIndex: 'a1',
      props: { x: 50, y: 50, width: 100, height: 100 },
    });

    const index = new CanvasSpatialIndex();
    index.rebuild(store.getElements());

    expect(index.hitTestPoint({ x: 80, y: 80 })?.id).toBe('top');
    expect(index.hitTestPoint({ x: 20, y: 20 })?.id).toBe('bottom');
    expect(index.hitTestPoint({ x: 400, y: 400 })).toBeNull();
  });

  it('allows clicking inner nodes inside a vpc_group container', () => {
    const store = new CRDTStore('vpc-hit');
    store.createElement({
      id: 'vpc',
      kind: 'arch_node',
      zIndex: 'a5', // even if vpc is on top in Z-order
      props: { archKind: 'vpc_group', x: 0, y: 0, width: 400, height: 300 },
    });
    store.createElement({
      id: 'svc',
      kind: 'arch_node',
      zIndex: 'a0',
      props: { archKind: 'microservice', x: 100, y: 100, width: 196, height: 68 },
    });

    const index = new CanvasSpatialIndex();
    index.rebuild(store.getElements());

    expect(index.hitTestPoint({ x: 180, y: 130 })?.id).toBe('svc');
    expect(index.hitTestPoint({ x: 0, y: 150 })?.id).toBe('vpc'); // border hits VPC
  });

  it('hit-tests triangle and star polygons accurately', () => {
    const store = new CRDTStore('poly-hit');
    store.createElement({
      id: 'tri',
      kind: 'triangle',
      props: { x: 0, y: 0, width: 100, height: 100 },
    });
    store.createElement({
      id: 'star',
      kind: 'star',
      props: { x: 200, y: 0, width: 100, height: 100 },
    });

    const index = new CanvasSpatialIndex();
    index.rebuild(store.getElements());

    expect(index.hitTestPoint({ x: 50, y: 75 })?.id).toBe('tri');
    expect(index.hitTestPoint({ x: 5, y: 5 })).toBeNull();
    expect(index.hitTestPoint({ x: 250, y: 55 })?.id).toBe('star');
  });
});
