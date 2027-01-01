import type { CRDTElement, CRDTOp, CRDTStore } from '@syncboard/crdt';

export interface BoardHistoryPayload {
  baseSnapshot: CRDTElement[];
  ops: CRDTOp[];
  latestSeq: number;
}

export type SyncConnectionState =
  | 'local-only'
  | 'connecting'
  | 'synced'
  | 'offline'
  | 'error';

export interface RemotePeerPresence {
  peerId: string;
  userId?: string;
  displayName: string;
  color: string;
  cursor: { x: number; y: number } | null;
  activeTool: string;
  selectedIds: string[];
}

export interface BoardSyncStatus {
  state: SyncConnectionState;
  pendingOps: number;
  lastSavedAt: number | null;
  label: string;
}

/**
 * Transport-agnostic synchronization port.
 * UI components and the canvas engine depend only on this interface,
 * allowing standalone local storage, simulated chaos networks, or
 * WebSocket/REST backends to be swapped without touching the UI.
 */
export interface BoardSyncPort {
  connect(store: CRDTStore): void;
  disconnect(): void;
  publishLocalOps(ops: readonly CRDTOp[]): void;
  publishPresence(presence: {
    cursor: { x: number; y: number } | null;
    activeTool: string;
    selectedIds: string[];
  }): void;
  getStatus(): BoardSyncStatus;
  getPeers(): readonly RemotePeerPresence[];
  subscribeStatus(listener: (status: BoardSyncStatus) => void): () => void;
  subscribePeers(listener: (peers: readonly RemotePeerPresence[]) => void): () => void;
  sendPacket?(payload: Record<string, unknown>): boolean;
  subscribePackets?(listener: (msg: Record<string, unknown>) => void): () => void;
  getSelfPeerId?(): string | null;
  fetchHistory?(): Promise<BoardHistoryPayload>;
  resetDraft?(): void;
}
