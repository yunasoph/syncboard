import type { CRDTElement } from '@syncboard/crdt';
import { ARCH_NODE_MAP } from '../nodes/catalog';
import type { BoardSession } from '../session/boardSession';
import { fitCameraToBounds, screenToWorld, zoomAtScreenPoint } from './camera';
import {
  findNearestSnapPort,
  getPortNormal,
  resolveConnector,
} from './connectors';
import {
  getArrowProps,
  getPoints,
  getProp,
  getRect,
  rotatePoint,
  STICKY_COLORS,
  worldToLocalPoint,
} from './elementModels';
import { simplifyStrokeRDP } from './freehand';
import { CanvasRenderer, getGroupBounds, type TransientPreview } from './renderer';
import { CanvasSpatialIndex } from './spatialIndex';
import type {
  Bounds,
  Camera,
  Point,
  SnapTarget,
  ToolId,
} from './types';

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface InitialElementGeom {
  id: string;
  kind: CRDTElement['kind'];
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  points?: [number, number][];
  start?: Point;
  end?: Point;
  sourceId?: string | null;
  targetId?: string | null;
}

type DragMode =
  | { kind: 'pan'; startScreen: Point; startCamera: Camera }
  | { kind: 'marquee'; startWorld: Point; additive: boolean; baseSelection: string[] }
  | {
      kind: 'move';
      batchId: string;
      startWorld: Point;
      initial: Map<string, InitialElementGeom>;
    }
  | {
      kind: 'resize-single';
      batchId: string;
      handle: ResizeHandle;
      initial: InitialElementGeom;
      startWorld: Point;
    }
  | {
      kind: 'resize-group';
      batchId: string;
      handle: ResizeHandle;
      initialBounds: Bounds;
      initial: Map<string, InitialElementGeom>;
    }
  | {
      kind: 'rotate';
      batchId: string;
      elementId: string;
      center: Point;
      startAngle: number;
      initialRotation: number;
    }
  | {
      kind: 'connector-new';
      start: Point;
      sourceId: string | null;
      sourcePort: SnapTarget['port'] | null;
      sourceNormal: Point;
      currentEnd: Point;
      snapTarget: SnapTarget | null;
    }
  | {
      kind: 'connector-endpoint';
      batchId: string;
      elementId: string;
      endpoint: 'start' | 'end';
      anchorOther: Point;
      otherNormal: Point;
      snapTarget: SnapTarget | null;
    }
  | {
      kind: 'draw-shape';
      tool: 'rect' | 'round' | 'ellipse' | 'triangle' | 'diamond' | 'star' | 'frame' | 'line';
      startWorld: Point;
      currentWorld: Point;
    }
  | {
      kind: 'freehand';
      points: [number, number][];
      isHighlighter: boolean;
      color: string;
      strokeWidth: number;
    }
  | {
      kind: 'erase';
      batchId: string;
      trail: Point[];
    };

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function getHandlePositions(x: number, y: number, w: number, h: number): Record<ResizeHandle, Point> {
  return {
    nw: { x, y },
    n: { x: x + w / 2, y },
    ne: { x: x + w, y },
    e: { x: x + w, y: y + h / 2 },
    se: { x: x + w, y: y + h },
    s: { x: x + w / 2, y: y + h },
    sw: { x, y: y + h },
    w: { x, y: y + h / 2 },
  };
}

function resizeBounds(
  b: { x: number; y: number; width: number; height: number },
  handle: ResizeHandle,
  dx: number,
  dy: number,
  lockAspect: boolean,
): { x: number; y: number; width: number; height: number } {
  let left = b.x;
  let right = b.x + b.width;
  let top = b.y;
  let bottom = b.y + b.height;

  if (handle.includes('w')) left += dx;
  if (handle.includes('e')) right += dx;
  if (handle.includes('n')) top += dy;
  if (handle.includes('s')) bottom += dy;

  let width = right - left;
  let height = bottom - top;

  const minSize = 20;
  if (width < minSize) {
    if (handle.includes('w')) left = right - minSize;
    else right = left + minSize;
    width = minSize;
  }
  if (height < minSize) {
    if (handle.includes('n')) top = bottom - minSize;
    else bottom = top + minSize;
    height = minSize;
  }

  if (lockAspect && b.height > 0 && b.width > 0) {
    const aspect = b.width / b.height;
    if (Math.abs(width / b.width - 1) > Math.abs(height / b.height - 1)) {
      height = Math.max(minSize, width / aspect);
      if (handle.includes('n')) top = bottom - height;
    } else {
      width = Math.max(minSize, height * aspect);
      if (handle.includes('w')) left = right - width;
    }
  }

  return { x: left, y: top, width, height };
}

