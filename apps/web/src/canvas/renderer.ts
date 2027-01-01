import type { CRDTElement } from '@syncboard/crdt';
import { ARCH_NODE_CATALOG, ARCH_NODE_MAP } from '../nodes/catalog';
import type { RemotePeerPresence } from '../ports/boardSyncPort';
import { getViewportWorldBounds } from './camera';
import {
  ANCHOR_PORTS,
  buildRoutedConnector,
  getElementPortPosition,
  resolveConnector,
  type RoutedConnector,
} from './connectors';
import {
  canConnectTo,
  getArchProps,
  getArrowProps,
  getPoints,
  getProp,
  getRect,
  getStarVertices,
  getTriangleVertices,
  isArchContainer,
  rotatePoint,
} from './elementModels';
import { traceSmoothStroke } from './freehand';
import type { CanvasSpatialIndex } from './spatialIndex';
import type {
  Bounds,
  Camera,
  ConnectorRouting,
  Point,
  RenderTelemetry,
  SnapTarget,
  ThemeMode,
} from './types';

export interface TransientPreview {
  freehandPoints?: [number, number][];
  freehandColor?: string;
  freehandWidth?: number;
  freehandHighlighter?: boolean;
  shapeKind?: 'rect' | 'round' | 'ellipse' | 'triangle' | 'diamond' | 'star' | 'frame' | 'line';
  shapeBounds?: Bounds;
  connector?: {
    start: Point;
    end: Point;
    routing: ConnectorRouting;
    sourceNormal: Point;
    targetNormal: Point;
  };
  marquee?: Bounds;
  showPorts?: boolean;
  snapTarget?: SnapTarget | null;
  eraserTrail?: Point[];
}

export interface RenderOptions {
  camera: Camera;
  theme: ThemeMode;
  spatialIndex: CanvasSpatialIndex;
  selectedIds: ReadonlySet<string>;
  editingElementId: string | null;
  remotePeers?: readonly RemotePeerPresence[];
  pulsingElement?: { elementId: string; startedAt: number } | null;
  preview: TransientPreview;
  onTelemetry?: (telemetry: RenderTelemetry) => void;
}

const iconPathCache = new Map<string, Path2D[]>();

function getArchPaths(kind: string): Path2D[] {
  const cached = iconPathCache.get(kind);
  if (cached) return cached;
  const def = ARCH_NODE_CATALOG.find((d) => d.kind === kind);
  const paths = def ? def.iconPaths.map((d) => new Path2D(d)) : [];
  iconPathCache.set(kind, paths);
  return paths;
}

