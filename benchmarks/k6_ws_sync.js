import { check } from 'k6';
import { Trend } from 'k6/metrics';
import ws from 'k6/ws';

/**
 * Canonical Grafana k6 WebSocket load test for SyncBoard.
 * Spawns 50 concurrent virtual users connected to SYNC-3KQ8M broadcasting
 * 20Hz volatile presence cursors and 250ms CRDT op batches.
 *
 * Usage:
 *   k6 run benchmarks/k6_ws_sync.js
 *   k6 run -e WS_URL=wss://api.board.yourdomain.dev/ws -e BOARD_ID=SYNC-3KQ8M benchmarks/k6_ws_sync.js
 */
const WS_URL = __ENV.WS_URL || 'ws://127.0.0.1:4000/ws';
const BOARD_ID = __ENV.BOARD_ID || 'SYNC-3KQ8M';

const deltaFanoutMs = new Trend('ws_delta_fanout_ms', true);

export const options = {
  vus: 50,
  duration: '30s',
  thresholds: {
    ws_delta_fanout_ms: ['p(95)<40'],
  },
};

export default function () {
  const vuId = `k6-vu-${__VU}`;
  const url = `${WS_URL}?boardId=${encodeURIComponent(BOARD_ID)}`;
  let seq = 0;

  const res = ws.connect(url, {}, (socket) => {
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'SYNC_HELLO', lastSeq: 0 }));

      // 20Hz volatile cursor updates
      socket.setInterval(() => {
        socket.send(
          JSON.stringify({
            type: 'PRESENCE',
            cursor: {
              x: Math.round(Math.random() * 1200),
              y: Math.round(Math.random() * 800),
            },
            activeTool: 'select',
            selectedIds: [],
          }),
        );
      }, 50);

      // 250ms CRDT op batch writes (active writers: first 10 VUs)
      if (__VU <= 10) {
        socket.setInterval(() => {
          seq += 1;
          const now = Date.now();
          const opId = `${vuId}-op-${seq}-${now}`;
          socket.send(
            JSON.stringify({
              type: 'OP_BATCH',
              ops: [
                {
                  opId,
                  clientId: vuId,
                  batchId: `${vuId}-b-${seq}`,
                  hlc: { ts: now, counter: seq, clientId: vuId },
                  elementId: `k6-node-${__VU}`,
                  kind: 'sticky',
                  field: 'x',
                  value: Math.round(100 + Math.random() * 900),
                },
              ],
            }),
          );
        }, 250);
      }
    });

    socket.on('message', (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === 'OP_BATCH' && Array.isArray(msg.ops) && msg.ops.length > 0) {
        const sentTs = msg.ops[0]?.hlc?.ts;
        if (typeof sentTs === 'number') {
          deltaFanoutMs.add(Math.max(0, Date.now() - sentTs));
        }
      }
    });

    socket.setTimeout(() => {
      socket.close();
    }, 28000);
  });

  check(res, { 'WebSocket upgraded (101)': (r) => r && r.status === 101 });
}