export class CanvasInteractionController {
  private readonly canvas: HTMLCanvasElement;
  private readonly session: BoardSession;
  private readonly renderer: CanvasRenderer;
  private readonly spatialIndex = new CanvasSpatialIndex();
  private readonly unsubStore: () => void;
  private readonly unsubSession: () => void;
  private readonly unsubPeers: () => void;
  private readonly resizeObserver: ResizeObserver;

  private camera: Camera = { offsetX: 0, offsetY: 0, zoom: 1 };
  private drag: DragMode | null = null;
  private preview: TransientPreview = {};
  private lastTimeTravelActive = false;
  private lastTimeTravelOpIndex = -1;
  private spacePressed = false;
  private stickyColorIdx = 0;

  constructor(canvas: HTMLCanvasElement, session: BoardSession) {
    this.canvas = canvas;
    this.session = session;
    this.renderer = new CanvasRenderer(canvas);

    this.spatialIndex.rebuild(session.store.getElements());
    this.session.registerViewportCallbacks(
      () => this.fitToContent(),
      (nextCamera) => this.setCamera(nextCamera),
    );

    this.unsubStore = session.store.subscribe((ops, source) => {
      if (this.session.getSnapshot().timeTravel.active) {
        return; // Keep read-only replay projection visually steady until exit.
      }
      if (source === 'snapshot' || ops.length > 80) {
        this.spatialIndex.rebuild(session.store.getElements());
      } else {
        const ids = new Set<string>();
        for (const op of ops) ids.add(op.elementId);
        this.spatialIndex.syncIds(ids, (id) => session.store.getElement(id));
      }
      this.render();
    });

    this.unsubSession = session.subscribe(() => {
      const tt = session.getSnapshot().timeTravel;
      if (tt.active !== this.lastTimeTravelActive || (tt.active && tt.opIndex !== this.lastTimeTravelOpIndex)) {
        this.lastTimeTravelActive = tt.active;
        this.lastTimeTravelOpIndex = tt.opIndex;
        this.spatialIndex.rebuild(session.getRenderElements());
      }
      this.syncCursor();
      this.render();
    });

    this.unsubPeers = session.syncPort.subscribePeers(() => {
      this.render();
    });

    this.resizeObserver = new ResizeObserver(() => {
      this.render();
    });
    this.resizeObserver.observe(canvas);

    this.bindEvents();
    this.fitToContent();
  }

  destroy(): void {
    this.unsubStore();
    this.unsubSession();
    this.unsubPeers();
    this.resizeObserver.disconnect();
    this.renderer.dispose();
    this.unbindEvents();
  }

  getSpatialIndex(): CanvasSpatialIndex {
    return this.spatialIndex;
  }

  setCamera(next: Camera): void {
    this.camera = next;
    this.session.setCameraSnapshot(next);
    this.render();
  }

  fitToContent(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const bounds = this.spatialIndex.getAllBounds();
    if (!bounds) {
      this.setCamera({ offsetX: w / 2, offsetY: h / 2, zoom: 1 });
      return;
    }
    this.setCamera(fitCameraToBounds(bounds, w, h, w < 720 ? 42 : 100));
  }

  private render(): void {
    const snap = this.session.getSnapshot();
    const showPorts =
      snap.activeTool === 'arrow' ||
      this.drag?.kind === 'connector-new' ||
      this.drag?.kind === 'connector-endpoint';

    this.renderer.requestRender({
      camera: this.camera,
      theme: snap.theme,
      spatialIndex: this.spatialIndex,
      selectedIds: new Set(snap.selectedIds),
      editingElementId: snap.activeTextEdit?.elementId ?? null,
      remotePeers: this.session.syncPort.getPeers(),
      pulsingElement: snap.pulsingElement,
      preview: {
        ...this.preview,
        showPorts,
      },
      onTelemetry: (t) => {
        if (this.session.getSnapshot().showPerfHud) {
          this.session.setTelemetry(t);
        }
      },
    });
  }

  private syncCursor(): void {
    const tool = this.session.getSnapshot().activeTool;
    if (this.drag?.kind === 'pan') {
      this.canvas.style.cursor = 'grabbing';
    } else if (this.spacePressed || tool === 'pan') {
      this.canvas.style.cursor = 'grab';
    } else if (tool === 'select') {
      this.canvas.style.cursor = 'default';
    } else if (tool === 'text') {
      this.canvas.style.cursor = 'text';
    } else if (tool === 'eraser') {
      this.canvas.style.cursor = 'cell';
    } else {
      this.canvas.style.cursor = 'crosshair';
    }
  }

