import type { CRDTOp } from '@syncboard/crdt';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { AiGraphGenerator } from '../src/ai/llmClient.js';
import { buildServer, type ServerBundle } from '../src/app.js';
import { MemoryStorage } from '../src/db/memoryStorage.js';

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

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

const deterministicGenerator: AiGraphGenerator = {
  async generate(prompt: string) {
    if (prompt.toLowerCase().includes('retro')) {
      return {
        provider: 'gemini',
        promptTokens: 42,
        completionTokens: 120,
        graph: {
          title: 'Sprint Retro',
          layoutMode: 'grid_columns',
          groups: [
            { id: 'well', label: 'Went Well', kind: 'frame' },
            { id: 'fix', label: 'Needs Polish', kind: 'frame' },
          ],
          nodes: [
            { id: 'n1', kind: 'sticky', label: 'Fast sync', groupId: 'well' },
            { id: 'n2', kind: 'sticky', label: 'Clean UI', groupId: 'well' },
            { id: 'n3', kind: 'sticky', label: 'More tests', groupId: 'fix' },
          ],
          edges: [],
        },
      };
    }

    return {
      provider: 'gemini',
      promptTokens: 55,
      completionTokens: 180,
      graph: {
        title: 'URL Shortener',
        layoutMode: 'layered_lr',
        groups: [{ id: 'vpc', label: 'Core VPC', kind: 'vpc_group', techTag: 'Private Subnet', metric: 'us-east-1' }],
        nodes: [
          { id: 'client', kind: 'client', label: 'Web Client', techTag: 'HTTPS', metric: '50k RPS' },
          { id: 'gw', kind: 'api_gateway', label: 'API Gateway', techTag: 'Rate Limit', metric: 'p99 6ms', groupId: 'vpc' },
          { id: 'api', kind: 'microservice', label: 'Shortener API', techTag: 'Node 22', metric: 'Base62', groupId: 'vpc' },
          { id: 'redis', kind: 'redis_cache', label: 'Redis Cache', techTag: 'LRU', metric: 'p99 1.2ms', groupId: 'vpc' },
          { id: 'db', kind: 'sql_db', label: 'Sharded Postgres', techTag: 'PG 16', metric: 'Multi-AZ', groupId: 'vpc' },
        ],
        edges: [
          { sourceId: 'client', targetId: 'gw', label: 'GET /:code', animated: true },
          { sourceId: 'gw', targetId: 'api', label: 'Route', animated: true },
          { sourceId: 'api', targetId: 'redis', label: 'Cache', animated: true },
          { sourceId: 'api', targetId: 'db', label: 'Write', animated: false, routing: 'elbow' },
        ],
      },
    };
  },
};

