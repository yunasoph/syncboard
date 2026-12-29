import { CRDTStore, projectOpsAt, type CRDTElement, type CRDTOp } from '@syncboard/crdt';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { buildServer, type ServerBundle } from '../src/app.js';
import { MemoryStorage } from '../src/db/memoryStorage.js';

function waitForMsg(ws: WebSocket, type: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${type}`)), 3_000);
    const handler = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (msg['type'] === type) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve(msg);
      }
    };
    ws.on('message', handler);
  });
}

describe('GET /api/v1/boards/:slug/history', () => {
  let bundle: ServerBundle;
  let port = 0;

  beforeEach(async () => {
    bundle = await buildServer(new MemoryStorage(), {
      jwtAccessSecret: 'hist-access-secret-1234567890123456',
      jwtRefreshSecret: 'hist-refresh-secret-1234567890123456',
    });
    await bundle.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = bundle.app.server.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });

  afterEach(async () => {
    await bundle.app.close();
  });

  it('returns ordered op history for demo board matching live board hash', async () => {
    const res = await bundle.app.inject({
      method: 'GET',
      url: '/api/v1/boards/SYNC-3KQ8M/history',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      slug: string;
      baseSeq: number;
      latestSeq: number;
      baseSnapshot: CRDTElement[];
      ops: Array<CRDTOp & { seq: number }>;
    };

    expect(body.slug).toBe('SYNC-3KQ8M');
    expect(body.baseSeq).toBe(0);
    expect(body.ops.length).toBeGreaterThan(20);

    // Strictly monotonic sequence order
    for (let i = 1; i < body.ops.length; i += 1) {
      expect(body.ops[i]!.seq).toBeGreaterThan(body.ops[i - 1]!.seq);
    }

    const board = await bundle.storage.findBoardBySlug('SYNC-3KQ8M');
    const snap = await bundle.storage.getLatestSnapshot(board!._id);
    const projected = projectOpsAt(body.ops, body.ops.length, body.baseSnapshot);
    expect(projected.hash).toBe(snap!.stateHash);
  });

  it('appends new WebSocket OP_BATCH edits in strict monotonic seq order', async () => {
    const guest = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?boardId=SYNC-3KQ8M&token=${guest.accessToken}`);
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    const welcomeP = waitForMsg(ws, 'SYNC_WELCOME');
    ws.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));
    await welcomeP;

    const client = new CRDTStore('hist-client');
    const ops = client.createElement({ id: 'hist-sticky', kind: 'sticky', props: { text: 'Replay me' } });
    const ackP = waitForMsg(ws, 'OP_ACK');
    ws.send(JSON.stringify({ type: 'OP_BATCH', ops }));
    await ackP;
    ws.close();

    const res = await bundle.app.inject({ method: 'GET', url: '/api/v1/boards/SYNC-3KQ8M/history' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ops: Array<CRDTOp & { seq: number }> };
    expect(body.ops.some((o) => o.elementId === 'hist-sticky')).toBe(true);
  });

  it('enforces RBAC on /history (allows PUBLIC_VIEW, blocks unauthorized PRIVATE)', async () => {
    const owner = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
    const other = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();

    const pubView = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/v1/boards',
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: { title: 'Public View', visibility: 'PUBLIC_VIEW', starter: 'blank' },
      })
    ).json();
    const pubRes = await bundle.app.inject({
      method: 'GET',
      url: `/api/v1/boards/${pubView.board.slug}/history`,
      headers: { authorization: `Bearer ${other.accessToken}` },
    });
    expect(pubRes.statusCode).toBe(200);

    const priv = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/v1/boards',
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: { title: 'Private History', visibility: 'PRIVATE', starter: 'blank' },
      })
    ).json();
    const privRes = await bundle.app.inject({
      method: 'GET',
      url: `/api/v1/boards/${priv.board.slug}/history`,
      headers: { authorization: `Bearer ${other.accessToken}` },
    });
    expect(privRes.statusCode).toBe(403);
  });
});