  private getLocalPointer(e: PointerEvent | WheelEvent | MouseEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private captureInitialGeom(ids: readonly string[]): Map<string, InitialElementGeom> {
    const map = new Map<string, InitialElementGeom>();
    const elementsById = this.spatialIndex.getElementMap();
    for (const id of ids) {
      const el = this.session.store.getElement(id);
      if (!el || el.deleted.value) continue;
      if (el.kind === 'arrow') {
        const props = getArrowProps(el);
        const routed = resolveConnector(el, elementsById);
        map.set(id, {
          id,
          kind: el.kind,
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          rotation: 0,
          start: routed.start,
          end: routed.end,
          sourceId: props.sourceId,
          targetId: props.targetId,
        });
      } else if (el.kind === 'freehand') {
        map.set(id, {
          id,
          kind: el.kind,
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          rotation: 0,
          points: getPoints(el).map(([x, y]) => [x, y]),
        });
      } else {
        const r = getRect(el);
        map.set(id, { id, kind: el.kind, ...r });
      }
    }
    return map;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.session.getSnapshot().activeTextEdit) {
      // Blur the active inline textarea so its onBlur commits text before handling the canvas click.
      const active = document.activeElement;
      if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
        active.blur();
      }
      return;
    }

    const screen = this.getLocalPointer(e);
    const world = screenToWorld(screen.x, screen.y, this.camera);
    const snap = this.session.getSnapshot();
    const tool: ToolId = snap.activeTool;

    if (e.button === 1 || this.spacePressed || tool === 'pan') {
      this.drag = {
        kind: 'pan',
        startScreen: screen,
        startCamera: { ...this.camera },
      };
      this.canvas.setPointerCapture(e.pointerId);
      this.syncCursor();
      return;
    }

    if (e.button !== 0) return;

    if (snap.timeTravel.active && tool !== 'select') {
      this.session.showToast('Time-Travel preview is read-only — exit replay to edit');
      return;
    }

    if (snap.locked && tool !== 'select') {
      this.session.showToast('Board is locked — unlock to edit');
      return;
    }

    if (tool === 'eraser') {
      const batchId = makeId('erase');
      this.drag = { kind: 'erase', batchId, trail: [world] };
      this.preview = { eraserTrail: [world] };
      const hit = this.spatialIndex.hitTestPoint(world, 12 / this.camera.zoom);
      if (hit) this.session.store.deleteElements([hit.id], { batchId });
      this.canvas.setPointerCapture(e.pointerId);
      this.render();
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      const isHighlighter = tool === 'highlighter';
      const color = isHighlighter ? '#ffe45c' : snap.strokeColor;
      const strokeWidth = isHighlighter ? Math.max(14, snap.strokeWidth * 2.4) : snap.strokeWidth;
      this.drag = {
        kind: 'freehand',
        points: [[world.x, world.y]],
        isHighlighter,
        color,
        strokeWidth,
      };
      this.preview = {
        freehandPoints: [[world.x, world.y]],
        freehandColor: color,
        freehandWidth: strokeWidth,
        freehandHighlighter: isHighlighter,
      };
      this.canvas.setPointerCapture(e.pointerId);
      this.render();
      return;
    }

    if (
      tool === 'rect' ||
      tool === 'round' ||
      tool === 'ellipse' ||
      tool === 'triangle' ||
      tool === 'diamond' ||
      tool === 'star' ||
      tool === 'frame' ||
      tool === 'line'
    ) {
      this.drag = {
        kind: 'draw-shape',
        tool,
        startWorld: world,
        currentWorld: world,
      };
      this.preview = {
        shapeKind: tool,
        shapeBounds: { minX: world.x, minY: world.y, maxX: world.x, maxY: world.y },
      };
      this.canvas.setPointerCapture(e.pointerId);
      this.render();
      return;
    }

    if (tool === 'sticky') {
      e.preventDefault();
      const id = makeId('sticky');
      const noteColor = STICKY_COLORS[this.stickyColorIdx % STICKY_COLORS.length]!;
      this.stickyColorIdx += 1;
      this.session.store.createElement({
        id,
        kind: 'sticky',
        props: {
          x: world.x - 90,
          y: world.y - 60,
          width: 180,
          height: 120,
          rotation: ((this.stickyColorIdx % 3) - 1) * 0.025,
          noteColor,
          text: '',
        },
      });
      this.session.setSelectedIds([id]);
      this.session.setTool('select');
      this.session.setActiveTextEdit({ elementId: id, field: 'text', initialValue: '' });
      return;
    }

    if (tool === 'text') {
      e.preventDefault();
      const id = makeId('text');
      this.session.store.createElement({
        id,
        kind: 'text',
        props: {
          x: world.x,
          y: world.y - 12,
          width: 240,
          height: 40,
          fontSize: 18,
          stroke: '#1b2150',
          text: '',
        },
      });
      this.session.setSelectedIds([id]);
      this.session.setTool('select');
      this.session.setActiveTextEdit({ elementId: id, field: 'text', initialValue: '' });
      return;
    }

