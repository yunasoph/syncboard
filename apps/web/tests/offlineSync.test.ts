import { CRDTStore } from '@syncboard/crdt';
import { describe, expect, it } from 'vitest';
import { InMemoryPersistenceStore } from '../src/sync/indexedDbStore';
import { WsIndexedDbSyncAdapter } from '../src/sync/wsIndexedDbSyncAdapter';

class FakeWebSocket {
  static readonly OPEN = 1;
  static readonly CONNECTING = 0;
  static readonly CLOSED = 3;

  readyState = FakeWebSocket.CONNECTING;
  sent: Array<Record<string, unknown>> = [];
  private listeners = new Map<string, Array<(ev: { data?: string }) => void>>();

  addEventListener(type: string, cb: (ev: { data?: string }) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  send(raw: string) {
    this.sent.push(JSON.parse(raw) as Record<string, unknown>);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
    this.emit('close', {});
  }

  emitOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.emit('open', {});
  }

  emitJson(payload: Record<string, unknown>) {
    this.emit('message', { data: JSON.stringify(payload) });
  }

  private emit(type: string, ev: { data?: string }) {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(ev);
    }
  }
}

describe('Offline Outbox & Reconnect Flush (WsIndexedDbSyncAdapter)', () => {
  it('queues offline edits in local persistence, restores across reload, and flushes on reconnect', async () => {
    const persistence = new InMemoryPersistenceStore();
    let activeSocket: FakeWebSocket | null = null;

    // Session 1: user goes offline and draws a sticky note
    const store1 = new CRDTStore('tab-offline');
    const adapter1 = new WsIndexedDbSyncAdapter({
      roomCode: 'SYNC-OFF1',
      title: 'Offline Test',
      starter: 'blank',
      getToken: () => 'tok',
      persistence,
      createWebSocket: () => {
        activeSocket = new FakeWebSocket();
        return activeSocket as unknown as WebSocket;
      },
    });
    adapter1.connect(store1);
    const ops = store1.createElement({
      id: 'offline-sticky',
      kind: 'sticky',
      props: { text: 'Drawn offline', x: 50, y: 80 },
    });
    adapter1.publishLocalOps(ops);

    await new Promise((r) => setTimeout(r, 40));
    const queuedBeforeReload = await persistence.getOutbox('SYNC-OFF1');
    expect(queuedBeforeReload.length).toBe(ops.length);
    const offlineHash = store1.getBoardHash();
    adapter1.disconnect();

    // Session 2: simulated page reload while still offline -> restores from persistence!
    const store2 = new CRDTStore('tab-offline');
    const adapter2 = new WsIndexedDbSyncAdapter({
      roomCode: 'SYNC-OFF1',
      title: 'Offline Test',
      starter: 'blank',
      getToken: () => 'tok',
      persistence,
      createWebSocket: () => {
        activeSocket = new FakeWebSocket();
        return activeSocket as unknown as WebSocket;
      },
    });
    adapter2.connect(store2);
    await new Promise((r) => setTimeout(r, 40));

    expect(store2.getElement('offline-sticky')?.props['text']?.value).toBe('Drawn offline');
    expect(store2.getBoardHash()).toBe(offlineHash);

    // Reconnect: server sends empty snapshot, client must keep & flush queued offline ops!
    activeSocket!.emitOpen();
    activeSocket!.emitJson({
      type: 'SYNC_WELCOME',
      peerId: 'p1',
      board: { slug: 'SYNC-OFF1', title: 'Offline Test', visibility: 'PUBLIC_EDIT' },
      role: 'EDITOR',
      latestSeq: 0,
      snapshot: [],
      ops: [],
      peers: [],
    });

    await new Promise((r) => setTimeout(r, 20));
    const flushedBatch = activeSocket!.sent.find((m) => m['type'] === 'OP_BATCH');
    expect(flushedBatch).toBeDefined();
    expect(((flushedBatch!['ops'] as unknown[]) ?? []).length).toBe(ops.length);

    // Server acknowledges -> outbox empties cleanly
    activeSocket!.emitJson({
      type: 'OP_ACK',
      opIds: ops.map((o) => o.opId),
      latestSeq: ops.length,
    });
    await new Promise((r) => setTimeout(r, 20));
    expect((await persistence.getOutbox('SYNC-OFF1')).length).toBe(0);
    expect(adapter2.getStatus().state).toBe('synced');
    adapter2.disconnect();
  });
});
