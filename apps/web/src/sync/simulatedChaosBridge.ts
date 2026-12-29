import type { CRDTElement, CRDTOp, CRDTStore } from '@syncboard/crdt';
import type { BoardSyncPort, BoardSyncStatus, RemotePeerPresence } from '../ports/boardSyncPort';

export type ChaosNetworkMode = 'online' | 'disconnected' | 'latency_500ms' | 'packet_reorder';

function shuffleAndDuplicate(ops: readonly CRDTOp[]): CRDTOp[] {
  const copy = ops.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  const dupCount = Math.max(copy.length > 0 ? 1 : 0, Math.floor(copy.length * 0.25));
  for (let d = 0; d < dupCount; d += 1) {
    copy.push(copy[Math.floor(Math.random() * copy.length)]!);
  }
  return copy;
}

class ChaosPeerAdapter implements BoardSyncPort {
  readonly id: 'A' | 'B';
  readonly displayName: string;
  readonly color: string;
  private readonly bridge: SimulatedChaosBridge;
  private store: CRDTStore | null = null;
  private mode: ChaosNetworkMode = 'online';
  private outbox: CRDTOp[] = [];
  private reorderTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  private status: BoardSyncStatus;
  private peers: RemotePeerPresence[] = [];

  private readonly statusListeners = new Set<(status: BoardSyncStatus) => void>();
  private readonly peerListeners = new Set<(peers: readonly RemotePeerPresence[]) => void>();

  constructor(
    id: 'A' | 'B',
    displayName: string,
    color: string,
    bridge: SimulatedChaosBridge,
  ) {
    this.id = id;
    this.displayName = displayName;
    this.color = color;
    this.bridge = bridge;
    this.status = {
      state: 'synced',
      pendingOps: 0,
      lastSavedAt: Date.now(),
      label: 'Online',
    };
  }

  connect(store: CRDTStore): void {
    this.store = store;
  }

  disconnect(): void {
    if (this.reorderTimer !== null) {
      globalThis.clearTimeout(this.reorderTimer);
      this.reorderTimer = null;
    }
    for (const t of this.pendingTimers) {
      globalThis.clearTimeout(t);
    }
    this.pendingTimers.clear();
  }

  getStore(): CRDTStore | null {
    return this.store;
  }

  getMode(): ChaosNetworkMode {
    return this.mode;
  }

  getPendingCount(): number {
    return this.outbox.length;
  }

  setMode(next: ChaosNetworkMode): void {
    this.mode = next;
    this.emitStatus();
  }

  publishLocalOps(ops: readonly CRDTOp[]): void {
    if (ops.length === 0) return;
    this.outbox.push(...ops);
    this.emitStatus();
    this.bridge.onPeerOutbound(this.id);
  }

  publishPresence(presence: {
    cursor: { x: number; y: number } | null;
    activeTool: string;
    selectedIds: string[];
  }): void {
    this.bridge.deliverPresence(this.id, {
      peerId: `chaos-${this.id}`,
      userId: `chaos-${this.id}`,
      displayName: this.displayName,
      color: this.color,
      ...presence,
    });
  }

  receiveOps(ops: readonly CRDTOp[]): void {
    if (!this.store || ops.length === 0) return;
    this.store.applyBatch(ops);
  }

  receivePeerPresence(peer: RemotePeerPresence | null): void {
    this.peers = peer ? [peer] : [];
    for (const listener of this.peerListeners) {
      listener(this.peers);
    }
  }

  drainOutbox(): CRDTOp[] {
    if (this.outbox.length === 0) return [];
    const batch = this.outbox.slice();
    this.outbox = [];
    this.emitStatus();
    return batch;
  }

  scheduleTimer(fn: () => void, ms: number): void {
    const t = globalThis.setTimeout(() => {
      this.pendingTimers.delete(t);
      fn();
    }, ms);
    this.pendingTimers.add(t);
  }

  getReorderTimer(): ReturnType<typeof setTimeout> | null {
    return this.reorderTimer;
  }

  setReorderTimer(t: ReturnType<typeof setTimeout> | null): void {
    this.reorderTimer = t;
  }

  getStatus(): BoardSyncStatus {
    return this.status;
  }

  getPeers(): readonly RemotePeerPresence[] {
    return this.peers;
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

  emitStatus(): void {
    const pending = this.outbox.length;
    const state: BoardSyncStatus['state'] =
      this.mode === 'disconnected' ? 'offline' : 'synced';
    const label =
      this.mode === 'disconnected'
        ? `Disconnected (${pending} unsynced)`
        : this.mode === 'latency_500ms'
          ? pending > 0
            ? `500ms Lag (${pending} in flight)`
            : '500ms Latency'
          : this.mode === 'packet_reorder'
            ? pending > 0
              ? `Reordering (${pending} queued)`
              : 'Packet Reorder'
            : pending > 0
              ? `Syncing (${pending})`
              : 'Online';

    this.status = {
      state,
      pendingOps: pending,
      lastSavedAt: Date.now(),
      label,
    };
    for (const listener of this.statusListeners) {
      listener(this.status);
    }
  }
}

/**
 * In-memory fault-injecting network bridge connecting two independent CRDTStore
 * replicas inside Split-Screen Offline Chaos Mode.
 */
export class SimulatedChaosBridge {
  readonly peerA: ChaosPeerAdapter;
  readonly peerB: ChaosPeerAdapter;