    if (tool === 'arch_node') {
      const def = ARCH_NODE_MAP[snap.activeArchKind] ?? ARCH_NODE_MAP.microservice;
      const id = makeId('node');
      this.session.store.createElement({
        id,
        kind: 'arch_node',
        props: {
          archKind: def.kind,
          x: world.x - def.defaultWidth / 2,
          y: world.y - def.defaultHeight / 2,
          width: def.defaultWidth,
          height: def.defaultHeight,
          label: def.title,
          techTag: def.defaultTechTag,
          metric: def.defaultMetric,
        },
      });
      if (def.isContainer) {
        this.session.store.sendToBack(id);
      }
      this.session.setSelectedIds([id]);
      this.session.setTool('select');
      return;
    }

    if (tool === 'arrow') {
      const snapTarget = findNearestSnapPort(
        world,
        this.spatialIndex.getElementMap().values(),
        32 / this.camera.zoom,
      );
      const start = snapTarget ? snapTarget.position : world;
      const srcEl = snapTarget ? this.session.store.getElement(snapTarget.elementId) : undefined;
      const sourceNormal = snapTarget && srcEl ? getPortNormal(snapTarget.port, getRect(srcEl).rotation) : { x: 0, y: 0 };

      this.drag = {
        kind: 'connector-new',
        start,
        sourceId: snapTarget?.elementId ?? null,
        sourcePort: snapTarget?.port ?? null,
        sourceNormal,
        currentEnd: world,
        snapTarget,
      };
      this.preview = {
        connector: {
          start,
          end: world,
          routing: 'curved',
          sourceNormal,
          targetNormal: { x: 0, y: 0 },
        },
        snapTarget,
      };
      this.canvas.setPointerCapture(e.pointerId);
      this.render();
      return;
    }

    // SELECT TOOL: check handles on current selection first
    const hitTol = 10 / this.camera.zoom;
    const selectedIds = snap.selectedIds;

    if (!snap.locked && selectedIds.length === 1) {
      const el = this.session.store.getElement(selectedIds[0]!);
      if (el && !el.deleted.value) {
        if (el.kind === 'arrow') {
          const routed = resolveConnector(el, this.spatialIndex.getElementMap());
          const props = getArrowProps(el);
          if (Math.hypot(world.x - routed.start.x, world.y - routed.start.y) <= hitTol * 1.4) {
            const tgtEl = props.targetId ? this.session.store.getElement(props.targetId) : undefined;
            this.drag = {
              kind: 'connector-endpoint',
              batchId: makeId('conn-drag'),
              elementId: el.id,
              endpoint: 'start',
              anchorOther: routed.end,
              otherNormal: tgtEl ? getPortNormal(props.targetPort, getRect(tgtEl).rotation) : { x: 0, y: 0 },
              snapTarget: null,
            };
            this.canvas.setPointerCapture(e.pointerId);
            return;
          }
          if (Math.hypot(world.x - routed.end.x, world.y - routed.end.y) <= hitTol * 1.4) {
            const srcEl = props.sourceId ? this.session.store.getElement(props.sourceId) : undefined;
            this.drag = {
              kind: 'connector-endpoint',
              batchId: makeId('conn-drag'),
              elementId: el.id,
              endpoint: 'end',
              anchorOther: routed.start,
              otherNormal: srcEl ? getPortNormal(props.sourcePort, getRect(srcEl).rotation) : { x: 0, y: 0 },
              snapTarget: null,
            };
            this.canvas.setPointerCapture(e.pointerId);
            return;
          }
        } else if (el.kind !== 'freehand') {
          const r = getRect(el);
          const center = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
          const local = worldToLocalPoint(world, center, r.rotation);
          const rotHandle = { x: r.x + r.width / 2, y: r.y - 26 / this.camera.zoom };
          if (Math.hypot(local.x - rotHandle.x, local.y - rotHandle.y) <= hitTol * 1.3) {
            this.drag = {
              kind: 'rotate',
              batchId: makeId('rotate'),
              elementId: el.id,
              center,
              startAngle: Math.atan2(world.y - center.y, world.x - center.x),
              initialRotation: r.rotation,
            };
            this.canvas.setPointerCapture(e.pointerId);
            return;
          }
          const handles = getHandlePositions(r.x, r.y, r.width, r.height);
          for (const [handleName, hp] of Object.entries(handles) as Array<[ResizeHandle, Point]>) {
            if (Math.hypot(local.x - hp.x, local.y - hp.y) <= hitTol * 1.2) {
              this.drag = {
                kind: 'resize-single',
                batchId: makeId('resize'),
                handle: handleName,
                initial: { id: el.id, kind: el.kind, ...r },
                startWorld: world,
              };
              this.canvas.setPointerCapture(e.pointerId);
              return;
            }
          }
        }
      }
    } else if (!snap.locked && selectedIds.length > 1) {
      const elements = selectedIds
        .map((id) => this.spatialIndex.getElementMap().get(id))
        .filter((el): el is CRDTElement => el !== undefined);
      const gb = getGroupBounds(elements, this.spatialIndex.getElementMap());
      if (gb) {
        const pad = 6 / this.camera.zoom;
        const handles = getHandlePositions(
          gb.minX - pad,
          gb.minY - pad,
          gb.maxX - gb.minX + pad * 2,
          gb.maxY - gb.minY + pad * 2,
        );
        for (const [handleName, hp] of Object.entries(handles) as Array<[ResizeHandle, Point]>) {
          if (Math.hypot(world.x - hp.x, world.y - hp.y) <= hitTol * 1.2) {
            this.drag = {
              kind: 'resize-group',
              batchId: makeId('group-resize'),
              handle: handleName,
              initialBounds: gb,
              initial: this.captureInitialGeom(selectedIds),
            };
            this.canvas.setPointerCapture(e.pointerId);
            return;
          }
        }
      }
    }

