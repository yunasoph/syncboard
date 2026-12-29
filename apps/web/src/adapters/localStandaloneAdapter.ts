import type { CRDTElement, CRDTOp, CRDTStore } from '@syncboard/crdt';
import type { BoardSyncPort, BoardSyncStatus, RemotePeerPresence } from '../ports/boardSyncPort';

const DRAFT_STORAGE_KEY = 'syncboard:local-draft:v1';

interface StoredDraft {
  version: 1;
  savedAt: number;
  title: string;
  elements: CRDTElement[];
}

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

  const nodes: Array<{
    id: string;
    archKind: string;
    x: number;
    y: number;
    label: string;
    techTag: string;
    metric: string;
    zIndex: string;
  }> = [
    {
      id: 'node-client',
      archKind: 'client',
      x: -36,
      y: 120,
      label: 'Web Client',
      techTag: 'Browser / iOS',
      metric: '10k RPS',
      zIndex: 'a1',
    },
    {
      id: 'node-gateway',
      archKind: 'api_gateway',
      x: 264,
      y: 120,
      label: 'API Gateway',
      techTag: 'Token Bucket',
      metric: '429 Guard',
      zIndex: 'a2',
    },
    {
      id: 'node-limiter',
      archKind: 'microservice',
      x: 612,
      y: 120,
      label: 'Limiter Service',
      techTag: 'Node.js 22',
      metric: 'p95 11ms',
      zIndex: 'a3',
    },
    {
      id: 'node-postgres',
      archKind: 'sql_db',
      x: 264,
      y: 278,
      label: 'Postgres Rules',
      techTag: 'Postgres 16',
      metric: 'Read Replica',
      zIndex: 'a4',
    },
    {
      id: 'node-redis',
      archKind: 'redis_cache',
      x: 612,
      y: 278,
      label: 'Redis Cache',
      techTag: 'Sliding Window',
      metric: 'p99 1.8ms',
      zIndex: 'a5',
    },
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
    label?: string;
    zIndex: string;
  }> = [
    {
      id: 'edge-1',
      src: 'node-client',
      srcPort: 'e',
      tgt: 'node-gateway',
      tgtPort: 'w',
      routing: 'curved',
      animated: true,
      label: 'HTTPS',
      zIndex: 'a6',
    },
    {
      id: 'edge-2',
      src: 'node-gateway',
      srcPort: 'e',
      tgt: 'node-limiter',
      tgtPort: 'w',
      routing: 'curved',
      animated: true,
      label: 'Check Quota',
      zIndex: 'a7',
    },
    {
      id: 'edge-3',
      src: 'node-limiter',
      srcPort: 's',
      tgt: 'node-redis',
      tgtPort: 'n',
      routing: 'curved',
      animated: true,
      label: 'INCR',
      zIndex: 'a8',
    },
    {
      id: 'edge-4',
      src: 'node-gateway',
      srcPort: 's',
      tgt: 'node-postgres',
      tgtPort: 'n',
      routing: 'elbow',
      animated: false,
      label: 'Load Rules',
      zIndex: 'a9',
    },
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
        label: e.label ?? '',
        stroke: '#656b92',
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
      noteColor: '#ffe58a',
      text: 'Fail open with a local token bucket if Redis goes down. Return 429 + Retry-After header.',
    },
  });

  return 'Rate limiter design';
}

/**
 * Standalone local-first sync adapter with debounced localStorage persistence.
 * Keeps Phase 2 completely functional without any backend server running.
 */
export class LocalStandaloneAdapter implements BoardSyncPort {
  private store: CRDTStore | null = null;
  private saveTimer: number | null = null;
  private title = 'Rate limiter design';
  private status: BoardSyncStatus = {
    state: 'local-only',
    pendingOps: 0,
    lastSavedAt: null,
    label: 'Saved on this device',
  };
  private readonly statusListeners = new Set<(status: BoardSyncStatus) => void>();
  private readonly peerListeners = new Set<(peers: readonly RemotePeerPresence[]) => void>();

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
        label: 'Saved on this device',
      });
    } else {
      this.title = seedStarterRateLimiter(store);
      this.persistNow();
    }
  }

  disconnect(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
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
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage quota/privacy restrictions.
    }
  }

  private tryLoadDraft(): StoredDraft | null {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<StoredDraft>;
      if (parsed.version !== 1 || !Array.isArray(parsed.elements)) return null;
      if (parsed.elements.length === 0) return null;
      return {
        version: 1,
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : 'Untitled board',
        elements: parsed.elements as CRDTElement[],
      };
    } catch {
      return null;
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 280);
  }

  private persistNow(): void {
    if (!this.store) return;
    const savedAt = Date.now();
    try {
      const elements = this.store.getSnapshot();
      // Skip persisting giant 1,500-object stress benchmarks so reloads stay crisp
      if (elements.length > 400) {
        this.updateStatus({
          state: 'local-only',
          pendingOps: 0,
          lastSavedAt: savedAt,
          label: 'Benchmark mode (in-memory)',
        });
        return;
      }
      const payload: StoredDraft = {
        version: 1,
        savedAt,
        title: this.title,
        elements,
      };
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
      this.updateStatus({
        state: 'local-only',
        pendingOps: 0,
        lastSavedAt: savedAt,
        label: 'Saved on this device',
      });
    } catch {
      this.updateStatus({
        state: 'local-only',
        pendingOps: 0,
        lastSavedAt: savedAt,
        label: 'Local memory only',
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
