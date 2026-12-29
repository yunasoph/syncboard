function perpendicularDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
  const projX = ax + Math.max(0, Math.min(1, t)) * dx;
  const projY = ay + Math.max(0, Math.min(1, t)) * dy;
  return Math.hypot(px - projX, py - projY);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Iterative Ramer-Douglas-Peucker freehand stroke simplification.
 * Reduces payload size substantially (~65-85% on typical mouse/touch strokes)
 * while preserving endpoints and perceptual curve shape.
 */
export function simplifyStrokeRDP(
  points: readonly [number, number][],
  epsilon = 2.0,
): [number, number][] {
  const len = points.length;
  if (len <= 2) {
    return points.map(([x, y]) => [round2(x), round2(y)]);
  }

  const keep = new Uint8Array(len);
  keep[0] = 1;
  keep[len - 1] = 1;

  const stack: Array<[number, number]> = [[0, len - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;

    const a = points[start]!;
    const b = points[end]!;
    let maxDist = -1;
    let splitIdx = start;

    for (let i = start + 1; i < end; i += 1) {
      const p = points[i]!;
      const dist = perpendicularDistance(p[0], p[1], a[0], a[1], b[0], b[1]);
      if (dist > maxDist) {
        maxDist = dist;
        splitIdx = i;
      }
    }

    if (maxDist > epsilon) {
      keep[splitIdx] = 1;
      stack.push([start, splitIdx], [splitIdx, end]);
    }
  }

  const result: [number, number][] = [];
  for (let i = 0; i < len; i += 1) {
    if (keep[i] === 1) {
      const p = points[i]!;
      result.push([round2(p[0]), round2(p[1])]);
    }
  }
  return result;
}

/**
 * Traces a smooth quadratic Bézier path through simplified freehand points.
 */
export function traceSmoothStroke(
  ctx: CanvasRenderingContext2D,
  points: readonly [number, number][],
): void {
  if (points.length === 0) return;
  const first = points[0]!;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);

  if (points.length === 1) {
    ctx.lineTo(first[0] + 0.1, first[1]);
    return;
  }

  if (points.length === 2) {
    const second = points[1]!;
    ctx.lineTo(second[0], second[1]);
    return;
  }

  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i]!;
    const next = points[i + 1]!;
    const midX = (curr[0] + next[0]) * 0.5;
    const midY = (curr[1] + next[1]) * 0.5;
    ctx.quadraticCurveTo(curr[0], curr[1], midX, midY);
  }

  const last = points[points.length - 1]!;
  ctx.lineTo(last[0], last[1]);
}

export function distanceToPolyline(
  px: number,
  py: number,
  points: readonly [number, number][],
): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) {
    const p = points[0]!;
    return Math.hypot(px - p[0], py - p[1]);
  }
  let min = Infinity;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const d = perpendicularDistance(px, py, a[0], a[1], b[0], b[1]);
    if (d < min) min = d;
  }
  return min;
}