    // Hit-test elements
    const hit = this.spatialIndex.hitTestPoint(world, 9 / this.camera.zoom);
    if (!hit) {
      const additive = e.shiftKey;
      const baseSelection = additive ? selectedIds.slice() : [];
      if (!additive) this.session.setSelectedIds([]);
      this.drag = {
        kind: 'marquee',
        startWorld: world,
        additive,
        baseSelection,
      };
      this.preview = {
        marquee: { minX: world.x, minY: world.y, maxX: world.x, maxY: world.y },
      };
      this.canvas.setPointerCapture(e.pointerId);
      this.render();
      return;
    }

    let nextSelection: string[];
    if (e.shiftKey) {
      nextSelection = selectedIds.includes(hit.id)
        ? selectedIds.filter((id) => id !== hit.id)
        : [...selectedIds, hit.id];
    } else if (selectedIds.includes(hit.id)) {
      nextSelection = selectedIds;
    } else {
      nextSelection = [hit.id];
    }
    this.session.setSelectedIds(nextSelection);

    if (snap.timeTravel.active) {
      this.session.showToast('Time-Travel preview is read-only — exit replay to edit');
      return;
    }

    if (snap.locked) {
      this.session.showToast('Board is locked — unlock to move items');
      return;
    }

    this.drag = {
      kind: 'move',
      batchId: makeId('move'),
      startWorld: world,
      initial: this.captureInitialGeom(nextSelection),
    };
    this.canvas.setPointerCapture(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent): void => {
    const screen = this.getLocalPointer(e);
    const world = screenToWorld(screen.x, screen.y, this.camera);
    const snap = this.session.getSnapshot();
    this.session.syncPort.publishPresence({
      cursor: world,
      activeTool: snap.activeTool,
      selectedIds: snap.selectedIds,
    });

    const drag = this.drag;
    if (!drag) return;

    if (drag.kind === 'pan') {
      this.setCamera({
        ...drag.startCamera,
        offsetX: drag.startCamera.offsetX + (screen.x - drag.startScreen.x),
        offsetY: drag.startCamera.offsetY + (screen.y - drag.startScreen.y),
      });
      return;
    }

    if (drag.kind === 'freehand') {
      const last = drag.points[drag.points.length - 1]!;
      if (Math.hypot(world.x - last[0], world.y - last[1]) >= 1.5) {
        drag.points.push([world.x, world.y]);
        this.preview = {
          freehandPoints: drag.points,
          freehandColor: drag.color,
          freehandWidth: drag.strokeWidth,
          freehandHighlighter: drag.isHighlighter,
        };
        this.render();
      }
      return;
    }

    if (drag.kind === 'draw-shape') {
      let end = world;
      if (e.shiftKey) {
        const dx = world.x - drag.startWorld.x;
        const dy = world.y - drag.startWorld.y;
        const size = Math.max(Math.abs(dx), Math.abs(dy));
        end = {
          x: drag.startWorld.x + Math.sign(dx || 1) * size,
          y: drag.startWorld.y + Math.sign(dy || 1) * size,
        };
      }
      drag.currentWorld = end;
      this.preview = {
        shapeKind: drag.tool,
        shapeBounds: {
          minX: drag.startWorld.x,
          minY: drag.startWorld.y,
          maxX: end.x,
          maxY: end.y,
        },
      };
      this.render();
      return;
    }

    if (drag.kind === 'marquee') {
      const marquee: Bounds = {
        minX: Math.min(drag.startWorld.x, world.x),
        minY: Math.min(drag.startWorld.y, world.y),
        maxX: Math.max(drag.startWorld.x, world.x),
        maxY: Math.max(drag.startWorld.y, world.y),
      };
      this.preview = { marquee };
      const hits = this.spatialIndex.queryMarquee(marquee).map((el) => el.id);
      this.session.setSelectedIds([...drag.baseSelection, ...hits]);
      this.render();
      return;
    }

    if (drag.kind === 'erase') {
      drag.trail.push(world);
      if (drag.trail.length > 18) drag.trail.shift();
      this.preview = { eraserTrail: drag.trail };
      const hit = this.spatialIndex.hitTestPoint(world, 12 / this.camera.zoom);
      if (hit) this.session.store.deleteElements([hit.id], { batchId: drag.batchId });
      this.render();
      return;
    }

    if (drag.kind === 'connector-new') {
      const snapTarget = findNearestSnapPort(
        world,
        this.spatialIndex.getElementMap().values(),
        32 / this.camera.zoom,
        drag.sourceId ?? undefined,
      );
      const end = snapTarget ? snapTarget.position : world;
      const tgtEl = snapTarget ? this.session.store.getElement(snapTarget.elementId) : undefined;
      const targetNormal =
        snapTarget && tgtEl ? getPortNormal(snapTarget.port, getRect(tgtEl).rotation) : { x: 0, y: 0 };
      drag.currentEnd = end;
      drag.snapTarget = snapTarget;
      this.preview = {
        connector: {
          start: drag.start,
          end,
          routing: 'curved',
          sourceNormal: drag.sourceNormal,
          targetNormal,
        },
        snapTarget,
      };
      this.render();
      return;
    }

    if (drag.kind === 'connector-endpoint') {
      const snapTarget = findNearestSnapPort(
        world,
        this.spatialIndex.getElementMap().values(),
        32 / this.camera.zoom,
        drag.elementId,
      );
      const pt = snapTarget ? snapTarget.position : world;
      drag.snapTarget = snapTarget;
      const patch =
        drag.endpoint === 'start'
          ? {
              start: pt,
              sourceId: snapTarget?.elementId ?? null,
              sourcePort: snapTarget?.port ?? null,
            }
          : {
              end: pt,
              targetId: snapTarget?.elementId ?? null,
              targetPort: snapTarget?.port ?? null,
            };
      this.session.store.updateElementProps(drag.elementId, patch, { batchId: drag.batchId });
      this.preview = { snapTarget };
      this.render();
      return;
    }

    if (drag.kind === 'move') {
      const dx = world.x - drag.startWorld.x;
      const dy = world.y - drag.startWorld.y;
      for (const init of drag.initial.values()) {
        if (init.kind === 'arrow') {
          const patch: Record<string, unknown> = {};
          if (!init.sourceId && init.start) {
            patch['start'] = { x: init.start.x + dx, y: init.start.y + dy };
          }
          if (!init.targetId && init.end) {
            patch['end'] = { x: init.end.x + dx, y: init.end.y + dy };
          }
          if (Object.keys(patch).length > 0) {
            this.session.store.updateElementProps(init.id, patch, { batchId: drag.batchId });
          }
        } else if (init.kind === 'freehand' && init.points) {
          this.session.store.updateElementProps(
            init.id,
            { points: init.points.map(([px, py]) => [px + dx, py + dy]) },
            { batchId: drag.batchId },
          );
        } else {
          this.session.store.updateElementProps(
            init.id,
            { x: init.x + dx, y: init.y + dy },
            { batchId: drag.batchId },
          );
        }
      }
      return;
    }

    if (drag.kind === 'resize-single') {
      const init = drag.initial;
      const center = { x: init.x + init.width / 2, y: init.y + init.height / 2 };
      const startLocal = worldToLocalPoint(drag.startWorld, center, init.rotation);
      const currLocal = worldToLocalPoint(world, center, init.rotation);
      const next = resizeBounds(
        init,
        drag.handle,
        currLocal.x - startLocal.x,
        currLocal.y - startLocal.y,
        e.shiftKey,
      );
      this.session.store.updateElementProps(init.id, next, { batchId: drag.batchId });
      return;
    }

    if (drag.kind === 'resize-group') {
      const ib = drag.initialBounds;
      const origW = Math.max(1, ib.maxX - ib.minX);
      const origH = Math.max(1, ib.maxY - ib.minY);
      const dx = drag.handle.includes('e')
        ? world.x - ib.maxX
        : drag.handle.includes('w')
          ? world.x - ib.minX
          : 0;
      const dy = drag.handle.includes('s')
        ? world.y - ib.maxY
        : drag.handle.includes('n')
          ? world.y - ib.minY
          : 0;
      const nextGroup = resizeBounds(
        { x: ib.minX, y: ib.minY, width: origW, height: origH },
        drag.handle,
        dx,
        dy,
        true,
      );
      const sx = nextGroup.width / origW;
      const sy = nextGroup.height / origH;
      for (const init of drag.initial.values()) {
        if (init.kind === 'freehand' && init.points) {
          this.session.store.updateElementProps(
            init.id,
            {
              points: init.points.map(([px, py]) => [
                nextGroup.x + (px - ib.minX) * sx,
                nextGroup.y + (py - ib.minY) * sy,
              ]),
            },
            { batchId: drag.batchId },
          );
        } else if (init.kind !== 'arrow') {
          this.session.store.updateElementProps(
            init.id,
            {
              x: nextGroup.x + (init.x - ib.minX) * sx,
              y: nextGroup.y + (init.y - ib.minY) * sy,
              width: Math.max(20, init.width * sx),
              height: Math.max(20, init.height * sy),
            },
            { batchId: drag.batchId },
          );
        }
      }
      return;
    }

    if (drag.kind === 'rotate') {
      const currentAngle = Math.atan2(world.y - drag.center.y, world.x - drag.center.x);
      let nextRot = drag.initialRotation + (currentAngle - drag.startAngle);
      if (e.shiftKey) {
        const snapRad = Math.PI / 12; // 15 deg
        nextRot = Math.round(nextRot / snapRad) * snapRad;
      }
      this.session.store.updateElementProps(
        drag.elementId,
        { rotation: nextRot },
        { batchId: drag.batchId },
      );
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }

    if (drag.kind === 'freehand') {
      const simplified = simplifyStrokeRDP(drag.points, drag.isHighlighter ? 2.5 : 1.8);
      if (simplified.length >= 1) {
        this.session.store.createElement({
          id: makeId('ink'),
          kind: 'freehand',
          props: {
            points: simplified,
            stroke: drag.color,
            strokeWidth: drag.strokeWidth,
            isHighlighter: drag.isHighlighter,
          },
        });
      }
    } else if (drag.kind === 'draw-shape') {
      const x = Math.min(drag.startWorld.x, drag.currentWorld.x);
      const y = Math.min(drag.startWorld.y, drag.currentWorld.y);
      const rawW = Math.abs(drag.currentWorld.x - drag.startWorld.x);
      const rawH = Math.abs(drag.currentWorld.y - drag.startWorld.y);
      const snap = this.session.getSnapshot();

      if (drag.tool === 'line') {
        const dist = Math.hypot(
          drag.currentWorld.x - drag.startWorld.x,
          drag.currentWorld.y - drag.startWorld.y,
        );
        const end =
          dist < 8 ? { x: drag.startWorld.x + 160, y: drag.startWorld.y } : drag.currentWorld;
        const id = makeId('line');
        this.session.store.createElement({
          id,
          kind: 'arrow',
          props: {
            start: drag.startWorld,
            end,
            sourceId: null,
            sourcePort: null,
            targetId: null,
            targetPort: null,
            routing: 'straight',
            endArrow: false,
            animated: false,
            stroke: snap.strokeColor,
            strokeWidth: snap.strokeWidth,
            strokeStyle: 'solid',
          },
        });
        this.session.setSelectedIds([id]);
      } else {
        const w = rawW < 10 && rawH < 10 ? (drag.tool === 'frame' ? 420 : 140) : Math.max(24, rawW);
        const h = rawW < 10 && rawH < 10 ? (drag.tool === 'frame' ? 280 : 100) : Math.max(24, rawH);
        const elementKind = drag.tool === 'round' ? 'rect' : drag.tool;
        const id = makeId(drag.tool);
        const activeFill = snap.fillEnabled ? `${snap.strokeColor}26` : 'transparent';
        this.session.store.createElement({
          id,
          kind: elementKind,
          props: {
            x,
            y,
            width: w,
            height: h,
            rotation: 0,
            cornerRadius: drag.tool === 'round' ? 16 : 0,
            stroke: drag.tool === 'frame' ? '#5a5e8a' : snap.strokeColor,
            fill: drag.tool === 'frame' ? 'transparent' : activeFill,
            strokeWidth: drag.tool === 'frame' ? 1.5 : snap.strokeWidth,
            strokeStyle: 'solid',
            ...(drag.tool === 'frame' ? { title: 'Frame' } : { text: '' }),
          },
        });
        if (drag.tool === 'frame') {
          this.session.store.sendToBack(id);
        }
        this.session.setSelectedIds([id]);
      }
      this.session.setTool('select');
    } else if (drag.kind === 'connector-new') {
      const dist = Math.hypot(drag.currentEnd.x - drag.start.x, drag.currentEnd.y - drag.start.y);
      if (dist > 14 || drag.snapTarget) {
        const id = makeId('arrow');
        this.session.store.createElement({
          id,
          kind: 'arrow',
          props: {
            start: drag.start,
            end: drag.currentEnd,
            sourceId: drag.sourceId,
            sourcePort: drag.sourcePort,
            targetId: drag.snapTarget?.elementId ?? null,
            targetPort: drag.snapTarget?.port ?? null,
            routing: 'curved',
            endArrow: true,
            animated: false,
            stroke: '#656b92',
            strokeWidth: 2,
            strokeStyle: 'solid',
          },
        });
        this.session.setSelectedIds([id]);
      }
      this.session.setTool('select');
    }

    this.preview = {};
    this.syncCursor();
    this.render();
  };

