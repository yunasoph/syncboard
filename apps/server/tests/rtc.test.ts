import { jwtVerify } from 'jose';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { buildServer, type ServerBundle } from '../src/app.js';
import { MemoryStorage } from '../src/db/memoryStorage.js';

const LK_KEY = 'APItestkey12345';
const LK_SECRET = 'test-livekit-api-secret-at-least-32-chars-long';
const LK_URL = 'wss://syncboard-test.livekit.cloud';

function waitForMsg(ws: WebSocket, predicate: (msg: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout waiting for matching WS message')), 3_000);
    const handler = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (predicate(msg)) {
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
  const welcomeP = waitForMsg(ws, (m) => m['type'] === 'SYNC_WELCOME');
  ws.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));
  await welcomeP;
  return ws;
}

describe('LiveKit RTC Session Broker & WS RTC_EVENT Signaling', () => {
  let bundle: ServerBundle;
  let port = 0;

  beforeEach(async () => {
    bundle = await buildServer(new MemoryStorage(), {
      jwtAccessSecret: 'rtc-access-secret-1234567890123456',
      jwtRefreshSecret: 'rtc-refresh-secret-1234567890123456',
      livekitUrl: LK_URL,
      livekitApiKey: LK_KEY,
      livekitApiSecret: LK_SECRET,
    });
    await bundle.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = bundle.app.server.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });

  afterEach(async () => {
    await bundle.app.close();
  });

  it('mints a signed LiveKit JWT with room grant and never leaks api secret', async () => {
    const guest = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
    const res = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/boards/SYNC-3KQ8M/rtc/session',
      headers: { authorization: `Bearer ${guest.accessToken}` },
      payload: { displayName: 'Maya', peerId: 'p-tab1' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      mode: string;
      url: string;
      token: string;
      roomName: string;
      maxParticipants: number;
      mediaLimits: { maxWidth: number; maxHeight: number; cameraMaxBitrateBps: number; screenMaxBitrateBps: number };
      participant: { identity: string; name: string };
    };

    expect(body.mode).toBe('livekit');
    expect(body.url).toBe(LK_URL);
    expect(body.roomName).toBe('SYNC-3KQ8M');
    expect(body.maxParticipants).toBe(6);
    expect(body.mediaLimits.maxWidth).toBe(1280);
    expect(body.mediaLimits.maxHeight).toBe(720);
    expect(body.participant.identity).toContain(':p-tab1');
    expect(res.body).not.toContain(LK_SECRET);
    expect(res.body).not.toContain(LK_KEY);

    const verified = await jwtVerify(body.token, new TextEncoder().encode(LK_SECRET));
    expect(verified.payload.iss).toBe(LK_KEY);
    expect(verified.payload.sub).toBe(body.participant.identity);
    const video = verified.payload['video'] as { roomJoin?: boolean; room?: string; canPublish?: boolean; canSubscribe?: boolean };
    expect(video.roomJoin).toBe(true);
    expect(video.room).toBe('SYNC-3KQ8M');
    expect(video.canPublish).toBe(true);
    expect(video.canSubscribe).toBe(true);
  });

  it('enforces RBAC on /rtc/session (403 for unauthorized PRIVATE board)', async () => {
    const owner = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
    const other = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();

    const priv = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/v1/boards',
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: { title: 'Private Call', visibility: 'PRIVATE', starter: 'blank' },
      })
    ).json();

    const res = await bundle.app.inject({
      method: 'POST',
      url: `/api/v1/boards/${priv.board.slug}/rtc/session`,
      headers: { authorization: `Bearer ${other.accessToken}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it('fans out RTC_EVENT signaling, enforces 6-participant cap, and frees slot on disconnect', async () => {
    const sockets: WebSocket[] = [];
    const tokens: string[] = [];

    for (let i = 0; i < 7; i += 1) {
      const g = (await bundle.app.inject({ method: 'POST', url: '/api/v1/auth/guest' })).json();
      tokens.push(g.accessToken);
      const ws = await openRoomSocket(port, 'SYNC-3KQ8M', g.accessToken);
      sockets.push(ws);
    }

    // Fill 6 slots
    for (let i = 0; i < 6; i += 1) {
      const joinedP = waitForMsg(
        sockets[0]!,
        (m) => m['type'] === 'RTC_EVENT' && m['event'] === 'CALL_JOINED' && (m['callPeers'] as unknown[]).length === i + 1,
      );
      sockets[i]!.send(
        JSON.stringify({
          type: 'RTC_EVENT',
          event: 'CALL_JOINED',
          displayName: `Peer ${i + 1}`,
          muted: false,
          cameraOff: false,
        }),
      );
      await joinedP;
    }

    // 7th participant blocked via REST (409 CALL_FULL) and WS (ERROR: CALL_FULL)
    const fullRest = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/boards/SYNC-3KQ8M/rtc/session',
      headers: { authorization: `Bearer ${tokens[6]}` },
    });
    expect(fullRest.statusCode).toBe(409);
    expect(fullRest.json().error).toBe('CALL_FULL');

    const fullWsP = waitForMsg(sockets[6]!, (m) => m['type'] === 'ERROR' && m['code'] === 'CALL_FULL');
    sockets[6]!.send(JSON.stringify({ type: 'RTC_EVENT', event: 'CALL_JOINED', displayName: 'Peer 7' }));
    await fullWsP;

    // Test hand raise, screen share, and active speaker fan-out
    const handP = waitForMsg(
      sockets[1]!,
      (m) => m['type'] === 'RTC_EVENT' && m['event'] === 'HAND_RAISED',
    );
    sockets[0]!.send(JSON.stringify({ type: 'RTC_EVENT', event: 'HAND_RAISED', raised: true }));
    const handMsg = await handP;
    expect((handMsg['callPeers'] as Array<{ handRaised: boolean }>).some((p) => p.handRaised)).toBe(true);

    const screenP = waitForMsg(
      sockets[1]!,
      (m) => m['type'] === 'RTC_EVENT' && m['event'] === 'SCREEN_SHARE_STARTED',
    );
    sockets[0]!.send(JSON.stringify({ type: 'RTC_EVENT', event: 'SCREEN_SHARE_STARTED' }));
    const screenMsg = await screenP;
    expect((screenMsg['callPeers'] as Array<{ screenSharing: boolean }>).some((p) => p.screenSharing)).toBe(true);

    const speakP = waitForMsg(
      sockets[1]!,
      (m) => m['type'] === 'RTC_EVENT' && m['event'] === 'ACTIVE_SPEAKER',
    );
    sockets[0]!.send(JSON.stringify({ type: 'RTC_EVENT', event: 'ACTIVE_SPEAKER', speaking: true }));
    const speakMsg = await speakP;
    expect((speakMsg['callPeers'] as Array<{ isSpeaking: boolean }>).some((p) => p.isSpeaking)).toBe(true);

    // Disconnect peer 6 -> broadcasts CALL_LEFT and frees slot for peer 7
    const leftP = waitForMsg(
      sockets[0]!,
      (m) => m['type'] === 'RTC_EVENT' && m['event'] === 'CALL_LEFT' && (m['callPeers'] as unknown[]).length === 5,
    );
    sockets[5]!.close();
    await leftP;

    const retryRest = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/boards/SYNC-3KQ8M/rtc/session',
      headers: { authorization: `Bearer ${tokens[6]}` },
    });
    expect(retryRest.statusCode).toBe(200);

    for (const ws of sockets) ws.close();
  });
});
