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

async function openRoomSocket(port: number, slug: string, token: string): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?boardId=${slug}&token=${token}`);
  await new Promise<void>((resolve) => ws.once('open', () => resolve()));
  const welcomeP = waitForMsg(ws, 'SYNC_WELCOME');
  ws.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));
  await welcomeP;
  return ws;
}

describe('Persistent Room Chat REST + WebSocket Multiplexing', () => {
  let bundle: ServerBundle;
  let port = 0;

  beforeEach(async () => {
    bundle = await buildServer(new MemoryStorage(), {
      jwtAccessSecret: 'chat-access-secret-1234567890123456',
      jwtRefreshSecret: 'chat-refresh-secret-1234567890123456',
    });
    await bundle.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = bundle.app.server.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });

  afterEach(async () => {
    await bundle.app.close();
  });

  it('returns seeded starter chat messages with mentions and viewport pins on SYNC-3KQ8M', async () => {
    const res = await bundle.app.inject({
      method: 'GET',
      url: '/api/v1/boards/SYNC-3KQ8M/chat',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      slug: string;
      messages: Array<{
        messageId: string;
        senderName: string;
        mentions: string[];
        viewportPin: { elementId: string | null; label: string; x: number; y: number; zoom: number } | null;
      }>;
      hasMore: boolean;
      nextCursor: string | null;
    };

    expect(body.slug).toBe('SYNC-3KQ8M');
    expect(body.messages.length).toBe(2);
    expect(body.messages[0]!.senderName).toBe('Priya');
    expect(body.messages[0]!.mentions).toContain('Everyone');
    expect(body.messages[0]!.viewportPin?.elementId).toBe('node-redis');
    expect(body.messages[1]!.senderName).toBe('Arjun');
    expect(body.messages[1]!.mentions).toContain('Priya');
    expect(body.messages[1]!.viewportPin?.elementId).toBe('node-postgres');
    expect(body.hasMore).toBe(false);
    expect(body.nextCursor).toBeNull();
  });

  it('paginates chat history using cursor pagination (?limit=1&before=...)', async () => {
    const firstPage = (
      await bundle.app.inject({
        method: 'GET',
        url: '/api/v1/boards/SYNC-3KQ8M/chat?limit=1',
      })
    ).json() as {
      messages: Array<{ messageId: string }>;
      hasMore: boolean;
      nextCursor: string | null;
    };

    expect(firstPage.messages.length).toBe(1);
    expect(firstPage.messages[0]!.messageId).toBe('seed-chat-2');
    expect(firstPage.hasMore).toBe(true);
    expect(firstPage.nextCursor).toBeTruthy();

    const secondPage = (
      await bundle.app.inject({
        method: 'GET',
        url: `/api/v1/boards/SYNC-3KQ8M/chat?limit=1&before=${encodeURIComponent(firstPage.nextCursor!)}`,
      })
    ).json() as {
      messages: Array<{ messageId: string }>;
      hasMore: boolean;
      nextCursor: string | null;
    };

    expect(secondPage.messages.length).toBe(1);
    expect(secondPage.messages[0]!.messageId).toBe('seed-chat-1');
    expect(secondPage.hasMore).toBe(false);
    expect(secondPage.nextCursor).toBeNull();
  });

  it('fans out CHAT_MSG to peers, extracts @mentions, preserves viewportPin, and deduplicates retries', async () => {
    const g1 = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
    const g2 = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();

    const ws1 = await openRoomSocket(port, 'SYNC-3KQ8M', g1.accessToken);
    const ws2 = await openRoomSocket(port, 'SYNC-3KQ8M', g2.accessToken);

    const peerBroadcasts: Array<Record<string, unknown>> = [];
    ws2.on('message', (raw) => {
      const m = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (m['type'] === 'CHAT_MSG') peerBroadcasts.push(m);
    });

    const ack1P = waitForMsg(ws1, 'CHAT_ACK');
    const recvP = waitForMsg(ws2, 'CHAT_MSG');
    const payload = {
      type: 'CHAT_MSG',
      messageId: 'dedup-msg-1',
      senderName: 'Maya',
      recipient: 'Everyone',
      text: '@Priya verify @Redis_Cache failover threshold',
      viewportPin: {
        elementId: 'node-redis',
        label: 'Pin: Redis Cache',
        x: 710,
        y: 312,
        zoom: 1.4,
      },
    };
    ws1.send(JSON.stringify(payload));

    const ack1 = await ack1P;
    const recv = (await recvP) as {
      message: {
        messageId: string;
        mentions: string[];
        viewportPin: { elementId: string; label: string; zoom: number };
      };
    };

    expect(ack1['messageId']).toBe('dedup-msg-1');
    expect(recv.message.messageId).toBe('dedup-msg-1');
    expect(recv.message.mentions).toEqual(['Priya', 'Redis_Cache']);
    expect(recv.message.viewportPin.elementId).toBe('node-redis');
    expect(recv.message.viewportPin.zoom).toBe(1.4);

    // Retry same messageId -> must still ACK, must NOT broadcast duplicate
    const ack2P = waitForMsg(ws1, 'CHAT_ACK');
    ws1.send(JSON.stringify(payload));
    const ack2 = await ack2P;
    expect(ack2['messageId']).toBe('dedup-msg-1');

    await new Promise((r) => setTimeout(r, 120));
    expect(peerBroadcasts.length).toBe(1);

    // Verify persisted via REST
    const rest = (
      await bundle.app.inject({ method: 'GET', url: '/api/v1/boards/SYNC-3KQ8M/chat' })
    ).json() as { messages: Array<{ messageId: string }> };
    expect(rest.messages.filter((m) => m.messageId === 'dedup-msg-1').length).toBe(1);

    ws1.close();
    ws2.close();
  });

  it('enforces RBAC on /chat (403 for unauthorized PRIVATE board)', async () => {
    const owner = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
    const other = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();

    const priv = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/v1/boards',
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: { title: 'Private Chat', visibility: 'PRIVATE', starter: 'blank' },
      })
    ).json();

    const res = await bundle.app.inject({
      method: 'GET',
      url: `/api/v1/boards/${priv.board.slug}/chat`,
      headers: { authorization: `Bearer ${other.accessToken}` },
    });
    expect(res.statusCode).toBe(403);
  });
});
