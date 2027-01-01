import { describe, expect, it } from 'vitest';
import type { BoardSyncPort, BoardSyncStatus, RemotePeerPresence } from '../src/ports/boardSyncPort';
import { InMemoryPersistenceStore } from '../src/sync/indexedDbStore';
import { WsIndexedDbChatAdapter } from '../src/sync/wsIndexedDbChatAdapter';

class FakeSyncPort implements BoardSyncPort {
  online = false;
  sentPackets: Array<Record<string, unknown>> = [];
  private statusListeners = new Set<(s: BoardSyncStatus) => void>();
  private packetListeners = new Set<(msg: Record<string, unknown>) => void>();

  connect(): void {}
  disconnect(): void {}
  publishLocalOps(): void {}
  publishPresence(): void {}

  getStatus(): BoardSyncStatus {
    return {
      state: this.online ? 'synced' : 'offline',
      pendingOps: 0,
      lastSavedAt: null,
      label: this.online ? 'Synced' : 'Offline',
    };
  }

  getPeers(): readonly RemotePeerPresence[] {
    return [];
  }

  subscribeStatus(listener: (s: BoardSyncStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  subscribePeers(): () => void {
    return () => {};
  }

  sendPacket(payload: Record<string, unknown>): boolean {
    if (!this.online) return false;
    this.sentPackets.push(payload);
    return true;
  }

  subscribePackets(listener: (msg: Record<string, unknown>) => void): () => void {
    this.packetListeners.add(listener);
    return () => this.packetListeners.delete(listener);
  }

  setOnline(next: boolean): void {
    this.online = next;
    const status = this.getStatus();
    for (const l of this.statusListeners) l(status);
  }

  emitPacket(msg: Record<string, unknown>): void {
    for (const l of this.packetListeners) l(msg);
  }
}

describe('WsIndexedDbChatAdapter Offline Outbox & Deduplication', () => {
  it('persists offline messages across simulated reload, flushes on reconnect, and clears Pending on CHAT_ACK without duplicates', async () => {
    const persistence = new InMemoryPersistenceStore();
    const offlineFetch = (async () => {
      throw new Error('Network offline');
    }) as typeof fetch;

    // Session 1: Offline
    const sync1 = new FakeSyncPort();
    sync1.online = false;
    const chat1 = new WsIndexedDbChatAdapter({
      roomCode: 'SYNC-3KQ8M',
      syncPort: sync1,
      getToken: () => null,
      persistence,
      fetchFn: offlineFetch,
    });
    chat1.start();
    await new Promise((r) => setTimeout(r, 20));

    const msgA = chat1.sendMessage({
      senderName: 'Maya',
      recipient: 'Everyone',
      text: 'Offline msg alpha',
    });
    const msgB = chat1.sendMessage({
      senderName: 'Maya',
      recipient: 'Everyone',
      text: 'Offline msg beta @Priya',
      pin: { elementId: 'node-redis', label: 'Pin: Redis Cache', x: 710, y: 312, zoom: 1.25 },
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(chat1.getSnapshot().pendingCount).toBe(2);
    expect(chat1.getSnapshot().messages.every((m) => m.delivery === 'pending')).toBe(true);
    expect(sync1.sentPackets.length).toBe(0);

    const persistedBeforeReload = await persistence.loadLocalChat('SYNC-3KQ8M');
    expect(persistedBeforeReload.outbox.length).toBe(2);

    // Simulate reload: stop adapter 1, create adapter 2 over same persistence store
    chat1.stop();

    const sync2 = new FakeSyncPort();
    sync2.online = false;
    const chat2 = new WsIndexedDbChatAdapter({
      roomCode: 'SYNC-3KQ8M',
      syncPort: sync2,
      getToken: () => null,
      persistence,
      fetchFn: async () =>
        new Response(JSON.stringify({ slug: 'SYNC-3KQ8M', messages: [], hasMore: false, nextCursor: null }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    });
    chat2.start();
    await new Promise((r) => setTimeout(r, 20));

    // Both offline pending messages restored identically
    expect(chat2.getSnapshot().messages.length).toBe(2);
    expect(chat2.getSnapshot().pendingCount).toBe(2);
    expect(chat2.getSnapshot().messages.map((m) => m.id).sort()).toEqual([msgA.id, msgB.id].sort());

    // Reconnect -> outbox flushes automatically
    sync2.setOnline(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(sync2.sentPackets.length).toBe(2);
    expect(sync2.sentPackets.map((p) => p['messageId']).sort()).toEqual([msgA.id, msgB.id].sort());

    // Server ACKs and echoes CHAT_MSG -> flips to synced, empty outbox, zero duplicates
    const nowIso = new Date().toISOString();
    for (const msg of [msgA, msgB]) {
      sync2.emitPacket({ type: 'CHAT_ACK', messageId: msg.id, createdAt: nowIso });
      sync2.emitPacket({
        type: 'CHAT_MSG',
        message: {
          messageId: msg.id,
          senderName: msg.sender,
          recipient: msg.recipient,
          text: msg.text,
          mentions: msg.mentions,
          viewportPin: msg.pin,
          createdAt: nowIso,
        },
      });
    }
    await new Promise((r) => setTimeout(r, 20));

    expect(chat2.getSnapshot().messages.length).toBe(2);
    expect(chat2.getSnapshot().pendingCount).toBe(0);
    expect(chat2.getSnapshot().messages.every((m) => m.delivery === 'synced')).toBe(true);

    const persistedAfterAck = await persistence.loadLocalChat('SYNC-3KQ8M');
    expect(persistedAfterAck.outbox.length).toBe(0);
    expect(persistedAfterAck.cached.length).toBe(2);

    chat2.stop();
  });
});