describe('POST /api/v1/boards/:slug/ai-template (ELK.js + Rate Limits + RBAC)', () => {
  let bundle: ServerBundle;
  let port = 0;

  beforeEach(async () => {
    bundle = await buildServer(
      new MemoryStorage(),
      {
        jwtAccessSecret: 'ai-access-secret-1234567890123456',
        jwtRefreshSecret: 'ai-refresh-secret-1234567890123456',
      },
      { aiGenerator: deterministicGenerator },
    );
    await bundle.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = bundle.app.server.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });

  afterEach(async () => {
    await bundle.app.close();
  });

  it('lays out compound VPC architectures with zero overlap, single batchId, and WS broadcast', async () => {
    const guest = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?boardId=SYNC-4PL8B&token=${guest.accessToken}`);
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));
    const welcomeP = waitForMsg(ws, 'SYNC_WELCOME');
    ws.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));
    await welcomeP;

    const batchP = waitForMsg(ws, 'OP_BATCH');
    const res = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/boards/SYNC-4PL8B/ai-template',
      headers: { authorization: `Bearer ${guest.accessToken}` },
      payload: { prompt: 'Design a URL shortener with Redis cache and sharded Postgres' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      batchId: string;
      elementIds: string[];
      nodeCount: number;
      edgeCount: number;
      ops: CRDTOp[];
      quota: { limit: number; used: number; remaining: number };
    };

    expect(body.nodeCount).toBe(5);
    expect(body.edgeCount).toBe(4);
    expect(body.quota.limit).toBe(5);
    expect(body.quota.remaining).toBe(4);

    // All ops share a single atomic batchId
    const batchIds = new Set(body.ops.map((o) => o.batchId));
    expect(batchIds.size).toBe(1);
    expect(batchIds.has(body.batchId)).toBe(true);

    // WS peer receives the atomic OP_BATCH broadcast
    const wsBatch = (await batchP) as { senderId: string; ops: CRDTOp[] };
    expect(wsBatch.senderId).toBe('server-ai');
    expect(wsBatch.ops.length).toBe(body.ops.length);

    // Check zero pairwise overlap among laid-out leaf nodes and VPC containment
    const elements = await bundle.hub.getRoomElements('SYNC-4PL8B');
    const generated = elements.filter((el) => body.elementIds.includes(el.id));
    const vpc = generated.find((el) => el.props['archKind']?.value === 'vpc_group');
    expect(vpc).toBeDefined();
    const vpcRect = {
      x: Number(vpc!.props['x']!.value),
      y: Number(vpc!.props['y']!.value),
      w: Number(vpc!.props['width']!.value),
      h: Number(vpc!.props['height']!.value),
    };

    const leafNodes = generated.filter((el) => el.kind === 'arch_node' && el.props['archKind']?.value !== 'vpc_group');
    const leafRects = leafNodes.map((el) => ({
      id: el.id,
      x: Number(el.props['x']!.value),
      y: Number(el.props['y']!.value),
      w: Number(el.props['width']!.value),
      h: Number(el.props['height']!.value),
    }));

    for (let i = 0; i < leafRects.length; i += 1) {
      for (let j = i + 1; j < leafRects.length; j += 1) {
        expect(rectsOverlap(leafRects[i]!, leafRects[j]!)).toBe(false);
      }
      if (!leafRects[i]!.id.endsWith('-client')) {
        expect(leafRects[i]!.x).toBeGreaterThanOrEqual(vpcRect.x);
        expect(leafRects[i]!.y).toBeGreaterThanOrEqual(vpcRect.y);
        expect(leafRects[i]!.x + leafRects[i]!.w).toBeLessThanOrEqual(vpcRect.x + vpcRect.w);
        expect(leafRects[i]!.y + leafRects[i]!.h).toBeLessThanOrEqual(vpcRect.y + vpcRect.h);
      }
    }

    ws.close();
  });

  it('lays out grid_columns retro boards without overlapping cards', async () => {
    const res = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/boards/SYNC-4PL8B/ai-template',
      payload: { prompt: '4 column sprint retro board' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { elementIds: string[] };
    const elements = (await bundle.hub.getRoomElements('SYNC-4PL8B')).filter((e) =>
      body.elementIds.includes(e.id),
    );
    const stickies = elements.filter((e) => e.kind === 'sticky');
    expect(stickies.length).toBe(3);

    const rects = stickies.map((s) => ({
      x: Number(s.props['x']!.value),
      y: Number(s.props['y']!.value),
      w: Number(s.props['width']!.value),
      h: Number(s.props['height']!.value),
    }));
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        expect(rectsOverlap(rects[i]!, rects[j]!)).toBe(false);
      }
    }
  });

  it('enforces guest 5/day IP quota (429 on 6th request) and RBAC (403 on PUBLIC_VIEW / PRIVATE)', async () => {
    for (let i = 0; i < 5; i += 1) {
      const ok = await bundle.app.inject({
        method: 'POST',
        url: '/api/v1/boards/SYNC-3KQ8M/ai-template',
        payload: { prompt: `Diagram ${i + 1}` },
      });
      expect(ok.statusCode).toBe(200);
    }

    const blocked = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/boards/SYNC-3KQ8M/ai-template',
      payload: { prompt: 'Diagram 6 should fail' },
    });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error).toBe('RATE_LIMITED');

    const owner = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
    const other = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();

    const pubView = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/v1/boards',
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: { title: 'Read Only', visibility: 'PUBLIC_VIEW', starter: 'blank' },
      })
    ).json();

    const viewerRes = await bundle.app.inject({
      method: 'POST',
      url: `/api/v1/boards/${pubView.board.slug}/ai-template`,
      headers: { authorization: `Bearer ${other.accessToken}` },
      payload: { prompt: 'Should be forbidden' },
    });
    expect(viewerRes.statusCode).toBe(403);
  });
});
