import { compareFractionalKeys, compareHLC, compareCodeUnits, type CRDTElement } from '@syncboard/crdt';
import RBush from 'rbush';
import { distanceToConnector, getConnectorBounds, resolveConnector } from './connectors';
import {
  getArrowProps,
  getPoints,
  getProp,
  getRect,
  getStarVertices,
  getTriangleVertices,
  isArchContainer,
  pointInPolygon,
  rotatePoint,
  worldToLocalPoint,
} from './elementModels';
import { distanceToPolyline } from './freehand';
import type { Bounds, Point } from './types';

interface SpatialEntry extends Bounds {
  id: string;
}

export function getElementWorldBounds(
  el: CRDTElement,
  elementsById: ReadonlyMap<string, CRDTElement>,
): Bounds {
  if (el.kind === 'arrow') {
    const routed = resolveConnector(el, elementsById);
    const pad = Math.max(12, getArrowProps(el).strokeWidth * 2 + 8);
    return getConnectorBounds(routed, pad);
  }

  if (el.kind === 'freehand') {
    const pts = getPoints(el);
    if (pts.length === 0) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
    const sw = Number(getProp(el, 'strokeWidth', 3));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const pad = Math.max(6, sw);
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }

  const { x, y, width, height, rotation } = getRect(el);
  if (rotation === 0) {
    const extraTop = el.kind === 'frame' || isArchContainer(el) ? 28 : 4;
    return {
      minX: x - 4,
      minY: y - extraTop,
      maxX: x + width + 4,
      maxY: y + height + 4,
    };
  }

  const center = { x: x + width / 2, y: y + height / 2 };
  const corners = [
    rotatePoint({ x, y }, center, rotation),
    rotatePoint({ x: x + width, y }, center, rotation),
    rotatePoint({ x: x + width, y: y + height }, center, rotation),
    rotatePoint({ x, y: y + height }, center, rotation),
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  return { minX: minX - 4, minY: minY - 4, maxX: maxX + 4, maxY: maxY + 4 };
}

function compareElementsZOrder(a: CRDTElement, b: CRDTElement): number {
  const byZ = compareFractionalKeys(a.zIndex.value, b.zIndex.value);
  if (byZ !== 0) return byZ;
  const byHlc = compareHLC(a.zIndex.hlc, b.zIndex.hlc);
  if (byHlc !== 0) return byHlc;
  return compareCodeUnits(a.id, b.id);
}

/**
 * R-tree spatial index over live CRDT board elements.
 * Supports incremental updates when nodes move and automatically refreshes
 * bounding boxes of any smart connectors bound to a moved node.
 */
export class CanvasSpatialIndex {
  private readonly tree = new RBush<SpatialEntry>();
  private readonly entries = new Map<string, SpatialEntry>();
  private readonly arrowsByNode = new Map<string, Set<string>>();
  private elementsById = new Map<string, CRDTElement>();

  rebuild(elements: readonly CRDTElement[]): void {
    this.tree.clear();
    this.entries.clear();
    this.arrowsByNode.clear();
    this.elementsById = new Map();

    for (const el of elements) {
      if (el.deleted.value) continue;
      this.elementsById.set(el.id, el);
      if (el.kind === 'arrow') {
        const { sourceId, targetId } = getArrowProps(el);
        this.registerArrowBinding(el.id, sourceId, targetId);
      }
    }

    const bulk: SpatialEntry[] = [];
    for (const el of this.elementsById.values()) {
      const bounds = getElementWorldBounds(el, this.elementsById);
      const entry: SpatialEntry = { id: el.id, ...bounds };
      this.entries.set(el.id, entry);
      bulk.push(entry);
    }

    if (bulk.length > 0) {
      this.tree.load(bulk);
    }
  }

  private registerArrowBinding(
    arrowId: string,
    sourceId: string | null,
    targetId: string | null,
  ): void {
    for (const nodeId of [sourceId, targetId]) {
      if (!nodeId) continue;
      let set = this.arrowsByNode.get(nodeId);
      if (!set) {
        set = new Set();
        this.arrowsByNode.set(nodeId, set);
      }
      set.add(arrowId);
    }
  }

  private unregisterArrow(arrowId: string): void {
    for (const [nodeId, set] of this.arrowsByNode) {
      set.delete(arrowId);
      if (set.size === 0) {
        this.arrowsByNode.delete(nodeId);
      }
    }
  }

  syncIds(ids: Iterable<string>, getElement: (id: string) => CRDTElement | undefined): void {
    const dirtyIds = new Set<string>();
    for (const id of ids) {
      dirtyIds.add(id);
      const boundArrows = this.arrowsByNode.get(id);
      if (boundArrows) {
        for (const arrowId of boundArrows) {
          dirtyIds.add(arrowId);
        }
      }
    }

    for (const id of dirtyIds) {
      const existingEntry = this.entries.get(id);
      if (existingEntry) {
        this.tree.remove(existingEntry);
        this.entries.delete(id);
      }
      this.unregisterArrow(id);

      const el = getElement(id);
      if (!el || el.deleted.value) {
        this.elementsById.delete(id);
        continue;
      }

      this.elementsById.set(id, el);
      if (el.kind === 'arrow') {
        const { sourceId, targetId } = getArrowProps(el);
        this.registerArrowBinding(el.id, sourceId, targetId);
      }
    }

    for (const id of dirtyIds) {
      const el = this.elementsById.get(id);
      if (!el) continue;
      const bounds = getElementWorldBounds(el, this.elementsById);
      const entry: SpatialEntry = { id, ...bounds };
      this.entries.set(id, entry);
      this.tree.insert(entry);
    }
  }

  getElementMap(): ReadonlyMap<string, CRDTElement> {
    return this.elementsById;
  }

  getTotalCount(): number {
    return this.elementsById.size;
  }

  queryViewport(bounds: Bounds): CRDTElement[] {
    const hits = this.tree.search(bounds);
    const result: CRDTElement[] = [];
    for (const hit of hits) {
      const el = this.elementsById.get(hit.id);
      if (el) result.push(el);
    }
    return result.sort(compareElementsZOrder);
  }

  queryMarquee(bounds: Bounds): CRDTElement[] {
    const hits = this.tree.search(bounds);
    const result: CRDTElement[] = [];
    for (const hit of hits) {
      const el = this.elementsById.get(hit.id);
      if (!el) continue;
      const b = getElementWorldBounds(el, this.elementsById);
      const intersects =
        b.maxX >= bounds.minX &&
        b.minX <= bounds.maxX &&
        b.maxY >= bounds.minY &&
        b.minY <= bounds.maxY;
      if (intersects) result.push(el);
    }
    return result.sort(compareElementsZOrder);
  }

  getAllBounds(): Bounds | null {
    if (this.entries.size === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const e of this.entries.values()) {
      if (e.minX < minX) minX = e.minX;
      if (e.minY < minY) minY = e.minY;
      if (e.maxX > maxX) maxX = e.maxX;
      if (e.maxY > maxY) maxY = e.maxY;
    }
    return { minX, minY, maxX, maxY };
  }

  hitTestPoint(worldPt: Point, tolerance = 8): CRDTElement | null {
    const candidates = this.tree
      .search({
        minX: worldPt.x - tolerance,
        minY: worldPt.y - tolerance,
        maxX: worldPt.x + tolerance,
        maxY: worldPt.y + tolerance,
      })
      .map((entry) => this.elementsById.get(entry.id))
      .filter((el): el is CRDTElement => el !== undefined)
      .sort((a, b) => compareElementsZOrder(b, a)); // top-most first

    let arrowFallback: CRDTElement | null = null;
    for (const el of candidates) {
      if (this.matchesExactHit(el, worldPt, tolerance)) {
        if (el.kind === 'arrow') {
          arrowFallback = arrowFallback ?? el;
          continue;
        }
        return el;
      }
    }
    return arrowFallback;
  }

  private matchesExactHit(el: CRDTElement, worldPt: Point, tolerance: number): boolean {
    if (el.kind === 'arrow') {
      const routed = resolveConnector(el, this.elementsById);
      const threshold = Math.max(tolerance, getArrowProps(el).strokeWidth + 6);
      return distanceToConnector(worldPt, routed) <= threshold;
    }

    if (el.kind === 'freehand') {
      const pts = getPoints(el);
      const threshold = Math.max(tolerance, Number(getProp(el, 'strokeWidth', 3)) * 0.6 + 5);
      return distanceToPolyline(worldPt.x, worldPt.y, pts) <= threshold;
    }

    const { x, y, width, height, rotation } = getRect(el);
    const local = worldToLocalPoint(
      worldPt,
      { x: x + width / 2, y: y + height / 2 },
      rotation,
    );

    if (el.kind === 'frame' || isArchContainer(el)) {
      // Allow clicking header pill or perimeter border so inner nodes remain effortlessly clickable.
      const inHeader =
        local.x >= x &&
        local.x <= x + Math.min(width, 220) &&
        local.y >= y - 28 &&
        local.y <= y + 12;
      if (inHeader) return true;

      const onLeft =
        Math.abs(local.x - x) <= tolerance && local.y >= y - tolerance && local.y <= y + height + tolerance;
      const onRight =
        Math.abs(local.x - (x + width)) <= tolerance &&
        local.y >= y - tolerance &&
        local.y <= y + height + tolerance;
      const onTop =
        Math.abs(local.y - y) <= tolerance && local.x >= x - tolerance && local.x <= x + width + tolerance;
      const onBottom =
        Math.abs(local.y - (y + height)) <= tolerance &&
        local.x >= x - tolerance &&
        local.x <= x + width + tolerance;
      return onLeft || onRight || onTop || onBottom;
    }

    if (el.kind === 'ellipse') {
      const rx = width / 2 + tolerance * 0.5;
      const ry = height / 2 + tolerance * 0.5;
      const nx = (local.x - (x + width / 2)) / rx;
      const ny = (local.y - (y + height / 2)) / ry;
      return nx * nx + ny * ny <= 1;
    }

    if (el.kind === 'diamond') {
      const rx = width / 2 + tolerance * 0.5;
      const ry = height / 2 + tolerance * 0.5;
      const nx = Math.abs(local.x - (x + width / 2)) / rx;
      const ny = Math.abs(local.y - (y + height / 2)) / ry;
      return nx + ny <= 1;
    }

    if (el.kind === 'triangle') {
      const poly = getTriangleVertices(
        x - tolerance * 0.25,
        y - tolerance * 0.25,
        width + tolerance * 0.5,
        height + tolerance * 0.5,
      );
      return pointInPolygon(local, poly);
    }

    if (el.kind === 'star') {
      const poly = getStarVertices(
        x - tolerance * 0.25,
        y - tolerance * 0.25,
        width + tolerance * 0.5,
        height + tolerance * 0.5,
      );
      return pointInPolygon(local, poly);
    }

    return (
      local.x >= x - tolerance * 0.35 &&
      local.x <= x + width + tolerance * 0.35 &&
      local.y >= y - tolerance * 0.35 &&
      local.y <= y + height + tolerance * 0.35
    );
  }
}
