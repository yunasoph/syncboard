import { CRDTStore, projectOpsAt, type CRDTElement, type CRDTOp } from '@syncboard/crdt';
import {
  LocalStandaloneAdapter,
  seedStarterRateLimiter,
  seedTemplateBrainstorming,
  seedTemplateKanban,
  seedTemplateSimpleFlow,
} from '../adapters/localStandaloneAdapter';
import { seedStressTestElements } from '../canvas/stressSeed';
import type {
  ActiveTextEdit,
  ArchNodeKind,
  Camera,
  RenderTelemetry,
  ThemeMode,
  ToolId,
} from '../canvas/types';
import { getRect } from '../canvas/elementModels';
import type { RoomStarterKind, ViewportPin } from '../ports/appPorts';
import type { BoardSyncPort, BoardSyncStatus } from '../ports/boardSyncPort';

export interface TimeTravelState {
  active: boolean;
  loading: boolean;
  playing: boolean;
  speed: 1 | 2 | 5;
  opIndex: number;
  totalOps: number;
  projectedHash: string;
  lastOp: CRDTOp | null;
}

export interface PulsingElementState {
  elementId: string;
  startedAt: number;
}

export interface BoardSessionSnapshot {
  title: string;
  roomCode: string;
  boardHash: string;
  shortHash: string;
  elementCount: number;
  canUndo: boolean;
  canRedo: boolean;
  activeTool: ToolId;
  activeArchKind: ArchNodeKind;
  archDrawerOpen: boolean;
  selectedIds: string[];
  zoom: number;
  theme: ThemeMode;
  syncStatus: BoardSyncStatus;
  showPerfHud: boolean;
  shortcutsOpen: boolean;
  activeTextEdit: ActiveTextEdit | null;
  telemetry: RenderTelemetry;
  strokeColor: string;
  fillColor: string;
  fillEnabled: boolean;
  strokeWidth: number;
  locked: boolean;
  timeTravel: TimeTravelState;
  pulsingElement: PulsingElementState | null;
}

const THEME_STORAGE_KEY = 'syncboard:theme:v1';

function readInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access errors.
  }
  return 'light';
}

function createClientId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `web-${rand}`;
}

export class BoardSession {
  readonly store: CRDTStore;
  readonly syncPort: BoardSyncPort;
  readonly roomCode: string;

  private readonly uiListeners = new Set<() => void>();
  private unsubStore: (() => void) | null = null;
  private unsubStatus: (() => void) | null = null;
  private fitCallback: (() => void) | null = null;
  private cameraCallback: ((camera: Camera) => void) | null = null;
  private toastCallback: ((msg: string) => void) | null = null;
  private currentCamera: Camera = { offsetX: 0, offsetY: 0, zoom: 1 };

