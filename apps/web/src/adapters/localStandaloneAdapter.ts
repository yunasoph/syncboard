import type { CRDTElement, CRDTOp, CRDTStore } from '@syncboard/crdt';
import type { RoomStarterKind } from '../ports/appPorts';
import type { BoardSyncPort, BoardSyncStatus, RemotePeerPresence } from '../ports/boardSyncPort';

export function seedStarterRateLimiter(store: CRDTStore): string {
  const batchId = 'starter-rate-limiter';

  store.createElement({
    id: 'vpc-core',
    kind: 'arch_node',
    zIndex: 'a0',
    batchId,
    recordUndo: false,
    props: {
      archKind: 'vpc_group',
      x: 220,
      y: 26,
      width: 636,
      height: 360,
      label: 'Production VPC',
      techTag: 'Private Subnet',
      metric: 'us-east-1',
    },
  });

  const nodes = [
    { id: 'node-client', archKind: 'client', x: -36, y: 120, label: 'Web Client', techTag: 'Browser / iOS', metric: '10k RPS', zIndex: 'a1' },
    { id: 'node-gateway', archKind: 'api_gateway', x: 264, y: 120, label: 'API Gateway', techTag: 'Token Bucket', metric: '429 Guard', zIndex: 'a2' },
    { id: 'node-limiter', archKind: 'microservice', x: 612, y: 120, label: 'Limiter Service', techTag: 'Node.js 22', metric: 'p95 11ms', zIndex: 'a3' },
    { id: 'node-postgres', archKind: 'sql_db', x: 264, y: 278, label: 'Postgres Rules', techTag: 'Postgres 16', metric: 'Read Replica', zIndex: 'a4' },
    { id: 'node-redis', archKind: 'redis_cache', x: 612, y: 278, label: 'Redis Cache', techTag: 'Sliding Window', metric: 'p99 1.8ms', zIndex: 'a5' },
  ];

  for (const n of nodes) {
    store.createElement({
      id: n.id,
      kind: 'arch_node',
      zIndex: n.zIndex,
      batchId,
      recordUndo: false,
      props: {
        archKind: n.archKind,
        x: n.x,
        y: n.y,
        width: 196,
        height: 68,
        label: n.label,
        techTag: n.techTag,
        metric: n.metric,
      },
    });
  }

  const edges: Array<{
    id: string;
    src: string;
    srcPort: 'e' | 's';
    tgt: string;
    tgtPort: 'w' | 'n';
    routing: 'curved' | 'elbow';
    animated: boolean;
    label: string;
    zIndex: string;
  }> = [
    { id: 'edge-1', src: 'node-client', srcPort: 'e', tgt: 'node-gateway', tgtPort: 'w', routing: 'curved', animated: true, label: 'HTTPS', zIndex: 'a6' },
    { id: 'edge-2', src: 'node-gateway', srcPort: 'e', tgt: 'node-limiter', tgtPort: 'w', routing: 'curved', animated: true, label: 'Check Quota', zIndex: 'a7' },
    { id: 'edge-3', src: 'node-limiter', srcPort: 's', tgt: 'node-redis', tgtPort: 'n', routing: 'curved', animated: true, label: 'INCR', zIndex: 'a8' },
    { id: 'edge-4', src: 'node-gateway', srcPort: 's', tgt: 'node-postgres', tgtPort: 'n', routing: 'elbow', animated: false, label: 'Load Rules', zIndex: 'a9' },
  ];

  for (const e of edges) {
    store.createElement({
      id: e.id,
      kind: 'arrow',
      zIndex: e.zIndex,
      batchId,
      recordUndo: false,
      props: {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
        sourceId: e.src,
        sourcePort: e.srcPort,
        targetId: e.tgt,
        targetPort: e.tgtPort,
        routing: e.routing,
        endArrow: true,
        animated: e.animated,
        label: e.label,
        stroke: '#5a5e8a',
        strokeWidth: 2,
        strokeStyle: e.animated ? 'dashed' : 'solid',
      },
    });
  }

  store.createElement({
    id: 'sticky-fallback',
    kind: 'sticky',
    zIndex: 'aA',
    batchId,
    recordUndo: false,
    props: {
      x: -34,
      y: 256,
      width: 192,
      height: 124,
      rotation: -0.04,
      noteColor: '#ffe45c',
      text: 'Fail open with a local token bucket if Redis goes down. Return 429 + Retry-After header.',
    },
  });

  return 'Rate limiter architecture';
}

function getNextInsertY(store: CRDTStore): number {
  const existing = store.getElements();
  if (existing.length === 0) return 120;
  let maxY = -Infinity;
  for (const el of existing) {
    if (el.kind === 'arrow' || el.kind === 'freehand') continue;
    const y = Number(el.props['y']?.value ?? 0);
    const h = Number(el.props['height']?.value ?? 68);
    if (y + h > maxY) maxY = y + h;
  }
  return Number.isFinite(maxY) ? maxY + 80 : 120;
}