function getThemeColors(theme: ThemeMode) {
  if (theme === 'dark') {
    return {
      bg: '#12152c',
      dot: '#2c3159',
      surface: '#171a36',
      surfaceSubtle: '#202449',
      ink: '#eef0ff',
      mute: '#9da3cc',
      line: '#2b3058',
      blue: '#6d63ff',
      blueSoft: 'rgba(109, 99, 255, 0.18)',
      shadow: 'rgba(0, 0, 0, 0.45)',
      frameBg: 'rgba(23, 26, 54, 0.45)',
    };
  }
  return {
    bg: '#ffffff',
    dot: '#cfd3e6',
    surface: '#ffffff',
    surfaceSubtle: '#f2f4fb',
    ink: '#1b1d4d',
    mute: '#5a5e8a',
    line: '#d9dcea',
    blue: '#4438d6',
    blueSoft: 'rgba(68, 56, 214, 0.11)',
    shadow: 'rgba(27, 29, 77, 0.12)',
    frameBg: 'rgba(247, 248, 252, 0.65)',
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawDotGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  dotColor: string,
): void {
  const baseStep = 24;
  let step = baseStep;
  while (step * camera.zoom < 14) {
    step *= 2;
  }
  const worldBounds = getViewportWorldBounds(camera, width, height, 4);
  const startX = Math.floor(worldBounds.minX / step) * step;
  const startY = Math.floor(worldBounds.minY / step) * step;
  const radius = Math.max(0.8, Math.min(1.5, 1.15 * Math.sqrt(camera.zoom)));

  ctx.fillStyle = dotColor;
  ctx.beginPath();
  for (let wx = startX; wx <= worldBounds.maxX; wx += step) {
    const sx = wx * camera.zoom + camera.offsetX;
    for (let wy = startY; wy <= worldBounds.maxY; wy += step) {
      const sy = wy * camera.zoom + camera.offsetY;
      ctx.moveTo(sx + radius, sy);
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
    }
  }
  ctx.fill();
}

function drawConnectorPath(ctx: CanvasRenderingContext2D, routed: RoutedConnector): void {
  ctx.beginPath();
  if (routed.routing === 'curved' && routed.c1 && routed.c2) {
    ctx.moveTo(routed.start.x, routed.start.y);
    ctx.bezierCurveTo(
      routed.c1.x,
      routed.c1.y,
      routed.c2.x,
      routed.c2.y,
      routed.end.x,
      routed.end.y,
    );
    return;
  }

  const pts = routed.polyline;
  if (pts.length < 2) return;
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  if (routed.routing === 'elbow' && pts.length > 2) {
    for (let i = 1; i < pts.length - 1; i += 1) {
      const prev = pts[i - 1]!;
      const curr = pts[i]!;
      const next = pts[i + 1]!;
      const r = Math.min(
        10,
        Math.hypot(curr.x - prev.x, curr.y - prev.y) * 0.45,
        Math.hypot(next.x - curr.x, next.y - curr.y) * 0.45,
      );
      ctx.arcTo(curr.x, curr.y, next.x, next.y, r);
    }
    const last = pts[pts.length - 1]!;
    ctx.lineTo(last.x, last.y);
    return;
  }

  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i]!.x, pts[i]!.y);
  }
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  tip: Point,
  angle: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.56);
  ctx.lineTo(-size * 0.72, 0);
  ctx.lineTo(-size, size * 0.56);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function renderElement(
  ctx: CanvasRenderingContext2D,
  el: CRDTElement,
  elementsById: ReadonlyMap<string, CRDTElement>,
  palette: ReturnType<typeof getThemeColors>,
  theme: ThemeMode,
  zoom: number,
  dashOffset: number,
  hideText: boolean,
  disableShadows: boolean,
): boolean {
  const lowDetail = zoom < 0.32;

  if (el.kind === 'arrow') {
    const props = getArrowProps(el);
    const routed = resolveConnector(el, elementsById);

    ctx.save();
    ctx.strokeStyle = props.stroke;
    ctx.lineWidth = props.strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (props.strokeStyle === 'dashed' || props.animated) {
      ctx.setLineDash([7, 6]);
      if (props.animated) {
        ctx.lineDashOffset = -dashOffset;
      }
    }
    drawConnectorPath(ctx, routed);
    ctx.stroke();
    ctx.setLineDash([]);

    if (props.endArrow) {
      drawArrowHead(ctx, routed.end, routed.endAngle, Math.max(10, props.strokeWidth * 4.5), props.stroke);
    }

    if (props.label && !lowDetail && !hideText) {
      ctx.font = '500 12px Figtree, system-ui, sans-serif';
      const w = ctx.measureText(props.label).width + 14;
      const h = 22;
      ctx.fillStyle = palette.surface;
      ctx.strokeStyle = palette.line;
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, routed.midpoint.x - w / 2, routed.midpoint.y - h / 2, w, h, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = palette.mute;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(props.label, routed.midpoint.x, routed.midpoint.y + 0.5);
    }
    ctx.restore();
    return props.animated;
  }

  if (el.kind === 'freehand') {
    const pts = getPoints(el);
    if (pts.length === 0) return false;
    const isHl = getProp<boolean>(el, 'isHighlighter', false);
    const color = getProp<string>(el, 'stroke', palette.blue);
    const sw = Number(getProp(el, 'strokeWidth', isHl ? 18 : 3));

    ctx.save();
    ctx.globalAlpha = isHl ? 0.34 : 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = sw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    traceSmoothStroke(ctx, pts);
    ctx.stroke();
    ctx.restore();
    return false;
  }

  const { x, y, width, height, rotation } = getRect(el);
  const cx = x + width / 2;
  const cy = y + height / 2;

  ctx.save();
  if (rotation !== 0) {
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.translate(-cx, -cy);
  }

  if (el.kind === 'frame') {
    const title = getProp<string>(el, 'title', 'Frame');
    ctx.fillStyle = palette.frameBg;
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, x, y, width, height, 14);
    ctx.fill();
    ctx.stroke();

    if (!lowDetail && !hideText) {
      ctx.font = '600 12px Figtree, system-ui, sans-serif';
      const tw = ctx.measureText(title).width + 16;
      ctx.fillStyle = palette.surface;
      ctx.strokeStyle = palette.line;
      drawRoundedRect(ctx, x, y - 28, Math.min(tw, width), 22, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = palette.mute;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, x + 8, y - 17, Math.max(20, width - 16));
    }
    ctx.restore();
    return false;
  }

  if (el.kind === 'arch_node') {
    const arch = getArchProps(el);
    const def = ARCH_NODE_MAP[arch.archKind] ?? ARCH_NODE_MAP.microservice;

    if (def.isContainer) {
      ctx.fillStyle = theme === 'dark' ? def.tintDark : def.tintLight;
      ctx.strokeStyle = arch.color;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 5]);
      drawRoundedRect(ctx, x, y, width, height, 18);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      if (!lowDetail && !hideText) {
        const badgeText = arch.metric ? `${arch.label} · ${arch.metric}` : arch.label;
        ctx.font = '600 12px Figtree, system-ui, sans-serif';
        const bw = ctx.measureText(badgeText).width + 18;
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = palette.line;
        ctx.lineWidth = 1;
        drawRoundedRect(ctx, x + 12, y - 12, bw, 24, 999);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, x + 21, y);
      }
      ctx.restore();
      return false;
    }

    if (!lowDetail && !disableShadows) {
      ctx.shadowColor = palette.shadow;
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
    }
    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, x, y, width, height, 14);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();

    // Icon badge
    const iconSize = Math.min(40, height - 20);
    const ix = x + 12;
    const iy = y + (height - iconSize) / 2;
    ctx.fillStyle = arch.color;
    drawRoundedRect(ctx, ix, iy, iconSize, iconSize, 11);
    ctx.fill();

    if (!lowDetail) {
      ctx.save();
      const s = (iconSize * 0.56) / 24;
      ctx.translate(ix + iconSize * 0.22, iy + iconSize * 0.22);
      ctx.scale(s, s);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const path of getArchPaths(arch.archKind)) {
        ctx.stroke(path);
      }
      ctx.restore();
    }

    if (!lowDetail && !hideText) {
      const tx = ix + iconSize + 10;
      const maxTextW = Math.max(24, x + width - tx - 10);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      ctx.font = '600 13.5px Figtree, system-ui, sans-serif';
      ctx.fillStyle = palette.ink;
      ctx.fillText(arch.label, tx, y + height / 2 - 4, maxTextW);

      ctx.font = '500 11.5px Figtree, system-ui, sans-serif';
      ctx.fillStyle = palette.mute;
      const sub = arch.metric ? `${arch.techTag} · ${arch.metric}` : arch.techTag;
      ctx.fillText(sub, tx, y + height / 2 + 13, maxTextW);
    }

    ctx.restore();
    return false;
  }

  if (el.kind === 'sticky') {
    const color = getProp<string>(el, 'noteColor', '#ffe58a');
    const text = getProp<string>(el, 'text', '');

    if (!lowDetail && !disableShadows) {
      ctx.shadowColor = palette.shadow;
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 6;
    }

    ctx.fillStyle = color;
    ctx.beginPath();
    const fold = 18;
    ctx.moveTo(x + 4, y);
    ctx.lineTo(x + width - 4, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + 4);
    ctx.lineTo(x + width, y + height - fold);
    ctx.quadraticCurveTo(x + width, y + height, x + width - fold, y + height);
    ctx.lineTo(x + 4, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - 4);
    ctx.lineTo(x, y + 4);
    ctx.quadraticCurveTo(x, y, x + 4, y);
    ctx.closePath();
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Subtle folded corner accent
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.beginPath();
    ctx.moveTo(x + width - fold, y + height);
    ctx.lineTo(x + width, y + height - fold);
    ctx.lineTo(x + width - fold, y + height - fold);
    ctx.closePath();
    ctx.fill();

    if (!lowDetail && text && !hideText) {
      ctx.fillStyle = '#2d2608';
      ctx.font = '500 13.5px Figtree, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = wrapTextLines(ctx, text, Math.max(24, width - 28));
      let ly = y + 14;
      for (const line of lines) {
        if (ly > y + height - 16) break;
        ctx.fillText(line, x + 14, ly);
        ly += 19;
      }
    }

    ctx.restore();
    return false;
  }

  if (el.kind === 'text') {
    const text = getProp<string>(el, 'text', 'Text');
    const fontSize = Number(getProp(el, 'fontSize', 18));
    const color = getProp<string>(el, 'stroke', palette.ink);
    if (!lowDetail && !hideText) {
      ctx.fillStyle = color === '#1b2150' && theme === 'dark' ? palette.ink : color;
      ctx.font = `600 ${fontSize}px Figtree, system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = wrapTextLines(ctx, text, Math.max(40, width));
      let ly = y + 4;
      for (const line of lines) {
        ctx.fillText(line, x + 4, ly);
        ly += fontSize * 1.32;
      }
    }
    ctx.restore();
    return false;
  }

  // Standard shapes: rect, ellipse, diamond
  const stroke = getProp<string>(el, 'stroke', palette.blue);
  const fill = getProp<string>(el, 'fill', 'transparent');
  const strokeWidth = Number(getProp(el, 'strokeWidth', 2));
  const strokeStyle = getProp<string>(el, 'strokeStyle', 'solid');
  const label = getProp<string>(el, 'text', '');

  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeWidth;
  if (strokeStyle === 'dashed') ctx.setLineDash([7, 5]);

  if (el.kind === 'rect') {
    const cornerRadius = Number(getProp(el, 'cornerRadius', 0));
    if (cornerRadius > 0) {
      drawRoundedRect(ctx, x, y, width, height, cornerRadius);
    } else {
      ctx.beginPath();
      ctx.rect(x, y, width, height);
    }
  } else if (el.kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, width / 2, height / 2, 0, 0, Math.PI * 2);
  } else if (el.kind === 'diamond') {
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.lineTo(x + width, cy);
    ctx.lineTo(cx, y + height);
    ctx.lineTo(x, cy);
    ctx.closePath();
  } else if (el.kind === 'triangle') {
    const pts = getTriangleVertices(x, y, width, height);
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    ctx.lineTo(pts[1]!.x, pts[1]!.y);
    ctx.lineTo(pts[2]!.x, pts[2]!.y);
    ctx.closePath();
  } else if (el.kind === 'star') {
    const pts = getStarVertices(x, y, width, height);
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i += 1) {
      ctx.lineTo(pts[i]!.x, pts[i]!.y);
    }
    ctx.closePath();
  }

  if (fill && fill !== 'transparent') {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.stroke();
  ctx.setLineDash([]);

  if (label && !lowDetail && !hideText) {
    ctx.fillStyle = theme === 'dark' && fill === 'transparent' ? palette.ink : '#1b2150';
    ctx.font = '500 13.5px Figtree, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy, Math.max(20, width - 20));
  }

  ctx.restore();
  return false;
}

export function getGroupBounds(
  elements: readonly CRDTElement[],
  elementsById: ReadonlyMap<string, CRDTElement>,
): Bounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    if (el.kind === 'arrow') {
      const routed = resolveConnector(el, elementsById);
      for (const p of [routed.start, routed.end]) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      continue;
    }
    if (el.kind === 'freehand') {
      for (const [x, y] of getPoints(el)) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      continue;
    }
    const { x, y, width, height, rotation } = getRect(el);
    const center = { x: x + width / 2, y: y + height / 2 };
    for (const c of [
      rotatePoint({ x, y }, center, rotation),
      rotatePoint({ x: x + width, y }, center, rotation),
      rotatePoint({ x: x + width, y: y + height }, center, rotation),
      rotatePoint({ x, y: y + height }, center, rotation),
    ]) {
      if (c.x < minX) minX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.x > maxX) maxX = c.x;
      if (c.y > maxY) maxY = c.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

function drawHandleSquare(ctx: CanvasRenderingContext2D, x: number, y: number, zoom: number, accent: string): void {
  const size = 8 / zoom;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6 / zoom;
  ctx.beginPath();
  ctx.roundRect(x - size / 2, y - size / 2, size, size, 2 / zoom);
  ctx.fill();
  ctx.stroke();
}

export class CanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private rafId: number | null = null;
  private lastOptions: RenderOptions | null = null;
  private dashOffset = 0;
  private lastFrameTs = 0;
  private frameTimes: number[] = [];
  private lastTelemetryTs = 0;
  private needsRender = true;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D canvas context');
    this.ctx = ctx;
  }

  requestRender(options: RenderOptions): void {
    this.lastOptions = options;
    this.needsRender = true;
    if (this.rafId === null) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  }

  dispose(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (now: number): void => {
    this.rafId = null;
    const opts = this.lastOptions;
    if (!opts) return;

    const dt = this.lastFrameTs > 0 ? Math.min(100, now - this.lastFrameTs) : 16.6;
    this.lastFrameTs = now;
    this.dashOffset = (this.dashOffset + dt * 0.032) % 26;

    const startDraw = performance.now();
    const hasAnimated = this.drawFrame(opts);
    const frameTimeMs = performance.now() - startDraw;

    this.frameTimes.push(dt);
    if (this.frameTimes.length > 30) this.frameTimes.shift();

    if (opts.onTelemetry && now - this.lastTelemetryTs > 220) {
      this.lastTelemetryTs = now;
      const avgDt =
        this.frameTimes.reduce((acc, v) => acc + v, 0) / Math.max(1, this.frameTimes.length);
      const fps = Math.min(120, Math.round(1000 / Math.max(1, avgDt)));
      opts.onTelemetry({
        fps,
        visibleCount: this.lastVisibleCount,
        totalCount: opts.spatialIndex.getTotalCount(),
        frameTimeMs: Math.round(frameTimeMs * 10) / 10,
      });
    }

    this.needsRender = false;
    if (hasAnimated || this.needsRender) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };

  private lastVisibleCount = 0;

  private drawFrame(opts: RenderOptions): boolean {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width === 0 || height === 0) return false;

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    const palette = getThemeColors(opts.theme);
    const { camera } = opts;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background + crisp dot grid
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, width, height);
    drawDotGrid(ctx, width, height, camera, palette.dot);

    // World space transform
    ctx.save();
    ctx.translate(camera.offsetX, camera.offsetY);
    ctx.scale(camera.zoom, camera.zoom);

    const viewBounds = getViewportWorldBounds(camera, width, height, 60);
    const visible = opts.spatialIndex.queryViewport(viewBounds);
    this.lastVisibleCount = visible.length;
    const elementsById = opts.spatialIndex.getElementMap();

    let hasAnimated = false;
    const disableShadows = visible.length > 180;
    // Render containers (frames/VPC) underneath standard items at equal z-bands
    for (const el of visible) {
      const animated = renderElement(
        ctx,
        el,
        elementsById,
        palette,
        opts.theme,
        camera.zoom,
        this.dashOffset,
        opts.editingElementId === el.id,
        disableShadows,
      );
      if (animated) hasAnimated = true;
    }

    // Transient previews while dragging / sketching
    this.drawPreview(ctx, opts.preview, palette, camera.zoom);

    // Magnetic ports when connector tool active or dragging endpoint
    if (opts.preview.showPorts) {
      for (const el of visible) {
        if (!canConnectTo(el)) continue;
        for (const port of ANCHOR_PORTS) {
          const pt = getElementPortPosition(el, port);
          const isSnap =
            opts.preview.snapTarget?.elementId === el.id &&
            opts.preview.snapTarget.port === port;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, (isSnap ? 8 : 5) / camera.zoom, 0, Math.PI * 2);
          ctx.fillStyle = isSnap ? palette.blue : palette.surface;
          ctx.strokeStyle = palette.blue;
          ctx.lineWidth = (isSnap ? 3 : 2) / camera.zoom;
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // Selection overlay & resize/rotation handles
    const selectedElements: CRDTElement[] = [];
    for (const id of opts.selectedIds) {
      const el = elementsById.get(id);
      if (el) selectedElements.push(el);
    }

    if (selectedElements.length === 1) {
      const el = selectedElements[0]!;
      if (el.kind === 'arrow') {
        const routed = resolveConnector(el, elementsById);
        for (const pt of [routed.start, routed.end]) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 6 / camera.zoom, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = palette.blue;
          ctx.lineWidth = 2 / camera.zoom;
          ctx.fill();
          ctx.stroke();
        }
      } else if (el.kind === 'freehand') {
        const b = getGroupBounds(selectedElements, elementsById);
        if (b) {
          ctx.strokeStyle = palette.blue;
          ctx.lineWidth = 1.5 / camera.zoom;
          ctx.setLineDash([5 / camera.zoom, 4 / camera.zoom]);
          ctx.strokeRect(b.minX - 6, b.minY - 6, b.maxX - b.minX + 12, b.maxY - b.minY + 12);
          ctx.setLineDash([]);
        }
      } else {
        const { x, y, width: w, height: h, rotation } = getRect(el);
        const cx = x + w / 2;
        const cy = y + h / 2;
        ctx.save();
        if (rotation !== 0) {
          ctx.translate(cx, cy);
          ctx.rotate(rotation);
          ctx.translate(-cx, -cy);
        }
        ctx.strokeStyle = palette.blue;
        ctx.lineWidth = 1.8 / camera.zoom;
        ctx.strokeRect(x, y, w, h);

        const handles: Point[] = [
          { x, y },
          { x: cx, y },
          { x: x + w, y },
          { x: x + w, y: cy },
          { x: x + w, y: y + h },
          { x: cx, y: y + h },
          { x, y: y + h },
          { x, y: cy },
        ];
        for (const hp of handles) {
          drawHandleSquare(ctx, hp.x, hp.y, camera.zoom, palette.blue);
        }

        // Rotation handle
        const rotOffset = 26 / camera.zoom;
        ctx.beginPath();
        ctx.moveTo(cx, y);
        ctx.lineTo(cx, y - rotOffset);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, y - rotOffset, 5 / camera.zoom, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.stroke();

        ctx.restore();
      }
    } else if (selectedElements.length > 1) {
      const b = getGroupBounds(selectedElements, elementsById);
      if (b) {
        const pad = 6 / camera.zoom;
        const gx = b.minX - pad;
        const gy = b.minY - pad;
        const gw = b.maxX - b.minX + pad * 2;
        const gh = b.maxY - b.minY + pad * 2;
        ctx.strokeStyle = palette.blue;
        ctx.lineWidth = 1.6 / camera.zoom;
        ctx.setLineDash([5 / camera.zoom, 4 / camera.zoom]);
        ctx.strokeRect(gx, gy, gw, gh);
        ctx.setLineDash([]);

        for (const hp of [
          { x: gx, y: gy },
          { x: gx + gw / 2, y: gy },
          { x: gx + gw, y: gy },
          { x: gx + gw, y: gy + gh / 2 },
          { x: gx + gw, y: gy + gh },
          { x: gx + gw / 2, y: gy + gh },
          { x: gx, y: gy + gh },
          { x: gx, y: gy + gh / 2 },
        ]) {
          drawHandleSquare(ctx, hp.x, hp.y, camera.zoom, palette.blue);
        }
      }
    }

    // Remote peer selection outlines & live cursors
    if (opts.remotePeers && opts.remotePeers.length > 0) {
      for (const peer of opts.remotePeers) {
        if (peer.selectedIds.length > 0) {
          const peerEls: CRDTElement[] = [];
          for (const id of peer.selectedIds) {
            const el = elementsById.get(id);
            if (el) peerEls.push(el);
          }
          const pb = getGroupBounds(peerEls, elementsById);
          if (pb) {
            ctx.save();
            ctx.strokeStyle = peer.color;
            ctx.lineWidth = 1.6 / camera.zoom;
            ctx.setLineDash([4 / camera.zoom, 3 / camera.zoom]);
            ctx.strokeRect(pb.minX - 4, pb.minY - 4, pb.maxX - pb.minX + 8, pb.maxY - pb.minY + 8);
            ctx.restore();
          }
        }
        if (peer.cursor) {
          const cx = peer.cursor.x;
          const cy = peer.cursor.y;
          const inv = 1 / camera.zoom;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(inv, inv);
          ctx.fillStyle = peer.color;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, 17);
          ctx.lineTo(4.8, 12.8);
          ctx.lineTo(12, 12.2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.font = '600 11.5px "Bricolage Grotesque", system-ui, sans-serif';
          const tw = ctx.measureText(peer.displayName).width + 14;
          ctx.fillStyle = peer.color;
          ctx.beginPath();
          ctx.roundRect(10, 13, tw, 21, 999);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(peer.displayName, 17, 23.5);
          ctx.restore();
        }
      }
    }

    // Viewport-pin pulse halo (expanding dual ring over 1850ms)
    if (opts.pulsingElement) {
      const target = elementsById.get(opts.pulsingElement.elementId);
      const elapsed = performance.now() - opts.pulsingElement.startedAt;
      if (target && elapsed >= 0 && elapsed < 1850) {
        const bounds = getGroupBounds([target], elementsById);
        if (bounds) {
          const p = elapsed / 1850;
          const x = bounds.minX;
          const y = bounds.minY;
          const w = bounds.maxX - bounds.minX;
          const h = bounds.maxY - bounds.minY;

          ctx.save();
          const pad1 = (6 + p * 26) / Math.max(0.4, Math.min(2, camera.zoom));
          const alpha1 = Math.max(0, (1 - p) * 0.9);
          ctx.strokeStyle = `rgba(68, 56, 214, ${alpha1.toFixed(3)})`;
          ctx.lineWidth = (3.5 - p * 1.5) / camera.zoom;
          drawRoundedRect(ctx, x - pad1, y - pad1, w + pad1 * 2, h + pad1 * 2, 16 / Math.max(0.6, camera.zoom));
          ctx.stroke();

          if (p > 0.14) {
            const p2 = (p - 0.14) / 0.86;
            const pad2 = (10 + p2 * 38) / Math.max(0.4, Math.min(2, camera.zoom));
            const alpha2 = Math.max(0, (1 - p2) * 0.72);
            ctx.strokeStyle = `rgba(47, 191, 113, ${alpha2.toFixed(3)})`;
            ctx.lineWidth = (2.6 - p2 * 1.2) / camera.zoom;
            drawRoundedRect(ctx, x - pad2, y - pad2, w + pad2 * 2, h + pad2 * 2, 20 / Math.max(0.6, camera.zoom));
            ctx.stroke();
          }

          ctx.restore();
          hasAnimated = true;
        }
      }
    }

    ctx.restore();
    ctx.restore();
    return hasAnimated;
  }

  private drawPreview(
    ctx: CanvasRenderingContext2D,
    preview: TransientPreview,
    palette: ReturnType<typeof getThemeColors>,
    zoom: number,
  ): void {
    if (preview.freehandPoints && preview.freehandPoints.length > 0) {
      ctx.save();
      ctx.globalAlpha = preview.freehandHighlighter ? 0.34 : 1;
      ctx.strokeStyle = preview.freehandColor ?? palette.blue;
      ctx.lineWidth = preview.freehandWidth ?? (preview.freehandHighlighter ? 18 : 3);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      traceSmoothStroke(ctx, preview.freehandPoints);
      ctx.stroke();
      ctx.restore();
    }

    if (preview.shapeKind && preview.shapeBounds) {
      const b = preview.shapeBounds;
      const x = Math.min(b.minX, b.maxX);
      const y = Math.min(b.minY, b.maxY);
      const w = Math.abs(b.maxX - b.minX);
      const h = Math.abs(b.maxY - b.minY);
      ctx.save();
      ctx.strokeStyle = palette.blue;
      ctx.fillStyle = palette.blueSoft;
      ctx.lineWidth = 2 / zoom;
      if (preview.shapeKind === 'rect') {
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.fill();
        ctx.stroke();
      } else if (preview.shapeKind === 'round' || preview.shapeKind === 'frame') {
        drawRoundedRect(ctx, x, y, w, h, 14);
        ctx.fill();
        ctx.stroke();
      } else if (preview.shapeKind === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (preview.shapeKind === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y);
        ctx.lineTo(x + w, y + h / 2);
        ctx.lineTo(x + w / 2, y + h);
        ctx.lineTo(x, y + h / 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (preview.shapeKind === 'triangle') {
        const pts = getTriangleVertices(x, y, w, h);
        ctx.beginPath();
        ctx.moveTo(pts[0]!.x, pts[0]!.y);
        ctx.lineTo(pts[1]!.x, pts[1]!.y);
        ctx.lineTo(pts[2]!.x, pts[2]!.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (preview.shapeKind === 'star') {
        const pts = getStarVertices(x, y, w, h);
        ctx.beginPath();
        ctx.moveTo(pts[0]!.x, pts[0]!.y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i]!.x, pts[i]!.y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (preview.shapeKind === 'line') {
        ctx.beginPath();
        ctx.moveTo(b.minX, b.minY);
        ctx.lineTo(b.maxX, b.maxY);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (preview.connector) {
      const routed = buildRoutedConnector(
        preview.connector.start,
        preview.connector.end,
        preview.connector.routing,
        preview.connector.sourceNormal,
        preview.connector.targetNormal,
      );
      ctx.save();
      ctx.strokeStyle = palette.blue;
      ctx.lineWidth = 2.2 / zoom;
      ctx.setLineDash([6 / zoom, 5 / zoom]);
      drawConnectorPath(ctx, routed);
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, routed.end, routed.endAngle, 12 / zoom, palette.blue);
      ctx.restore();
    }

    if (preview.marquee) {
      const x = Math.min(preview.marquee.minX, preview.marquee.maxX);
      const y = Math.min(preview.marquee.minY, preview.marquee.maxY);
      const w = Math.abs(preview.marquee.maxX - preview.marquee.minX);
      const h = Math.abs(preview.marquee.maxY - preview.marquee.minY);
      ctx.save();
      ctx.fillStyle = palette.blueSoft;
      ctx.strokeStyle = palette.blue;
      ctx.lineWidth = 1.4 / zoom;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }

    if (preview.eraserTrail && preview.eraserTrail.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 107, 107, 0.55)';
      ctx.lineWidth = 10 / zoom;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(preview.eraserTrail[0]!.x, preview.eraserTrail[0]!.y);
      for (let i = 1; i < preview.eraserTrail.length; i += 1) {
        ctx.lineTo(preview.eraserTrail[i]!.x, preview.eraserTrail[i]!.y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }
}
