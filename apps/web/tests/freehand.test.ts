import { describe, expect, it } from 'vitest';
import { distanceToPolyline, simplifyStrokeRDP } from '../src/canvas/freehand';

describe('Ramer-Douglas-Peucker freehand simplification', () => {
  it('reduces dense smooth strokes by >70% while keeping start/end intact', () => {
    const raw: [number, number][] = [];
    for (let i = 0; i < 200; i += 1) {
      const t = i / 199;
      raw.push([t * 400, Math.sin(t * Math.PI * 2) * 30 + (i % 2) * 0.25]);
    }

    const simplified = simplifyStrokeRDP(raw, 2.0);
    expect(simplified.length).toBeLessThan(raw.length * 0.3);
    expect(simplified[0]).toEqual([0, 0]);
    expect(simplified[simplified.length - 1]![0]).toBeCloseTo(400, 1);
  });

  it('collapses collinear points down to 2 endpoints', () => {
    const line: [number, number][] = Array.from({ length: 50 }, (_, i) => [i * 10, i * 5]);
    const simplified = simplifyStrokeRDP(line, 0.5);
    expect(simplified).toEqual([
      [0, 0],
      [490, 245],
    ]);
  });

  it('computes accurate point-to-polyline distance', () => {
    const poly: [number, number][] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    expect(distanceToPolyline(50, 12, poly)).toBeCloseTo(12, 5);
    expect(distanceToPolyline(95, 50, poly)).toBeCloseTo(5, 5);
  });
});