  private onDoubleClick = (e: MouseEvent): void => {
    const screen = this.getLocalPointer(e);
    const world = screenToWorld(screen.x, screen.y, this.camera);
    const hit = this.spatialIndex.hitTestPoint(world, 10 / this.camera.zoom);
    if (!hit) return;

    if (hit.kind === 'sticky' || hit.kind === 'text' || hit.kind === 'rect' || hit.kind === 'ellipse' || hit.kind === 'diamond' || hit.kind === 'triangle' || hit.kind === 'star') {
      this.session.setActiveTextEdit({
        elementId: hit.id,
        field: 'text',
        initialValue: getProp<string>(hit, 'text', ''),
      });
    } else if (hit.kind === 'arch_node' || hit.kind === 'arrow') {
      this.session.setActiveTextEdit({
        elementId: hit.id,
        field: 'label',
        initialValue: getProp<string>(hit, 'label', ''),
      });
    } else if (hit.kind === 'frame') {
      this.session.setActiveTextEdit({
        elementId: hit.id,
        field: 'title',
        initialValue: getProp<string>(hit, 'title', 'Frame'),
      });
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
      this.setCamera({
        ...this.camera,
        offsetX: this.camera.offsetX - e.deltaY,
        offsetY: this.camera.offsetY - e.deltaX,
      });
      return;
    }
    const screen = this.getLocalPointer(e);
    const factor = e.deltaY < 0 ? 1.09 : 1 / 1.09;
    this.setCamera(zoomAtScreenPoint(this.camera, screen.x, screen.y, this.camera.zoom * factor));
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    const isTyping =
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable);

