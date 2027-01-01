import { CRDTStore, type CRDTOp } from '@syncboard/crdt';
import { buildServer } from '@syncboard/server/src/app.js';
import { MemoryStorage } from '@syncboard/server/src/db/memoryStorage.js';
import { WebSocket } from 'ws';

const NUM_PEERS = 50;
const NUM_WRITERS = 10;
const DURATION_MS = 5_000;
const BOARD_SLUG = 'SYNC-3KQ8M';

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]! * 100) / 100;
}

async function run() {
  const bundle = await buildServer(new MemoryStorage(), {
    jwtAccessSecret: 'bench-access-secret-1234567890123456',
    jwtRefreshSecret: 'bench-refresh-secret-1234567890123456',
  });
  await bundle.app.listen({ port: 0, host: '127.0.0.1' });
  const addr = bundle.app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  const fanoutLatencies: number[] = [];
  const opSentTimes = new Map<string, number>();
  let totalPresenceFrames = 0;
  let totalOpsBroadcast = 0;
  let totalOpsSent = 0;

  const clients: Array<{
    idx: number;
    ws: WebSocket;
    store: CRDTStore;
  }> = [];

  // Connect 50 concurrent WebSocket peers
  const connectPromises = Array.from({ length: NUM_PEERS }, async (_, idx) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?boardId=${BOARD_SLUG}`);
    const store = new CRDTStore(`bench-peer-${idx}`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const welcomeDone = new Promise<void>((resolve) => {
      const handler = (raw: WebSocket.RawData) => {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (msg['type'] === 'SYNC_WELCOME') {
          const snap = msg['snapshot'] as Parameters<CRDTStore['loadSnapshot']>[0] | null;
          if (snap) store.loadSnapshot(snap, { clearHistory: true });
          ws.off('message', handler);
          resolve();
        }
      };
      ws.on('message', handler);
    });

    ws.on('message', (raw) => {
      const now = performance.now();
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (msg['type'] === 'OP_BATCH') {
        const ops = (msg['ops'] as CRDTOp[] | undefined) ?? [];
        if (ops.length > 0) {
          store.applyBatch(ops);
          totalOpsBroadcast += ops.length;
          const sentAt = opSentTimes.get(ops[0]!.opId);
          if (sentAt !== undefined) {
            fanoutLatencies.push(now - sentAt);
          }
        }
      } else if (msg['type'] === 'PRESENCE') {
        totalPresenceFrames += 1;
      }
    });

    ws.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));
    await welcomeDone;
    clients.push({ idx, ws, store });
  });

  await Promise.all(connectPromises);
  console.log(`[ws-bench] Connected ${clients.length} concurrent WebSocket peers to ${BOARD_SLUG}`);

  // Pre-create one target node per writer so concurrent prop updates happen cleanly
  for (let w = 0; w < NUM_WRITERS; w += 1) {
    const c = clients[w]!;
    const initOps = c.store.createElement({
      id: `bench-node-${w}`,
      kind: 'sticky',
      props: { x: w * 40, y: 500, text: `Bench ${w}` },
    });
    for (const op of initOps) opSentTimes.set(op.opId, performance.now());
    totalOpsSent += initOps.length;
    c.ws.send(JSON.stringify({ type: 'OP_BATCH', ops: initOps }));
  }

  await new Promise((r) => setTimeout(r, 200));

  const timers: ReturnType<typeof setInterval>[] = [];

  // 20Hz volatile cursor updates across all 50 peers
  for (const c of clients) {
    timers.push(
      setInterval(() => {
        if (c.ws.readyState !== WebSocket.OPEN) return;
        c.ws.send(
          JSON.stringify({
            type: 'PRESENCE',
            cursor: {
              x: Math.round(Math.random() * 1400),
              y: Math.round(Math.random() * 900),
            },
            activeTool: 'select',
            selectedIds: [],
          }),
        );
      }, 50),
    );
  }

  // 250ms CRDT op batches across 10 active writers
  for (let w = 0; w < NUM_WRITERS; w += 1) {
    const c = clients[w]!;
    timers.push(
      setInterval(() => {
        if (c.ws.readyState !== WebSocket.OPEN) return;
        const ops = c.store.updateElementProps(`bench-node-${w}`, {
          x: Math.round(Math.random() * 1200),
          y: Math.round(400 + Math.random() * 400),
        });
        const t0 = performance.now();
        for (const op of ops) opSentTimes.set(op.opId, t0);
        totalOpsSent += ops.length;
        c.ws.send(JSON.stringify({ type: 'OP_BATCH', ops }));
      }, 250),
    );
  }

  await new Promise((r) => setTimeout(r, DURATION_MS));
  for (const t of timers) clearInterval(t);

  // Let trailing fan-out packets settle
  await new Promise((r) => setTimeout(r, 600));

  const serverElements = await bundle.hub.getRoomElements(BOARD_SLUG);
  const serverStore = new CRDTStore('verify-srv', { initialSnapshot: serverElements });
  const serverHash = serverStore.getBoardHash();
  let matchingPeers = 0;
  for (const c of clients) {
    if (c.store.getBoardHash() === serverHash) matchingPeers += 1;
  }

  fanoutLatencies.sort((a, b) => a - b);
  const summary = {
    peers: NUM_PEERS,
    writers: NUM_WRITERS,
    durationMs: DURATION_MS,
    totalOpsSent,
    totalOpDeliveries: totalOpsBroadcast,
    totalPresenceFrames,
    samples: fanoutLatencies.length,
    p50Ms: percentile(fanoutLatencies, 50),
    p95Ms: percentile(fanoutLatencies, 95),
    p99Ms: percentile(fanoutLatencies, 99),
    convergedPeers: `${matchingPeers}/${NUM_PEERS}`,
    boardHash: serverHash.slice(0, 12),
  };

  console.log('\n=== 50-Peer WebSocket Delta Fan-Out Benchmark ===');
  console.log(JSON.stringify(summary, null, 2));

  for (const c of clients) c.ws.close();
  await bundle.app.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
