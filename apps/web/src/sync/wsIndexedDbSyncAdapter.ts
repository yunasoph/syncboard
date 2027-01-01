import type { CRDTElement, CRDTOp, CRDTStore } from '@syncboard/crdt';
import { seedStarterRateLimiter, seedTemplateKanban } from '../adapters/localStandaloneAdapter';
import type { BoardRole, BoardVisibility, RoomStarterKind } from '../ports/appPorts';
import type { BoardSyncPort, BoardSyncStatus, BoardHistoryPayload, RemotePeerPresence } from '../ports/boardSyncPort';
import { resolveApiUrl } from '../config/endpoints';
import { getDefaultPersistenceStore, type LocalPersistenceStore } from './indexedDbStore';

export interface WsSyncAdapterOptions {
  roomCode: string;
  title: string;
  starter: RoomStarterKind;
  getToken: () => string | null;
  wsUrl?: string;
  persistence?: LocalPersistenceStore;
  onRemoteMeta?: (meta: { title?: string; visibility?: BoardVisibility; role?: BoardRole }) => void;
  onErrorToast?: (msg: string) => void;
  createWebSocket?: (url: string) => WebSocket;
}

function defaultWsBaseUrl(): string {
  const envUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.['VITE_WS_URL'];
  if (envUrl) return envUrl;
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }
  return 'ws://127.0.0.1:4000/ws';
}

/**
 * Local-first IndexedDB + WebSocket synchronization adapter implementing BoardSyncPort.
 * - Loads instantaneously from IndexedDB (including unsynced ops_outbox)
 * - Batches outbound local ops every 30ms
 * - Throttles volatile presence updates to 30Hz
 * - Reconnects automatically with backoff and flushes queued offline ops
 */
export class WsIndexedDbSyncAdapter implements BoardSyncPort {
  private readonly roomCode: string;
  private readonly starter: RoomStarterKind;
  private readonly getToken: () => string | null;
  private readonly wsUrl: string;
  private readonly persistence: LocalPersistenceStore;
  private readonly onRemoteMeta?: WsSyncAdapterOptions['onRemoteMeta'];
  private readonly onErrorToast?: WsSyncAdapterOptions['onErrorToast'];
  private readonly createWebSocket: (url: string) => WebSocket;

  private store: CRDTStore | null = null;
  private ws: WebSocket | null = null;
  private selfPeerId: string | null = null;
  private title: string;
  private lastSeq = 0;
  private role: BoardRole = 'EDITOR';
  private visibility: BoardVisibility = 'PUBLIC_EDIT';
  private pendingOps: CRDTOp[] = [];
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private lastPresenceSentAt = 0;
  private closedByUser = false;
  private hydrated = false;
  private peers = new Map<string, RemotePeerPresence>();

  private status: BoardSyncStatus = {
    state: 'connecting',
    pendingOps: 0,
    lastSavedAt: null,
    label: 'Connecting...',
  };

  private readonly statusListeners = new Set<(status: BoardSyncStatus) => void>();
  private readonly peerListeners = new Set<(peers: readonly RemotePeerPresence[]) => void>();
  private readonly packetListeners = new Set<(msg: Record<string, unknown>) => void>();

  constructor(options: WsSyncAdapterOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.title = options.title;
    this.starter = options.starter;
    this.getToken = options.getToken;
    this.wsUrl = options.wsUrl ?? defaultWsBaseUrl();
    this.persistence = options.persistence ?? getDefaultPersistenceStore();
    this.onRemoteMeta = options.onRemoteMeta;
    this.onErrorToast = options.onErrorToast;
    this.createWebSocket = options.createWebSocket ?? ((url) => new WebSocket(url));
  }

