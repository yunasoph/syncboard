import type { CRDTElement } from '@syncboard/crdt';
import { ARCH_NODE_MAP } from '../nodes/catalog';
import type { AnchorPort, ArchNodeKind, ConnectorRouting, Point, StrokeStyle } from './types';

export const STICKY_COLORS = [
  '#ffe45c',
  '#c7f9e8',
  '#ffd6d6',
  '#e5dbff',
  '#dbeafe',
] as const;

export const STROKE_COLORS = [
  '#1b1d4d',
  '#c9324a',
  '#3b82f6',
  '#1f9d55',
  '#e08a00',
  '#8b45d6',
] as const;

export const FILL_COLORS = [
  'transparent',
  '#eef0ff',
  '#e1f8f1',
  '#ffe8e8',
  '#fef3c7',
  '#f3e8ff',
  '#e0f2fe',
  '#ffffff',
] as const;

export function getStarVertices(x: number, y: number, width: number, height: number): Point[] {
  const frac: readonly [number, number][] = [
    [0.5, 0],
    [0.62, 0.36],
    [1, 0.38],
    [0.7, 0.62],
    [0.81, 1],
    [0.5, 0.78],
    [0.19, 1],
    [0.3, 0.62],
    [0, 0.38],
    [0.38, 0.36],
  ];
  return frac.map(([fx, fy]) => ({ x: x + fx * width, y: y + fy * height }));
}

export function getTriangleVertices(x: number, y: number, width: number, height: number): Point[] {
  return [
    { x: x + width / 2, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

export function pointInPolygon(pt: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const pi = poly[i]!;
    const pj = poly[j]!;
    const intersect =
      pi.y > pt.y !== pj.y > pt.y &&
      pt.x < ((pj.x - pi.x) * (pt.y - pi.y)) / (pj.y - pi.y || 1e-9) + pi.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getProp<T>(el: CRDTElement, key: string, fallback: T): T {
  const reg = el.props[key];
  if (!reg || reg.value === undefined || reg.value === null) {
    return fallback;
  }
  return reg.value as T;
}

export function getRect(el: CRDTElement): {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
} {
  return {
    x: Number(getProp(el, 'x', 0)),
    y: Number(getProp(el, 'y', 0)),
    width: Math.max(4, Number(getProp(el, 'width', 140))),
    height: Math.max(4, Number(getProp(el, 'height', 90))),
    rotation: Number(getProp(el, 'rotation', 0)),
  };
}

export function getPoints(el: CRDTElement): [number, number][] {
  const raw = getProp<unknown>(el, 'points', []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is [number, number] =>
      Array.isArray(item) && item.length >= 2 && typeof item[0] === 'number' && typeof item[1] === 'number',
  );
}

export function getArrowProps(el: CRDTElement): {
  start: Point;
  end: Point;
  sourceId: string | null;
  sourcePort: AnchorPort | null;
  targetId: string | null;
  targetPort: AnchorPort | null;
  routing: ConnectorRouting;
  endArrow: boolean;
  animated: boolean;
  label: string;
  stroke: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
} {
  const startRaw = getProp<Point | null>(el, 'start', { x: 0, y: 0 });
  const endRaw = getProp<Point | null>(el, 'end', { x: 120, y: 0 });
  const start = startRaw && typeof startRaw.x === 'number' ? startRaw : { x: 0, y: 0 };
  const end = endRaw && typeof endRaw.x === 'number' ? endRaw : { x: 120, y: 0 };
  return {
    start,
    end,
    sourceId: getProp<string | null>(el, 'sourceId', null),
    sourcePort: getProp<AnchorPort | null>(el, 'sourcePort', null),
    targetId: getProp<string | null>(el, 'targetId', null),
    targetPort: getProp<AnchorPort | null>(el, 'targetPort', null),
    routing: getProp<ConnectorRouting>(el, 'routing', 'curved'),
    endArrow: getProp<boolean>(el, 'endArrow', true),
    animated: getProp<boolean>(el, 'animated', false),
    label: getProp<string>(el, 'label', ''),
    stroke: getProp<string>(el, 'stroke', '#656b92'),
    strokeWidth: Number(getProp(el, 'strokeWidth', 2)),
    strokeStyle: getProp<StrokeStyle>(el, 'strokeStyle', 'solid'),
  };
}

export function getArchProps(el: CRDTElement): {
  archKind: ArchNodeKind;
  label: string;
  techTag: string;
  metric: string;
  color: string;
} {
  const archKind = getProp<ArchNodeKind>(el, 'archKind', 'microservice');
  const def = ARCH_NODE_MAP[archKind] ?? ARCH_NODE_MAP.microservice;
  return {
    archKind: def.kind,
    label: getProp<string>(el, 'label', def.title),
    techTag: getProp<string>(el, 'techTag', def.defaultTechTag),
    metric: getProp<string>(el, 'metric', def.defaultMetric),
    color: getProp<string>(el, 'accentColor', def.color),
  };
}

export function isArchContainer(el: CRDTElement): boolean {
  if (el.kind === 'frame') return true;
  if (el.kind === 'arch_node') {
    const { archKind } = getArchProps(el);
    return Boolean(ARCH_NODE_MAP[archKind]?.isContainer);
  }
  return false;
}

export function canConnectTo(el: CRDTElement): boolean {
  return (
    el.kind === 'arch_node' ||
    el.kind === 'rect' ||
    el.kind === 'ellipse' ||
    el.kind === 'triangle' ||
    el.kind === 'diamond' ||
    el.kind === 'star' ||
    el.kind === 'sticky' ||
    el.kind === 'frame'
  );
}

export function rotatePoint(point: Point, center: Point, angleRad: number): Point {
  if (angleRad === 0) return point;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function worldToLocalPoint(point: Point, center: Point, angleRad: number): Point {
  return rotatePoint(point, center, -angleRad);
}
