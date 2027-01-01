import { CRDTStore, type CRDTElement } from '@syncboard/crdt';
import RBush from 'rbush';

interface SpatialItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  el: CRDTElement;
}

const ELEMENT_COUNT = 1_500;
const WORLD_W = 6_400;
const WORLD_H = 4_400;
const FRAMES = 1_000;
const VIEW_W = 1_280;
const VIEW_H = 800;

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]! * 10_000) / 10_000;
}

function getBox(el: CRDTElement): { minX: number; minY: number; maxX: number; maxY: number } {
  const x = Number(el.props['x']?.value ?? 0);
  const y = Number(el.props['y']?.value ?? 0);
  const w = Number(el.props['width']?.value ?? 160);
  const h = Number(el.props['height']?.value ?? 80);
  return { minX: x, minY: y, maxX: x + w, maxY: y + h };
}

function simulateDrawPrep(el: CRDTElement): number {
  // Lightweight per-element geometry work mimicking Canvas 2D transform + style lookup
  const b = getBox(el);
  const cx = (b.minX + b.maxX) * 0.5;
  const cy = (b.minY + b.maxY) * 0.5;
  return Math.hypot(cx, cy) + (b.maxX - b.minX);
}

function main() {
  const store = new CRDTStore('stress-bench');
  const writeDurationsMs: number[] = [];
  const kinds: Array<CRDTElement['kind']> = ['rect', 'ellipse', 'diamond', 'sticky', 'arch_node'];

  // Deterministic seeded PRNG for reproducible numbers
  let seed = 0x51a7b0a2;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  for (let i = 0; i < ELEMENT_COUNT; i += 1) {
    const kind = kinds[i % kinds.length]!;
    const x = Math.round(rand() * (WORLD_W - 220));
    const y = Math.round(rand() * (WORLD_H - 140));
    const w = kind === 'arch_node' ? 196 : 140 + Math.round(rand() * 60);
    const h = kind === 'arch_node' ? 68 : 84 + Math.round(rand() * 44);

    const t0 = performance.now();
    store.createElement({
      id: `el-${i}`,
      kind,
      props: { x, y, width: w, height: h, stroke: '#1b1d4d', label: `Item ${i}` },
    });
    writeDurationsMs.push(performance.now() - t0);
  }

  for (let i = 0; i < 500; i += 1) {
    const t0 = performance.now();
    store.updateElementProps(`el-${i}`, { x: Math.round(rand() * (WORLD_W - 220)) });
    writeDurationsMs.push(performance.now() - t0);
  }

  writeDurationsMs.sort((a, b) => a - b);

  const elements = store.getElements();
  const tree = new RBush<SpatialItem>();
  const items: SpatialItem[] = elements.map((el) => {
    const b = getBox(el);
    return { ...b, el };
  });
  const indexBuildStart = performance.now();
  tree.load(items);
  const indexBuildMs = Math.round((performance.now() - indexBuildStart) * 100) / 100;

  // Sweep camera across 1,000 pan/zoom frames
  const viewports = Array.from({ length: FRAMES }, (_, f) => {
    const t = f / FRAMES;
    const zoom = 0.65 + 0.9 * Math.sin(t * Math.PI * 3) * 0.5 + 0.45;
    const vw = VIEW_W / zoom;
    const vh = VIEW_H / zoom;
    const minX = (WORLD_W - vw) * (0.5 + 0.48 * Math.cos(t * Math.PI * 6));
    const minY = (WORLD_H - vh) * (0.5 + 0.48 * Math.sin(t * Math.PI * 4));
    return { minX, minY, maxX: minX + vw, maxY: minY + vh };
  });

  // 1) Brute-force full traversal (no culling)
  let bruteChecksum = 0;
  const bruteStart = performance.now();
  for (let f = 0; f < FRAMES; f += 1) {
    for (let i = 0; i < elements.length; i += 1) {
      bruteChecksum += simulateDrawPrep(elements[i]!);
    }
  }
  const bruteTotalMs = performance.now() - bruteStart;

  // 2) RBush R-tree viewport culling
  let rtreeChecksum = 0;
  let visibleSum = 0;
  const rtreeStart = performance.now();
  for (let f = 0; f < FRAMES; f += 1) {
    const visible = tree.search(viewports[f]!);
    visibleSum += visible.length;
    for (let i = 0; i < visible.length; i += 1) {
      rtreeChecksum += simulateDrawPrep(visible[i]!.el);
    }
  }
  const rtreeTotalMs = performance.now() - rtreeStart;

  const avgBruteMs = bruteTotalMs / FRAMES;
  const avgRtreeMs = rtreeTotalMs / FRAMES;
  const avgVisible = Math.round(visibleSum / FRAMES);
  const speedup = Math.round((avgBruteMs / Math.max(avgRtreeMs, 0.0001)) * 100) / 100;

  console.log('\n=== 1,500-Element CRDT Write & RBush R-Tree Culling Benchmark ===');
  console.log(
    JSON.stringify(
      {
        elements: ELEMENT_COUNT,
        worldSize: `${WORLD_W}x${WORLD_H}`,
        frames: FRAMES,
        localWriteLatencyMs: {
          p50: percentile(writeDurationsMs, 50),
          p95: percentile(writeDurationsMs, 95),
          p99: percentile(writeDurationsMs, 99),
        },
        rtreeBuildMs: indexBuildMs,
        avgVisiblePerFrame: avgVisible,
        cullingRatioPct: Math.round((1 - avgVisible / ELEMENT_COUNT) * 1000) / 10,
        withoutCullingAvgFrameMs: Math.round(avgBruteMs * 1000) / 1000,
        withRtreeAvgFrameMs: Math.round(avgRtreeMs * 1000) / 1000,
        speedupFactor: `${speedup}x`,
        checksumGuard: bruteChecksum > 0 && rtreeChecksum > 0,
      },
      null,
      2,
    ),
  );
}

main();
