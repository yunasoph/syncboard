import type { CRDTElement } from '@syncboard/crdt';
import {
  canConnectTo,
  getArrowProps,
  getRect,
  rotatePoint,
} from './elementModels';
import type { AnchorPort, Bounds, ConnectorRouting, Point, SnapTarget } from './types';

export const ANCHOR_PORTS: readonly AnchorPort[] = ['n', 'e', 's', 'w'];

export interface RoutedConnector {
  start: Point;
  end: Point;
  routing: ConnectorRouting;
  sourceNormal: Point;
  targetNormal: Point;
  /** Cubic control points when routing === 'curved'. */
  c1?: Point;
  c2?: Point;
  /** Polyline vertices when routing === 'elbow' or 'straight'. */
  polyline: Point[];
  midpoint: Point;
  endAngle: number;
}

export function getPortNormal(port: AnchorPort | null, rotation = 0): Point {
  let nx = 1;
  let ny = 0;
  switch (port) {
    case 'n':
      nx = 0;
      ny = -1;
      break;
    case 'e':
      nx = 1;
      ny = 0;
      break;
    case 's':
      nx = 0;
      ny = 1;
      break;
    case 'w':
      nx = -1;
      ny = 0;
      break;
    default:
      return { x: 0, y: 0 };
  }
  if (rotation === 0) return { x: nx, y: ny };
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return {
    x: nx * cos - ny * sin,
    y: nx * sin + ny * cos,
  };
}

export function getElementPortPosition(el: CRDTElement, port: AnchorPort): Point {
  const { x, y, width, height, rotation } = getRect(el);
  const cx = x + width / 2;
  const cy = y + height / 2;
  let pt: Point;
  switch (port) {
    case 'n':
      pt = { x: cx, y };
      break;
    case 'e':
      pt = { x: x + width, y: cy };
      break;
    case 's':
      pt = { x: cx, y: y + height };
      break;
    case 'w':
      pt = { x, y: cy };
      break;
  }
  return rotatePoint(pt, { x: cx, y: cy }, rotation);
}

export function findNearestSnapPort(
  worldPt: Point,
  elements: Iterable<CRDTElement>,
  maxDistance = 28,
  excludeId?: string,
): SnapTarget | null {
  let best: SnapTarget | null = null;
  let bestDist = maxDistance;

  for (const el of elements) {
    if (el.id === excludeId || el.deleted.value || !canConnectTo(el)) continue;
    for (const port of ANCHOR_PORTS) {
      const pos = getElementPortPosition(el, port);
      const dist = Math.hypot(worldPt.x - pos.x, worldPt.y - pos.y);
      if (dist <= bestDist) {
        bestDist = dist;
        best = { elementId: el.id, port, position: pos };
      }
    }
  }

  return best;
}