export function seedTemplateBrainstorming(store: CRDTStore, recordUndo = true): void {
  const batchId = `tpl-brainstorm-${Date.now()}`;
  const baseY = getNextInsertY(store);
  const notes = [
    { text: 'Idea 1\nInstant room invite links', color: '#ffe45c', x: 60, y: baseY },
    { text: 'Idea 2\nPin chat messages to nodes', color: '#c7f9e8', x: 260, y: baseY },
    { text: 'Idea 3\nOne-click PNG/JSON export', color: '#e5dbff', x: 460, y: baseY },
  ];
  notes.forEach((n, i) => {
    store.createElement({
      id: `idea-${Date.now().toString(36)}-${i}`,
      kind: 'sticky',
      batchId,
      recordUndo,
      props: {
        x: n.x,
        y: n.y,
        width: 176,
        height: 126,
        noteColor: n.color,
        rotation: (i - 1) * 0.025,
        text: n.text,
      },
    });
  });
}

export function seedTemplateKanban(store: CRDTStore, recordUndo = true): void {
  const batchId = `tpl-kanban-${Date.now()}`;
  const baseY = store.getElements().length === 0 ? 80 : getNextInsertY(store);
  const cols = [
    { title: 'To do', stroke: '#3b82f6', fill: '#eff6ff', card: 'Finalize login UX' },
    { title: 'Doing', stroke: '#e08a00', fill: '#fffbeb', card: 'Wire WebSocket sync' },
    { title: 'Done', stroke: '#1f9d55', fill: '#f0fdf4', card: 'Ship CRDT core' },
  ];
  const baseId = Date.now().toString(36);
  cols.forEach((c, i) => {
    const x = 60 + i * 240;
    store.createElement({
      id: `kb-col-${baseId}-${i}`,
      kind: 'rect',
      batchId,
      recordUndo,
      props: {
        x,
        y: baseY,
        width: 210,
        height: 320,
        cornerRadius: 14,
        stroke: c.stroke,
        fill: c.fill,
        strokeWidth: 2,
      },
    });
    store.createElement({
      id: `kb-title-${baseId}-${i}`,
      kind: 'text',
      batchId,
      recordUndo,
      props: {
        x: x + 18,
        y: baseY + 16,
        width: 170,
        height: 32,
        fontSize: 18,
        stroke: '#1b1d4d',
        text: c.title,
      },
    });
    store.createElement({
      id: `kb-card-${baseId}-${i}`,
      kind: 'sticky',
      batchId,
      recordUndo,
      props: {
        x: x + 16,
        y: baseY + 66,
        width: 178,
        height: 92,
        noteColor: '#ffe45c',
        text: c.card,
      },
    });
  });
}

export function seedTemplateSimpleFlow(store: CRDTStore, promptLabel?: string, recordUndo = true): void {
  const batchId = `tpl-flow-${Date.now()}`;
  const baseId = Date.now().toString(36);
  const baseY = getNextInsertY(store);
  const p = (promptLabel ?? '').toLowerCase();

  const steps = p.includes('url') || p.includes('short')
    ? [
        { kind: 'client', label: 'Browser', tag: 'GET /:code', metric: '50k RPS' },
        { kind: 'microservice', label: 'Redirect API', tag: 'Stateless', metric: '302 Found' },
        { kind: 'redis_cache', label: 'Redis Cache', tag: 'Hot Links', metric: 'p99 1.2ms' },
        { kind: 'nosql_db', label: 'Link Store', tag: 'Mongo Atlas', metric: 'Sharded' },
      ]
    : p.includes('chat') || p.includes('message')
      ? [
          { kind: 'client', label: 'Web Client', tag: 'WebSocket', metric: 'Live' },
          { kind: 'api_gateway', label: 'WS Gateway', tag: 'Presence', metric: '30Hz' },
          { kind: 'message_queue', label: 'Event Bus', tag: 'Kafka', metric: 'Fan-out' },
          { kind: 'nosql_db', label: 'Chat Store', tag: 'Indexed', metric: 'Persistent' },
        ]
      : [
          { kind: 'client', label: 'Start', tag: 'User Entry', metric: 'Step 1' },
          { kind: 'api_gateway', label: 'Check Login', tag: 'JWT Verify', metric: 'Step 2' },
          { kind: 'microservice', label: 'Dashboard', tag: 'App View', metric: 'Step 3' },
        ];

  const ids = steps.map((s, i) => {
    const id = `flow-node-${baseId}-${i}`;
    store.createElement({
      id,
      kind: 'arch_node',
      batchId,
      recordUndo,
      props: {
        archKind: s.kind,
        x: 60 + i * 260,
        y: baseY,
        width: 196,
        height: 68,
        label: s.label,
        techTag: s.tag,
        metric: s.metric,
      },
    });
    return id;
  });

  for (let i = 0; i < ids.length - 1; i += 1) {
    store.createElement({
      id: `flow-edge-${baseId}-${i}`,
      kind: 'arrow',
      batchId,
      recordUndo,
      props: {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
        sourceId: ids[i]!,
        sourcePort: 'e',
        targetId: ids[i + 1]!,
        targetPort: 'w',
        routing: 'curved',
        endArrow: true,
        animated: true,
        stroke: '#4438d6',
        strokeWidth: 2,
        strokeStyle: 'dashed',
      },
    });
  }
}