    if (e.key === 'Escape') {
      this.session.setActiveTextEdit(null);
      this.session.closeArchDrawer();
      this.session.setShortcutsOpen(false);
      this.session.setSelectedIds([]);
      this.session.setTool('select');
      return;
    }

    if (isTyping) return;

    if (e.code === 'Space' && !e.repeat) {
      this.spacePressed = true;
      this.syncCursor();
      return;
    }

    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.session.redo();
      else this.session.undo();
      return;
    }
    if (mod && key === 'y') {
      e.preventDefault();
      this.session.redo();
      return;
    }
    if (mod && key === 'c') {
      this.session.copySelection();
      return;
    }
    if (mod && key === 'v') {
      this.session.pasteClipboard();
      return;
    }
    if (mod && key === 'd') {
      e.preventDefault();
      this.session.duplicateSelection();
      return;
    }
    if (mod && key === 'a') {
      e.preventDefault();
      this.session.selectAll();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (this.session.getSnapshot().selectedIds.length > 0) {
        e.preventDefault();
        this.session.deleteSelection();
      }
      return;
    }
    if (e.key === ']') {
      this.session.bringSelectionToFront();
      return;
    }
    if (e.key === '[') {
      this.session.sendSelectionToBack();
      return;
    }
    if (e.key === '?') {
      e.preventDefault();
      this.session.setShortcutsOpen(!this.session.getSnapshot().shortcutsOpen);
      return;
    }

    if (mod) return;

    const toolShortcuts: Record<string, ToolId> = {
      v: 'select',
      h: 'pan',
      p: 'pen',
      m: 'highlighter',
      r: 'rect',
      u: 'round',
      o: 'ellipse',
      g: 'triangle',
      d: 'diamond',
      w: 'star',
      l: 'line',
      s: 'sticky',
      t: 'text',
      a: 'arrow',
      f: 'frame',
      e: 'eraser',
    };

    const mapped = toolShortcuts[key];
    if (mapped) {
      e.preventDefault();
      this.session.setTool(mapped);
    } else if (key === 'n') {
      e.preventDefault();
      this.session.toggleArchDrawer();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      this.spacePressed = false;
      this.syncCursor();
    }
  };

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private unbindEvents(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }
}

// Re-export helper for external modules
export { rotatePoint };