  connect(store: CRDTStore): void {
    this.closedByUser = false;
    this.store = store;

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleBrowserOnline);
      window.addEventListener('offline', this.handleBrowserOffline);
    }

    if (!this.hydrated) {
      this.hydrated = true;
      void this.hydrateAndOpenSocket(store);
    } else if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      this.openSocket();
    }
  }

  disconnect(): void {
    this.closedByUser = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleBrowserOnline);
      window.removeEventListener('offline', this.handleBrowserOffline);
    }
    if (this.batchTimer !== null) {
      globalThis.clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    if (this.reconnectTimer !== null) {
      globalThis.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const oldWs = this.ws;
      this.ws = null;
      oldWs.close(1000, 'Client disconnect');
    }
  }

  publishLocalOps(ops: readonly CRDTOp[]): void {
    if (ops.length === 0 || !this.store) return;

    this.pendingOps.push(...ops);
    const touchedEls: CRDTElement[] = [];
    const seen = new Set<string>();
    for (const op of ops) {
      if (seen.has(op.elementId)) continue;
      seen.add(op.elementId);
      const el = this.store.getElement(op.elementId);
      if (el) touchedEls.push(el);
    }

    // Immediate IndexedDB persistence (<1ms queueing)
    void this.persistence.enqueueOutbox(this.roomCode, ops);
    if (touchedEls.length <= 400) {
      void this.persistence.upsertElements(this.roomCode, touchedEls);
    }
    void this.persistence.saveMeta({
      slug: this.roomCode,
      title: this.title,
      lastSeq: this.lastSeq,
      updatedAt: Date.now(),
    });

    this.emitStatus();
    this.scheduleFlush();
  }

  publishPresence(presence: {
    cursor: { x: number; y: number } | null;
    activeTool: string;
    selectedIds: string[];
  }): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now - this.lastPresenceSentAt < 33) return; // 30Hz cap
    this.lastPresenceSentAt = now;
    this.ws.send(JSON.stringify({ type: 'PRESENCE', ...presence }));
  }

  getStatus(): BoardSyncStatus {
    return this.status;
  }

  getPeers(): readonly RemotePeerPresence[] {
    return Array.from(this.peers.values());
  }

  getRole(): BoardRole {
    return this.role;
  }

  getVisibility(): BoardVisibility {
    return this.visibility;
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

  sendPacket(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  subscribePackets(listener: (msg: Record<string, unknown>) => void): () => void {
    this.packetListeners.add(listener);
    return () => {
      this.packetListeners.delete(listener);
    };
  }

  getSelfPeerId(): string | null {
    return this.selfPeerId;
  }

  setTitle(title: string): void {
    this.title = title;
    void this.persistence.saveMeta({
      slug: this.roomCode,
      title,
      lastSeq: this.lastSeq,
      updatedAt: Date.now(),
    });
  }

  async fetchHistory(): Promise<BoardHistoryPayload> {
    try {
      const token = this.getToken();
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(resolveApiUrl(`/boards/${encodeURIComponent(this.roomCode)}/history`), {
        headers,
        credentials: 'include',
      });
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const data = (await res.json()) as {
          baseSnapshot?: CRDTElement[];
          ops?: CRDTOp[];
          latestSeq?: number;
        };
        const serverOps = Array.isArray(data.ops) ? data.ops : [];
        const seen = new Set(serverOps.map((o) => o.opId));
        const combined = [...serverOps];
        for (const pending of this.pendingOps) {
          if (!seen.has(pending.opId)) {
            seen.add(pending.opId);
            combined.push(pending);
          }
        }
        return {
          baseSnapshot: Array.isArray(data.baseSnapshot) ? data.baseSnapshot : [],
          ops: combined,
          latestSeq: Number(data.latestSeq ?? this.lastSeq),
        };
      }
    } catch {
      // Offline fallback below
    }

    const localOps = this.store ? [...this.store.getOpLog()] : [...this.pendingOps];
    return {
      baseSnapshot: [],
      ops: localOps,
      latestSeq: this.lastSeq,
    };
  }

  private handleBrowserOnline = (): void => {
    if (this.closedByUser) return;
    this.reconnectAttempt = 0;
    this.openSocket();
  };

  private handleBrowserOffline = (): void => {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.peers.clear();
    this.emitPeers();
    this.emitStatus('offline');
  };

  private async hydrateAndOpenSocket(store: CRDTStore): Promise<void> {
    try {
      const local = await this.persistence.loadBoard(this.roomCode);
      if (local.meta) {
        this.lastSeq = local.meta.lastSeq;
        this.title = local.meta.title;
      }
      if (local.elements.length > 0) {
        store.loadSnapshot(local.elements, { clearHistory: true });
      } else if (this.starter === 'rate-limiter' && local.outbox.length === 0) {
        seedStarterRateLimiter(store);
      } else if (this.starter === 'sprint' && local.outbox.length === 0) {
        seedTemplateKanban(store, false);
      }

      if (local.outbox.length > 0) {
        this.pendingOps = [...local.outbox];
        store.applyBatch(local.outbox);
      }
    } catch {
      // Ignore storage access failures; continue with network sync.
    }

    this.emitStatus(
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connecting',
    );
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      this.openSocket();
    }
  }

  private openSocket(): void {
    if (this.closedByUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.emitStatus('offline');
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const token = this.getToken() ?? '';
    const url = `${this.wsUrl}?boardId=${encodeURIComponent(this.roomCode)}&token=${encodeURIComponent(token)}`;

    let ws: WebSocket;
    try {
      ws = this.createWebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    this.emitStatus('connecting');

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      ws.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: this.lastSeq }));
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws) return;
      void this.handleServerMessage(String(event.data));
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.peers.clear();
      this.emitPeers();
      if (!this.closedByUser) {
        this.emitStatus('offline');
        this.scheduleReconnect();
      }
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      this.emitStatus('offline');
    });
  }

  private async handleServerMessage(raw: string): Promise<void> {
    if (!this.store) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg['type'];

    if (type === 'SYNC_WELCOME') {
      this.selfPeerId = typeof msg['peerId'] === 'string' ? msg['peerId'] : null;
      const latestSeq = Number(msg['latestSeq'] ?? 0);
      this.lastSeq = Math.max(this.lastSeq, latestSeq);
      const role = msg['role'] as BoardRole | undefined;
      if (role) this.role = role;

      const boardMeta = msg['board'] as { title?: string; visibility?: BoardVisibility } | undefined;
      if (boardMeta?.title) this.title = boardMeta.title;
      if (boardMeta?.visibility) this.visibility = boardMeta.visibility;
      this.onRemoteMeta?.({ title: this.title, visibility: this.visibility, role: this.role });

      const snapshot = msg['snapshot'] as CRDTElement[] | null;
      const deltaOps = (msg['ops'] as CRDTOp[] | undefined) ?? [];

      if (snapshot && snapshot.length > 0) {
        this.store.loadSnapshot(snapshot, { clearHistory: false });
      } else if (snapshot && snapshot.length === 0 && this.pendingOps.length > 0) {
        // Brand-new room on server while local edits exist — keep local ops to push up.
      }
      if (deltaOps.length > 0) {
        this.store.applyBatch(deltaOps);
      }
      // Replay unsynced offline outbox on top so offline edits survive reconnect cleanly.
      if (this.pendingOps.length > 0) {
        this.store.applyBatch(this.pendingOps);
      }

      if (this.store.getElements().length <= 400) {
        void this.persistence.replaceElements(this.roomCode, this.store.getSnapshot(), {
          slug: this.roomCode,
          title: this.title,
          lastSeq: this.lastSeq,
          updatedAt: Date.now(),
        });
      }

      this.updatePeersFromArray(msg['peers']);
      this.emitStatus('synced');
      this.emitPacket({
        type: 'SYNC_WELCOME',
        peerId: this.selfPeerId,
        callPeers: msg['callPeers'],
      });
      this.flushOutboxNow();
      return;
    }

    if (type === 'OP_BATCH') {
      const ops = (msg['ops'] as CRDTOp[] | undefined) ?? [];
      if (ops.length > 0) {
        this.store.applyBatch(ops);
        const touched: CRDTElement[] = [];
        const seen = new Set<string>();
        for (const op of ops) {
          if (seen.has(op.elementId)) continue;
          seen.add(op.elementId);
          const el = this.store.getElement(op.elementId);
          if (el) touched.push(el);
        }
        if (touched.length <= 400) {
          void this.persistence.upsertElements(this.roomCode, touched);
        }
      }
      const seq = Number(msg['latestSeq'] ?? 0);
      if (seq > this.lastSeq) {
        this.lastSeq = seq;
        void this.persistence.saveMeta({
          slug: this.roomCode,
          title: this.title,
          lastSeq: this.lastSeq,
          updatedAt: Date.now(),
        });
      }
      return;
    }

    if (type === 'OP_ACK') {
      const opIds = (msg['opIds'] as string[] | undefined) ?? [];
      const seq = Number(msg['latestSeq'] ?? 0);
      if (seq > this.lastSeq) this.lastSeq = seq;
      if (opIds.length > 0) {
        const ackSet = new Set(opIds);
        this.pendingOps = this.pendingOps.filter((op) => !ackSet.has(op.opId));
        void this.persistence.ackOutbox(this.roomCode, opIds, this.lastSeq);
      }
      this.emitStatus('synced');
      return;
    }

    if (type === 'BOARD_META') {
      const meta = msg['board'] as { title?: string; visibility?: BoardVisibility } | undefined;
      const role = msg['role'] as BoardRole | undefined;
      if (role) this.role = role;
      if (meta?.title) this.title = meta.title;
      if (meta?.visibility) this.visibility = meta.visibility;
      this.onRemoteMeta?.({ title: this.title, visibility: this.visibility, role: this.role });
      return;
    }

    if (type === 'PEERS_UPDATE') {
      this.updatePeersFromArray(msg['peers']);
      return;
    }

    if (type === 'PRESENCE') {
      const peer = msg['peer'] as RemotePeerPresence | undefined;
      if (peer && peer.peerId !== this.selfPeerId) {
        this.peers.set(peer.peerId, peer);
        this.emitPeers();
      }
      return;
    }

    if (type === 'ERROR') {
      const message = typeof msg['message'] === 'string' ? msg['message'] : 'Sync error';
      this.onErrorToast?.(message);
      return;
    }

    this.emitPacket(msg);
  }

  private emitPacket(msg: Record<string, unknown>): void {
    for (const listener of this.packetListeners) {
      listener(msg);
    }
  }

  private updatePeersFromArray(raw: unknown): void {
    this.peers.clear();
    if (Array.isArray(raw)) {
      for (const item of raw) {
        const p = item as RemotePeerPresence;
        if (p && typeof p.peerId === 'string' && p.peerId !== this.selfPeerId) {
          this.peers.set(p.peerId, p);
        }
      }
    }
    this.emitPeers();
  }

  private scheduleFlush(): void {
    if (this.batchTimer !== null) return;
    this.batchTimer = globalThis.setTimeout(() => {
      this.batchTimer = null;
      this.flushOutboxNow();
    }, 30);
  }

  private flushOutboxNow(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.pendingOps.length === 0) return;
    if (this.role === 'VIEWER') return;

    const batch = this.pendingOps.slice(0, 250);
    this.ws.send(JSON.stringify({ type: 'OP_BATCH', ops: batch }));
  }

  private scheduleReconnect(): void {
    if (this.closedByUser || this.reconnectTimer !== null) return;
    const delay = Math.min(8_000, 500 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = globalThis.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private emitStatus(overrideState?: BoardSyncStatus['state']): void {
    const baseState =
      overrideState ??
      (this.ws && this.ws.readyState === WebSocket.OPEN ? 'synced' : 'offline');
    const pending = this.pendingOps.length;

    let label: string;
    if (this.role === 'VIEWER') {
      label = 'View only';
    } else if (baseState === 'synced') {
      label = pending > 0 ? `Syncing (${pending})...` : 'Synced';
    } else if (baseState === 'connecting') {
      label = pending > 0 ? `Reconnecting (${pending})...` : 'Connecting...';
    } else {
      label = pending > 0 ? `Offline (${pending} queued)` : 'Offline';
    }

    this.status = {
      state: baseState,
      pendingOps: pending,
      lastSavedAt: Date.now(),
      label,
    };
    for (const listener of this.statusListeners) {
      listener(this.status);
    }
  }

  private emitPeers(): void {
    const snapshot = this.getPeers();
    for (const listener of this.peerListeners) {
      listener(snapshot);
    }
  }
}