interface StoredDraft {
  version: 2;
  savedAt: number;
  title: string;
  elements: CRDTElement[];
}

/**
 * Per-room standalone local-first sync adapter with debounced localStorage persistence.
 * Keeps Phase 2 completely decoupled from backend HTTP/WebSocket APIs.
 */
export class LocalStandaloneAdapter implements BoardSyncPort {
  private store: CRDTStore | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly roomCode: string;
  private readonly starter: RoomStarterKind;
  private title: string;
  private status: BoardSyncStatus = {
    state: 'local-only',
    pendingOps: 0,
    lastSavedAt: null,
    label: 'Saved locally',
  };
  private readonly statusListeners = new Set<(status: BoardSyncStatus) => void>();
  private readonly peerListeners = new Set<(peers: readonly RemotePeerPresence[]) => void>();

  constructor(options: { roomCode?: string; title?: string; starter?: RoomStarterKind } = {}) {
    this.roomCode = (options.roomCode ?? 'SYNC-3KQ8M').toUpperCase();
    this.title = options.title ?? 'Rate limiter architecture';
    this.starter = options.starter ?? 'rate-limiter';
  }

  private storageKey(): string {
    return `syncboard:room-draft:v2:${this.roomCode}`;
  }

  getInitialTitle(): string {
    return this.title;
  }

  setTitle(title: string): void {
    this.title = title;
    this.scheduleSave();
  }

  connect(store: CRDTStore): void {
    this.store = store;
    if (store.getElements().length > 0) {
      return;
    }
    const loaded = this.tryLoadDraft();
    if (loaded) {
      this.title = loaded.title;
      store.loadSnapshot(loaded.elements, { clearHistory: true });
      this.updateStatus({
        state: 'local-only',
        pendingOps: 0,
        lastSavedAt: loaded.savedAt,
        label: 'Saved locally',
      });
    } else if (this.starter === 'rate-limiter') {
      this.title = seedStarterRateLimiter(store);
      this.persistNow();
    } else if (this.starter === 'sprint') {
      seedTemplateKanban(store, false);
      this.persistNow();
    }
  }

  disconnect(): void {
    if (this.saveTimer !== null) {
      globalThis.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.persistNow();
    this.store = null;
  }

  publishLocalOps(_ops: readonly CRDTOp[]): void {
    this.scheduleSave();
  }

  publishPresence(): void {
    // No remote transport in standalone local mode.
  }

  getStatus(): BoardSyncStatus {
    return this.status;
  }

  getPeers(): readonly RemotePeerPresence[] {
    return [];
  }

  subscribeStatus(listener: (status: BoardSyncStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribePeers(listener: (peers: readonly RemotePeerPresence[]) => void): () => void {
    this.peerListeners.add(listener);
    return () => {
      this.peerListeners.delete(listener);
    };
  }

  resetDraft(): void {
    try {
      window.localStorage.removeItem(this.storageKey());
    } catch {
      // Ignore storage restrictions.
    }
  }

  private tryLoadDraft(): StoredDraft | null {
    try {
      const raw = window.localStorage.getItem(this.storageKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<StoredDraft>;
      if (parsed.version !== 2 || !Array.isArray(parsed.elements)) return null;
      if (parsed.elements.length === 0) return null;
      return {
        version: 2,
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : this.title,
        elements: parsed.elements as CRDTElement[],
      };
    } catch {
      return null;
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) {
      globalThis.clearTimeout(this.saveTimer);
    }
    this.saveTimer = globalThis.setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 260);
  }

  private persistNow(): void {
    if (!this.store) return;
    const savedAt = Date.now();
    try {
      const elements = this.store.getSnapshot();
      if (elements.length > 400) {
        this.updateStatus({
          state: 'local-only',
          pendingOps: 0,
          lastSavedAt: savedAt,
          label: 'Benchmark (in-memory)',
        });
        return;
      }
      const payload: StoredDraft = {
        version: 2,
        savedAt,
        title: this.title,
        elements,
      };
      window.localStorage.setItem(this.storageKey(), JSON.stringify(payload));
      this.updateStatus({
        state: 'local-only',
        pendingOps: 0,
        lastSavedAt: savedAt,
        label: 'Saved locally',
      });
    } catch {
      this.updateStatus({
        state: 'local-only',
        pendingOps: 0,
        lastSavedAt: savedAt,
        label: 'Memory only',
      });
    }
  }

  private updateStatus(next: BoardSyncStatus): void {
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }
}
