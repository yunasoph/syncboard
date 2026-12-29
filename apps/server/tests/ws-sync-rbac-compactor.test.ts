import { CRDTStore } from '@syncboard/crdt';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { buildServer, type ServerBundle } from '../src/app.js';
import { MemoryStorage } from '../src/db/memoryStorage.js';
import { compactBoardIfNeeded } from '../src/sync/compactor.js';

function waitForMessage(ws: WebSocket, predicate: (msg: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timed out waiting for WebSocket message'));
    }, 3_000);
    const handler = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (predicate(msg)) {
        clearTimeout(timeout);
        ws.off('message', handler);
        resolve(msg);
      }
    };
    ws.on('message', handler);
  });
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

describe('WebSocket Delta Sync, RBAC & Snapshot Compactor', () => {
  let bundle: ServerBundle;
  let port = 0;

  beforeEach(async () => {
    bundle = await buildServer(new MemoryStorage(), {
      jwtAccessSecret: 'ws-test-access-secret-1234567890123',
      jwtRefreshSecret: 'ws-test-refresh-secret-1234567890123',
    });
    await bundle.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = bundle.app.server.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });

  afterEach(async () => {
    await bundle.app.close();
  });

  it('syncs CRDT ops idempotently across 2 tabs with presence cursors', async () => {
    const g1 = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: { displayName: 'Tab One' } })).json();
    const g2 = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: { displayName: 'Tab Two' } })).json();

    const ws1 = await openWs(`ws://127.0.0.1:${port}/ws?boardId=SYNC-3KQ8M&token=${g1.accessToken}`);
    const ws2 = await openWs(`ws://127.0.0.1:${port}/ws?boardId=SYNC-3KQ8M&token=${g2.accessToken}`);

    const welcome1P = waitForMessage(ws1, (m) => m['type'] === 'SYNC_WELCOME');
    const welcome2P = waitForMessage(ws2, (m) => m['type'] === 'SYNC_WELCOME');
    ws1.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));
    ws2.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));
    const [w1, w2] = await Promise.all([welcome1P, welcome2P]);

    const store1 = new CRDTStore('tab-1');
    const store2 = new CRDTStore('tab-2');
    store1.loadSnapshot((w1['snapshot'] as []) ?? [], { clearHistory: true });
    store2.loadSnapshot((w2['snapshot'] as []) ?? [], { clearHistory: true });

    const ops = store1.createElement({
      id: 'live-rect-1',
      kind: 'rect',
      props: { x: 100, y: 120, width: 160, height: 90, stroke: '#4438d6' },
    });

    const fanoutP = waitForMessage(ws2, (m) => m['type'] === 'OP_BATCH');
    const ackP = waitForMessage(ws1, (m) => m['type'] === 'OP_ACK');
    ws1.send(JSON.stringify({ type: 'OP_BATCH', ops }));
    // Send duplicate opId intentionally
    const dupAckP = waitForMessage(ws1, (m) => m['type'] === 'OP_ACK');
    ws1.send(JSON.stringify({ type: 'OP_BATCH', ops }));

    const [fanout, ack] = await Promise.all([fanoutP, ackP]);
    await dupAckP;

    expect((ack['opIds'] as string[]).length).toBe(ops.length);
    store2.applyBatch(fanout['ops'] as []);
    expect(store2.getBoardHash()).toBe(store1.getBoardHash());

    // Presence fan-out
    const cursorP = waitForMessage(ws2, (m) => m['type'] === 'PRESENCE');
    ws1.send(JSON.stringify({ type: 'PRESENCE', cursor: { x: 250, y: 310 }, activeTool: 'pen', selectedIds: [] }));
    const presenceMsg = await cursorP;
    expect((presenceMsg['peer'] as { displayName: string; cursor: { x: number } }).displayName).toBe('Tab One');
    expect((presenceMsg['peer'] as { cursor: { x: number } }).cursor.x).toBe(250);

    ws1.close();
    ws2.close();
  });

  it('rejects OP_BATCH from VIEWERs on PUBLIC_VIEW boards and blocks unauthorized PRIVATE access', async () => {
    const owner = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: { displayName: 'Owner' } })).json();
    const viewer = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: { displayName: 'Viewer' } })).json();

    const createdView = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/v1/boards',
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: { title: 'Read-only Spec', visibility: 'PUBLIC_VIEW', starter: 'blank' },
      })
    ).json();

    const viewerWs = await openWs(
      `ws://127.0.0.1:${port}/ws?boardId=${createdView.board.slug}&token=${viewer.accessToken}`,
    );
    const welcomeP = waitForMessage(viewerWs, (m) => m['type'] === 'SYNC_WELCOME');
    viewerWs.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));
    const welcome = await welcomeP;
    expect(welcome['role']).toBe('VIEWER');

    const badStore = new CRDTStore('viewer-hack');
    const ops = badStore.createElement({ id: 'illegal', kind: 'sticky', props: { text: 'Nope' } });
    const errP = waitForMessage(viewerWs, (m) => m['type'] === 'ERROR');
    viewerWs.send(JSON.stringify({ type: 'OP_BATCH', ops }));
    const err = await errP;
    expect(err['code']).toBe('FORBIDDEN_VIEWER');
    viewerWs.close();

    // Private board blocks unauthorized viewer with 403 / WS close 4403
    const createdPrivate = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/v1/boards',
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: { title: 'Secret Board', visibility: 'PRIVATE', starter: 'blank' },
      })
    ).json();

    const restBlocked = await bundle.app.inject({
      method: 'GET',
      url: `/api/v1/boards/${createdPrivate.board.slug}`,
      headers: { authorization: `Bearer ${viewer.accessToken}` },
    });
    expect(restBlocked.statusCode).toBe(403);
    expect(restBlocked.json().requiresApproval).toBe(true);
  });

  it('compacts snapshots every 500 ops and prunes tombstones older than 7 days', async () => {
    const now = 1_700_000_000_000;
    const tenDaysAgo = now - 10 * 24 * 60 * 60 * 1000;

    const board = await bundle.storage.createBoard({
      _id: 'compact-board',
      slug: 'SYNC-COMP1',
      title: 'Compactor Test',
      ownerId: 'owner-1',
      isPublicDemo: false,
      visibility: 'PUBLIC_EDIT',
      starter: 'blank',
      members: [],
      joinRequests: [],
      latestSeq: 505,
      lastCompactedSeq: 0,
      updatedAt: new Date(now),
      createdAt: new Date(now),
    });

    const oldStore = new CRDTStore('old-peer', { now: () => tenDaysAgo });
    oldStore.createElement({ id: 'old-deleted', kind: 'rect', props: { x: 1, y: 1 } });
    oldStore.deleteElements(['old-deleted']);

    const freshStore = new CRDTStore('fresh-peer', { now: () => now - 60_000 });
    freshStore.createElement({ id: 'live-el', kind: 'sticky', props: { text: 'Still alive' } });
    freshStore.createElement({ id: 'fresh-deleted', kind: 'rect', props: { x: 2, y: 2 } });
    freshStore.deleteElements(['fresh-deleted']);

    const combined = new CRDTStore('srv-compact', { now: () => now });
    combined.applyBatch(oldStore.getOpLog());
    combined.applyBatch(freshStore.getOpLog());

    const res = await compactBoardIfNeeded(
      { board, store: combined, latestSeq: 505, lastCompactedSeq: 0 },
      bundle.storage,
      { threshold: 500, nowMs: now },
    );

    expect(res.compacted).toBe(true);
    expect(res.seq).toBe(505);
    expect(res.prunedCount).toBe(1); // old-deleted pruned, fresh-deleted kept

    const savedSnap = await bundle.storage.getLatestSnapshot(board._id);
    expect(savedSnap).not.toBeNull();
    expect(savedSnap?.elements.some((e) => e.id === 'old-deleted')).toBe(false);
    expect(savedSnap?.elements.some((e) => e.id === 'fresh-deleted')).toBe(true);
    expect(savedSnap?.elements.some((e) => e.id === 'live-el')).toBe(true);
  });
});