  constructor(initialSnapshot?: readonly CRDTElement[]) {
    this.peerA = new ChaosPeerAdapter('A', 'Peer A', '#4438d6', this);
    this.peerB = new ChaosPeerAdapter('B', 'Peer B', '#c9324a', this);
    if (initialSnapshot) {
      this.initialSnapshot = structuredClone(initialSnapshot) as CRDTElement[];
    }
  }

  readonly initialSnapshot: CRDTElement[] = [];

  private getPeer(id: 'A' | 'B'): ChaosPeerAdapter {
    return id === 'A' ? this.peerA : this.peerB;
  }

  private getSibling(id: 'A' | 'B'): ChaosPeerAdapter {
    return id === 'A' ? this.peerB : this.peerA;
  }

  setPeerMode(id: 'A' | 'B', mode: ChaosNetworkMode): void {
    const peer = this.getPeer(id);
    peer.setMode(mode);
    if (mode !== 'disconnected') {
      this.flushPair();
    } else {
      peer.receivePeerPresence(null);
      this.getSibling(id).receivePeerPresence(null);
    }
  }

  healAll(): void {
    this.peerA.setMode('online');
    this.peerB.setMode('online');
    this.flushImmediate();
  }

  flushImmediate(): void {
    const fromA = this.peerA.drainOutbox();
    const fromB = this.peerB.drainOutbox();
    if (fromA.length > 0) this.peerB.receiveOps(fromA);
    if (fromB.length > 0) this.peerA.receiveOps(fromB);
    this.peerA.emitStatus();
    this.peerB.emitStatus();
  }

  onPeerOutbound(senderId: 'A' | 'B'): void {
    const sender = this.getPeer(senderId);
    const receiver = this.getSibling(senderId);

    // Partition active if either side is disconnected.
    if (sender.getMode() === 'disconnected' || receiver.getMode() === 'disconnected') {
      return;
    }

    const effectiveMode: ChaosNetworkMode =
      sender.getMode() === 'packet_reorder' || receiver.getMode() === 'packet_reorder'
        ? 'packet_reorder'
        : sender.getMode() === 'latency_500ms' || receiver.getMode() === 'latency_500ms'
          ? 'latency_500ms'
          : 'online';

    if (effectiveMode === 'online') {
      const batch = sender.drainOutbox();
      if (batch.length > 0) {
        sender.scheduleTimer(() => {
          if (sender.getMode() === 'disconnected' || receiver.getMode() === 'disconnected') {
            return;
          }
          receiver.receiveOps(batch);
        }, 12);
      }
      return;
    }

    if (effectiveMode === 'latency_500ms') {
      const batch = sender.drainOutbox();
      if (batch.length > 0) {
        sender.scheduleTimer(() => {
          if (sender.getMode() === 'disconnected' || receiver.getMode() === 'disconnected') {
            // Re-queue on receiver disconnect during flight.
            sender.publishLocalOps(batch);
            return;
          }
          receiver.receiveOps(batch);
        }, 500);
      }
      return;
    }

    // packet_reorder: collect ops over a short window, shuffle & inject ~25% duplicates.
    if (sender.getReorderTimer() === null) {
      const timer = globalThis.setTimeout(() => {
        sender.setReorderTimer(null);
        if (sender.getMode() === 'disconnected' || receiver.getMode() === 'disconnected') return;
        const batch = sender.drainOutbox();
        if (batch.length > 0) {
          receiver.receiveOps(shuffleAndDuplicate(batch));
        }
      }, 220);
      sender.setReorderTimer(timer);
    }
  }

  deliverPresence(senderId: 'A' | 'B', presence: RemotePeerPresence): void {
    const sender = this.getPeer(senderId);
    const receiver = this.getSibling(senderId);
    if (sender.getMode() === 'disconnected' || receiver.getMode() === 'disconnected') {
      return;
    }
    const delay =
      sender.getMode() === 'latency_500ms' || receiver.getMode() === 'latency_500ms'
        ? 500
        : sender.getMode() === 'packet_reorder' || receiver.getMode() === 'packet_reorder'
          ? 180
          : 0;
    if (delay > 0) {
      sender.scheduleTimer(() => receiver.receivePeerPresence(presence), delay);
    } else {
      receiver.receivePeerPresence(presence);
    }
  }

  private flushPair(): void {
    if (this.peerA.getMode() === 'disconnected' || this.peerB.getMode() === 'disconnected') {
      return;
    }
    this.onPeerOutbound('A');
    this.onPeerOutbound('B');
  }

  dispose(): void {
    this.peerA.disconnect();
    this.peerB.disconnect();
  }
}