  private state: BoardSessionSnapshot;
  private clipboard: CRDTElement[] = [];
  private replayData: { baseSnapshot: CRDTElement[]; ops: CRDTOp[] } | null = null;
  private replayElements: CRDTElement[] | null = null;
  private flyRafId: number | null = null;
  private pulseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options?: {
    syncPort?: BoardSyncPort;
    roomCode?: string;
    title?: string;
    starter?: RoomStarterKind;
    onToast?: (msg: string) => void;
  }) {
    this.roomCode = (options?.roomCode ?? 'SYNC-3KQ8M').toUpperCase();
    this.toastCallback = options?.onToast ?? null;
    this.store = new CRDTStore(createClientId());
    this.syncPort =
      options?.syncPort ??
      new LocalStandaloneAdapter({
        roomCode: this.roomCode,
        title: options?.title,
        starter: options?.starter,
      });
    this.syncPort.connect(this.store);

    const initialTitle =
      options?.title ??
      (this.syncPort instanceof LocalStandaloneAdapter
        ? this.syncPort.getInitialTitle()
        : 'Untitled board');
    const initialHash = this.store.getBoardHash();
    const initialTheme = readInitialTheme();
    this.applyThemeAttribute(initialTheme);

    this.state = {
      title: initialTitle,
      roomCode: this.roomCode,
      boardHash: initialHash,
      shortHash: initialHash.slice(0, 8),
      elementCount: this.store.getElements().length,
      canUndo: this.store.canUndo(),
      canRedo: this.store.canRedo(),
      activeTool: 'select',
      activeArchKind: 'microservice',
      archDrawerOpen: false,
      selectedIds: [],
      zoom: 1,
      theme: initialTheme,
      syncStatus: this.syncPort.getStatus(),
      showPerfHud: false,
      shortcutsOpen: false,
      activeTextEdit: null,
      telemetry: { fps: 60, visibleCount: 0, totalCount: 0, frameTimeMs: 0 },
      strokeColor: '#1b1d4d',
      fillColor: 'transparent',
      fillEnabled: false,
      strokeWidth: 3,
      locked: false,
      timeTravel: {
        active: false,
        loading: false,
        playing: false,
        speed: 1,
        opIndex: 0,
        totalOps: 0,
        projectedHash: initialHash,
        lastOp: null,
      },
      pulsingElement: null,
    };

    this.mount();
  }

  mount(): void {
    this.syncPort.connect(this.store);
    if (!this.unsubStore) {
      this.unsubStore = this.store.subscribe((ops, source) => {
        if (source === 'local' || source === 'undo' || source === 'redo') {
          this.syncPort.publishLocalOps(ops);
        }
        const nextHash = this.store.getBoardHash();
        const liveIds = new Set(this.store.getElements().map((e) => e.id));
        const prunedSelection = this.state.selectedIds.filter((id) => liveIds.has(id));
        this.patchState({
          boardHash: nextHash,
          shortHash: nextHash.slice(0, 8),
          elementCount: liveIds.size,
          canUndo: this.store.canUndo(),
          canRedo: this.store.canRedo(),
          selectedIds: prunedSelection,
        });
      });
    }

    if (!this.unsubStatus) {
      this.unsubStatus = this.syncPort.subscribeStatus((syncStatus) => {
        this.patchState({ syncStatus });
      });
    }
  }

  destroy(): void {
    if (this.flyRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.flyRafId);
      this.flyRafId = null;
    }
    if (this.pulseTimer !== null) {
      globalThis.clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
    this.unsubStore?.();
    this.unsubStore = null;
    this.unsubStatus?.();
    this.unsubStatus = null;
    this.syncPort.disconnect();
  }

  setToastHandler(handler: ((msg: string) => void) | null): void {
    this.toastCallback = handler;
  }

  showToast(msg: string): void {
    this.toastCallback?.(msg);
  }

  getSnapshot = (): BoardSessionSnapshot => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.uiListeners.add(listener);
    return () => {
      this.uiListeners.delete(listener);
    };
  };

  registerViewportCallbacks(fit: () => void, setCamera: (camera: Camera) => void): void {
    this.fitCallback = fit;
    this.cameraCallback = setCamera;
  }

  getCamera(): Camera {
    return this.currentCamera;
  }

  setCameraSnapshot(camera: Camera): void {
    this.currentCamera = camera;
    if (Math.abs(camera.zoom - this.state.zoom) > 0.002) {
      this.patchState({ zoom: camera.zoom });
    }
  }

  flyToWorldPoint(worldX: number, worldY: number, zoom: number, viewW: number, viewH: number): void {
    this.cameraCallback?.({
      zoom,
      offsetX: viewW / 2 - worldX * zoom,
      offsetY: viewH / 2 - worldY * zoom,
    });
  }

  pulseElement(elementId: string): void {
    if (this.pulseTimer !== null) {
      globalThis.clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.patchState({ pulsingElement: { elementId, startedAt } });
    this.pulseTimer = globalThis.setTimeout(() => {
      this.pulseTimer = null;
      this.patchState({ pulsingElement: null });
    }, 1900);
  }

  flyToViewportPin(pin: ViewportPin, viewW: number, viewH: number): void {
    let targetX = pin.x;
    let targetY = pin.y;
    let resolvedElementId: string | null = null;

    if (pin.elementId) {
      const el = this.store.getElement(pin.elementId);
      if (el && !el.deleted.value) {
        resolvedElementId = el.id;
        if (el.kind !== 'arrow' && el.kind !== 'freehand') {
          const rect = getRect(el);
          targetX = rect.x + rect.width / 2;
          targetY = rect.y + rect.height / 2;
        }
      }
    }

    const targetZoom = Math.max(0.25, Math.min(3, pin.zoom || 1.25));
    const endCam: Camera = {
      zoom: targetZoom,
      offsetX: viewW / 2 - targetX * targetZoom,
      offsetY: viewH / 2 - targetY * targetZoom,
    };

    if (this.flyRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.flyRafId);
      this.flyRafId = null;
    }

    if (typeof requestAnimationFrame === 'undefined') {
      this.cameraCallback?.(endCam);
      if (resolvedElementId) this.pulseElement(resolvedElementId);
      return;
    }

    const startCam = { ...this.currentCamera };
    const startTime = performance.now();
    const duration = 520;

    if (resolvedElementId) {
      this.pulseElement(resolvedElementId);
    }

    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startTime) / duration));
      const ease = 1 - Math.pow(1 - t, 3);
      this.cameraCallback?.({
        zoom: startCam.zoom + (endCam.zoom - startCam.zoom) * ease,
        offsetX: startCam.offsetX + (endCam.offsetX - startCam.offsetX) * ease,
        offsetY: startCam.offsetY + (endCam.offsetY - startCam.offsetY) * ease,
      });
      if (t < 1) {
        this.flyRafId = requestAnimationFrame(step);
      } else {
        this.flyRafId = null;
      }
    };

    this.flyRafId = requestAnimationFrame(step);
  }

  zoomBy(factor: number, viewportWidth: number, viewportHeight: number): void {
    const cam = this.currentCamera;
    const nextZoom = Math.min(4, Math.max(0.1, cam.zoom * factor));
    const ratio = nextZoom / cam.zoom;
    const cx = viewportWidth / 2;
    const cy = viewportHeight / 2;
    this.cameraCallback?.({
      zoom: nextZoom,
      offsetX: cx - (cx - cam.offsetX) * ratio,
      offsetY: cy - (cy - cam.offsetY) * ratio,
    });
  }

  resetZoom(viewportWidth: number, viewportHeight: number): void {
    const cam = this.currentCamera;
    const ratio = 1 / cam.zoom;
    const cx = viewportWidth / 2;
    const cy = viewportHeight / 2;
    this.cameraCallback?.({
      zoom: 1,
      offsetX: cx - (cx - cam.offsetX) * ratio,
      offsetY: cy - (cy - cam.offsetY) * ratio,
    });
  }

  fitToContent(): void {
    this.fitCallback?.();
  }

  setTitle(title: string): void {
    const cleaned = title.trim() || 'Untitled board';
    if (this.syncPort instanceof LocalStandaloneAdapter) {
      this.syncPort.setTitle(cleaned);
    }
    this.patchState({ title: cleaned });
  }

  toggleLocked(): void {
    const next = !this.state.locked;
    this.patchState({ locked: next });
    this.showToast(next ? 'Board locked' : 'Board unlocked');
  }

  setTool(tool: ToolId): void {
    this.patchState({
      activeTool: tool,
      archDrawerOpen: tool === 'arch_node' ? true : this.state.archDrawerOpen,
    });
  }

  toggleArchDrawer(): void {
    const nextOpen = !this.state.archDrawerOpen;
    this.patchState({
      archDrawerOpen: nextOpen,
      activeTool: nextOpen
        ? 'arch_node'
        : this.state.activeTool === 'arch_node'
          ? 'select'
          : this.state.activeTool,
    });
  }

  closeArchDrawer(): void {
    this.patchState({
      archDrawerOpen: false,
      activeTool: this.state.activeTool === 'arch_node' ? 'select' : this.state.activeTool,
    });
  }

  pickArchNodeKind(kind: ArchNodeKind): void {
    if (this.state.locked) {
      this.showToast('Board is locked — unlock to edit');
      return;
    }
    this.patchState({
      activeArchKind: kind,
      activeTool: 'arch_node',
      archDrawerOpen: false,
    });
  }

  setSelectedIds(ids: readonly string[]): void {
    const next = Array.from(new Set(ids));
    if (
      next.length === this.state.selectedIds.length &&
      next.every((id, idx) => id === this.state.selectedIds[idx])
    ) {
      return;
    }
    this.patchState({ selectedIds: next });
  }

  setActiveTextEdit(edit: ActiveTextEdit | null): void {
    this.patchState({ activeTextEdit: edit });
  }

  setTheme(theme: ThemeMode): void {
    this.applyThemeAttribute(theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors.
    }
    this.patchState({ theme });
  }

  toggleTheme(): void {
    this.setTheme(this.state.theme === 'light' ? 'dark' : 'light');
  }

  togglePerfHud(): void {
    this.patchState({ showPerfHud: !this.state.showPerfHud });
  }

  setShortcutsOpen(open: boolean): void {
    this.patchState({ shortcutsOpen: open });
  }

  setTelemetry(telemetry: RenderTelemetry): void {
    this.state = { ...this.state, telemetry };
    this.emitUi();
  }

  setStrokeColor(color: string): void {
    const nextFill = this.state.fillEnabled ? `${color}26` : this.state.fillColor;
    this.patchState({ strokeColor: color, fillColor: nextFill });
    if (this.state.selectedIds.length > 0 && !this.state.locked && !this.state.timeTravel.active) {
      const bid = `color-${Date.now()}`;
      for (const id of this.state.selectedIds) {
        const el = this.store.getElement(id);
        if (!el) continue;
        if (el.kind === 'arch_node') {
          this.store.updateElementProps(id, { accentColor: color }, { batchId: bid });
        } else {
          const patch: Record<string, unknown> = { stroke: color };
          if (this.state.fillEnabled) patch['fill'] = `${color}26`;
          this.store.updateElementProps(id, patch, { batchId: bid });
        }
      }
    }
  }

  toggleFill(): void {
    const next = !this.state.fillEnabled;
    const fillVal = next ? `${this.state.strokeColor}26` : 'transparent';
    this.patchState({ fillEnabled: next, fillColor: fillVal });
    if (this.state.selectedIds.length > 0 && !this.state.locked) {
      this.updateSelectedProps({ fill: fillVal });
    }
  }

  setStrokeWidth(width: number): void {
    const clamped = Math.max(1, Math.min(14, width));
    this.patchState({ strokeWidth: clamped });
    if (this.state.selectedIds.length > 0 && !this.state.locked) {
      this.updateSelectedProps({ strokeWidth: clamped }, `sw-${Date.now()}`);
    }
  }

  setDefaultColors(strokeColor?: string, fillColor?: string): void {
    this.patchState({
      strokeColor: strokeColor ?? this.state.strokeColor,
      fillColor: fillColor ?? this.state.fillColor,
    });
  }

  undo(): void {
    if (this.state.locked) {
      this.showToast('Board is locked — unlock to edit');
      return;
    }
    this.store.undo();
  }

  redo(): void {
    if (this.state.locked) {
      this.showToast('Board is locked — unlock to edit');
      return;
    }
    this.store.redo();
  }

  deleteSelection(): void {
    if (this.state.locked) {
      this.showToast('Board is locked — unlock to edit');
      return;
    }
    if (this.state.selectedIds.length === 0) return;
    this.store.deleteElements(this.state.selectedIds);
    this.patchState({ selectedIds: [] });
  }

  bringSelectionToFront(): void {
    if (this.state.locked) return;
    const batchId = `front-${Date.now()}`;
    for (const id of this.state.selectedIds) {
      this.store.bringToFront(id, { batchId });
    }
  }

  sendSelectionToBack(): void {
    if (this.state.locked) return;
    const batchId = `back-${Date.now()}`;
    for (const id of [...this.state.selectedIds].reverse()) {
      this.store.sendToBack(id, { batchId });
    }
  }

  copySelection(): void {
    const selected: CRDTElement[] = [];
    for (const id of this.state.selectedIds) {
      const el = this.store.getElement(id);
      if (el && !el.deleted.value) selected.push(el);
    }
    this.clipboard = selected;
  }

  pasteClipboard(offset = 28): string[] {
    if (this.state.locked) {
      this.showToast('Board is locked — unlock to edit');
      return [];
    }
    if (this.clipboard.length === 0) return [];
    const batchId = `paste-${Date.now()}`;
    const idMap = new Map<string, string>();
    const newIds: string[] = [];

    for (const el of this.clipboard) {
      const nextId = `${el.kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      idMap.set(el.id, nextId);
      newIds.push(nextId);
    }

    for (const el of this.clipboard) {
      const nextId = idMap.get(el.id)!;
      const props: Record<string, unknown> = {};
      for (const key of Object.keys(el.props)) {
        const val = el.props[key]?.value;
        if (val !== undefined) props[key] = structuredClone(val);
      }

      if (el.kind === 'arrow') {
        const srcId = props['sourceId'] as string | null;
        const tgtId = props['targetId'] as string | null;
        const mappedSrc = srcId ? idMap.get(srcId) ?? null : null;
        const mappedTgt = tgtId ? idMap.get(tgtId) ?? null : null;
        props['sourceId'] = mappedSrc;
        props['targetId'] = mappedTgt;
        if (!mappedSrc) {
          props['sourcePort'] = null;
          const s = (props['start'] as { x: number; y: number } | undefined) ?? { x: 0, y: 0 };
          props['start'] = { x: s.x + offset, y: s.y + offset };
        }
        if (!mappedTgt) {
          props['targetPort'] = null;
          const e = (props['end'] as { x: number; y: number } | undefined) ?? { x: 100, y: 0 };
          props['end'] = { x: e.x + offset, y: e.y + offset };
        }
      } else if (el.kind === 'freehand') {
        const pts = (props['points'] as [number, number][] | undefined) ?? [];
        props['points'] = pts.map(([x, y]) => [x + offset, y + offset]);
      } else {
        props['x'] = Number(props['x'] ?? 0) + offset;
        props['y'] = Number(props['y'] ?? 0) + offset;
      }

      this.store.createElement({ id: nextId, kind: el.kind, props, batchId });
    }

    this.patchState({ selectedIds: newIds });
    return newIds;
  }

  duplicateSelection(): void {
    this.copySelection();
    this.pasteClipboard(28);
  }

  selectAll(): void {
    this.patchState({
      selectedIds: this.store.getElements().map((el) => el.id),
      activeTool: 'select',
    });
  }

  updateSelectedProps(patch: Record<string, unknown>, batchId?: string): void {
    if (this.state.locked) {
      this.showToast('Board is locked — unlock to edit');
      return;
    }
    if (this.state.selectedIds.length === 0) return;
    const bid = batchId ?? `props-${Date.now()}`;
    for (const id of this.state.selectedIds) {
      this.store.updateElementProps(id, patch, { batchId: bid });
    }
  }

  insertTemplate(kind: 'brainstorming' | 'kanban' | 'flow' | 'rate-limiter' | 'stress-1500'): void {
    if (this.state.locked) {
      this.showToast('Unlock the board first');
      return;
    }
    if (kind === 'brainstorming') {
      seedTemplateBrainstorming(this.store);
      this.showToast('Inserted brainstorming template');
    } else if (kind === 'kanban') {
      seedTemplateKanban(this.store);
      this.showToast('Inserted Kanban template');
    } else if (kind === 'flow') {
      seedTemplateSimpleFlow(this.store);
      this.showToast('Inserted simple flow template');
    } else if (kind === 'rate-limiter') {
      this.loadRateLimiterStarter();
      this.showToast('Loaded rate limiter architecture');
      return;
    } else if (kind === 'stress-1500') {
      this.seedStress1500();
      this.showToast('Seeded 1,500 mixed objects');
      return;
    }
    this.fitToContent();
  }

  generateDiagramFromPrompt(prompt: string): void {
    if (this.state.locked) {
      this.showToast('Unlock the board first');
      return;
    }
    seedTemplateSimpleFlow(this.store, prompt, true);
    this.fitToContent();
    this.showToast('Generated editable diagram on board');
  }

  seedStress1500(): void {
    this.store.deleteElements(this.store.getElements().map((e) => e.id), {
      batchId: 'stress-clear',
      recordUndo: false,
    });
    seedStressTestElements(this.store, 1500);
    this.patchState({ showPerfHud: true, selectedIds: [] });
    this.fitToContent();
  }

  loadRateLimiterStarter(): void {
    this.store.loadSnapshot([], { clearHistory: true });
    seedStarterRateLimiter(this.store);
    this.patchState({ selectedIds: [], showPerfHud: false });
    this.fitToContent();
  }

  clearBoard(): void {
    if (this.state.locked) {
      this.showToast('Unlock the board first');
      return;
    }
    const ids = this.store.getElements().map((e) => e.id);
    if (ids.length === 0) return;
    this.store.deleteElements(ids, { batchId: `clear-${Date.now()}` });
    this.patchState({ selectedIds: [] });
    this.showToast('Board cleared (Ctrl+Z to undo)');
  }

  getRenderElements(): CRDTElement[] {
    if (this.state.timeTravel.active && this.replayElements) {
      return this.replayElements;
    }
    return this.store.getElements();
  }

  async enterTimeTravel(): Promise<void> {
    this.patchState({
      selectedIds: [],
      activeTextEdit: null,
      archDrawerOpen: false,
      activeTool: 'select',
      timeTravel: {
        ...this.state.timeTravel,
        active: true,
        loading: true,
        playing: false,
      },
    });

    const payload = this.syncPort.fetchHistory
      ? await this.syncPort.fetchHistory()
      : { baseSnapshot: [], ops: [...this.store.getOpLog()], latestSeq: 0 };

    if (!this.state.timeTravel.active) return; // exited while loading

    this.replayData = {
      baseSnapshot: payload.baseSnapshot,
      ops: payload.ops,
    };
    const total = payload.ops.length;
    const projected = projectOpsAt(payload.ops, total, payload.baseSnapshot);
    this.replayElements = projected.elements;

    this.patchState({
      timeTravel: {
        active: true,
        loading: false,
        playing: false,
        speed: this.state.timeTravel.speed,
        opIndex: total,
        totalOps: total,
        projectedHash: projected.hash,
        lastOp: projected.lastOp,
      },
    });
  }

  setTimeTravelIndex(index: number): void {
    if (!this.state.timeTravel.active || !this.replayData) return;
    const clamped = Math.max(0, Math.min(Math.floor(index), this.replayData.ops.length));
    const projected = projectOpsAt(
      this.replayData.ops,
      clamped,
      this.replayData.baseSnapshot,
    );
    this.replayElements = projected.elements;
    this.patchState({
      timeTravel: {
        ...this.state.timeTravel,
        opIndex: clamped,
        totalOps: this.replayData.ops.length,
        projectedHash: projected.hash,
        lastOp: projected.lastOp,
      },
    });
  }

  toggleTimeTravelPlay(): void {
    const tt = this.state.timeTravel;
    if (!tt.active || tt.loading || tt.totalOps === 0) return;
    if (!tt.playing && tt.opIndex >= tt.totalOps) {
      this.setTimeTravelIndex(0);
    }
    this.patchState({
      timeTravel: {
        ...this.state.timeTravel,
        playing: !tt.playing,
      },
    });
  }

  setTimeTravelSpeed(speed: 1 | 2 | 5): void {
    this.patchState({
      timeTravel: {
        ...this.state.timeTravel,
        speed,
      },
    });
  }

  exitTimeTravel(): void {
    this.replayData = null;
    this.replayElements = null;
    this.patchState({
      timeTravel: {
        active: false,
        loading: false,
        playing: false,
        speed: this.state.timeTravel.speed,
        opIndex: 0,
        totalOps: 0,
        projectedHash: this.state.boardHash,
        lastOp: null,
      },
    });
  }

  private applyThemeAttribute(theme: ThemeMode): void {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }

  private patchState(partial: Partial<BoardSessionSnapshot>): void {
    this.state = { ...this.state, ...partial };
    this.emitUi();
  }

  private emitUi(): void {
    for (const listener of this.uiListeners) {
      listener();
    }
  }
}