export function buildRoutedConnector(
  start: Point,
  end: Point,
  routing: ConnectorRouting,
  sourceNormal: Point,
  targetNormal: Point,
): RoutedConnector {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);

  if (routing === 'straight') {
    return {
      start,
      end,
      routing,
      sourceNormal,
      targetNormal,
      polyline: [start, end],
      midpoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
      endAngle: Math.atan2(dy, dx),
    };
  }

  if (routing === 'curved') {
    const handle = Math.max(40, Math.min(180, dist * 0.45));
    const hasSrcNormal = sourceNormal.x !== 0 || sourceNormal.y !== 0;
    const hasTgtNormal = targetNormal.x !== 0 || targetNormal.y !== 0;
    const autoNx = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 1 : -1) : 0;
    const autoNy = Math.abs(dx) >= Math.abs(dy) ? 0 : dy >= 0 ? 1 : -1;

    const sn = hasSrcNormal ? sourceNormal : { x: autoNx, y: autoNy };
    const tn = hasTgtNormal ? targetNormal : { x: -autoNx, y: -autoNy };

    const c1 = { x: start.x + sn.x * handle, y: start.y + sn.y * handle };
    const c2 = { x: end.x + tn.x * handle, y: end.y + tn.y * handle };

    // Cubic Bézier midpoint at t = 0.5
    const midpoint = {
      x: 0.125 * start.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * end.x,
      y: 0.125 * start.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * end.y,
    };

    const endAngle = Math.atan2(end.y - c2.y, end.x - c2.x);
    return {
      start,
      end,
      routing,
      sourceNormal: sn,
      targetNormal: tn,
      c1,
      c2,
      polyline: [start, c1, c2, end],
      midpoint,
      endAngle: Number.isFinite(endAngle) ? endAngle : Math.atan2(dy, dx),
    };
  }

  // Orthogonal elbow routing
  const stub = Math.min(32, Math.max(16, dist * 0.25));
  const sn =
    sourceNormal.x !== 0 || sourceNormal.y !== 0
      ? sourceNormal
      : Math.abs(dx) >= Math.abs(dy)
        ? { x: dx >= 0 ? 1 : -1, y: 0 }
        : { x: 0, y: dy >= 0 ? 1 : -1 };
  const tn =
    targetNormal.x !== 0 || targetNormal.y !== 0
      ? targetNormal
      : { x: -sn.x, y: -sn.y };

  const p1 = { x: start.x + sn.x * stub, y: start.y + sn.y * stub };
  const p2 = { x: end.x + tn.x * stub, y: end.y + tn.y * stub };
  const points: Point[] = [start, p1];

  const srcHoriz = Math.abs(sn.x) >= Math.abs(sn.y);
  const tgtHoriz = Math.abs(tn.x) >= Math.abs(tn.y);

  if (srcHoriz && tgtHoriz) {
    const midX = (p1.x + p2.x) / 2;
    points.push({ x: midX, y: p1.y }, { x: midX, y: p2.y });
  } else if (!srcHoriz && !tgtHoriz) {
    const midY = (p1.y + p2.y) / 2;
    points.push({ x: p1.x, y: midY }, { x: p2.x, y: midY });
  } else if (srcHoriz && !tgtHoriz) {
    points.push({ x: p2.x, y: p1.y });
  } else {
    points.push({ x: p1.x, y: p2.y });
  }

  points.push(p2, end);

  const midIdx = Math.floor((points.length - 1) / 2);
  const ma = points[midIdx]!;
  const mb = points[Math.min(points.length - 1, midIdx + 1)]!;
  const lastPrev = points[points.length - 2]!;
  const endAngle = Math.atan2(end.y - lastPrev.y, end.x - lastPrev.x);

  return {
    start,
    end,
    routing,
    sourceNormal: sn,
    targetNormal: tn,
    polyline: points,
    midpoint: { x: (ma.x + mb.x) / 2, y: (ma.y + mb.y) / 2 },
    endAngle,
  };
}

export function resolveConnector(
  arrowEl: CRDTElement,
  elementsById: ReadonlyMap<string, CRDTElement>,
): RoutedConnector {
  const props = getArrowProps(arrowEl);
  let start = props.start;
  let end = props.end;
  let sourceNormal: Point = { x: 0, y: 0 };
  let targetNormal: Point = { x: 0, y: 0 };

  if (props.sourceId && props.sourcePort) {
    const srcEl = elementsById.get(props.sourceId);
    if (srcEl && !srcEl.deleted.value) {
      start = getElementPortPosition(srcEl, props.sourcePort);
      sourceNormal = getPortNormal(props.sourcePort, getRect(srcEl).rotation);
    }
  }

  if (props.targetId && props.targetPort) {
    const tgtEl = elementsById.get(props.targetId);
    if (tgtEl && !tgtEl.deleted.value) {
      end = getElementPortPosition(tgtEl, props.targetPort);
      targetNormal = getPortNormal(props.targetPort, getRect(tgtEl).rotation);
    }
  }

  return buildRoutedConnector(start, end, props.routing, sourceNormal, targetNormal);
}

export function getConnectorBounds(routed: RoutedConnector, padding = 10): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const p of routed.polyline) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  return {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
  };
}

function pointToSegmentDist(px: number, py: number, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(px - a.x, py - a.y);
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

export function distanceToConnector(pt: Point, routed: RoutedConnector): number {
  if (routed.routing === 'curved' && routed.c1 && routed.c2) {
    let min = Infinity;
    let prev = routed.start;
    const steps = 18;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const mt = 1 - t;
      const next: Point = {
        x:
          mt * mt * mt * routed.start.x +
          3 * mt * mt * t * routed.c1.x +
          3 * mt * t * t * routed.c2.x +
          t * t * t * routed.end.x,
        y:
          mt * mt * mt * routed.start.y +
          3 * mt * mt * t * routed.c1.y +
          3 * mt * t * t * routed.c2.y +
          t * t * t * routed.end.y,
      };
      const d = pointToSegmentDist(pt.x, pt.y, prev, next);
      if (d < min) min = d;
      prev = next;
    }
    return min;
  }

  let min = Infinity;
  for (let i = 0; i < routed.polyline.length - 1; i += 1) {
    const d = pointToSegmentDist(pt.x, pt.y, routed.polyline[i]!, routed.polyline[i + 1]!);
    if (d < min) min = d;
  }
  return min;
}
