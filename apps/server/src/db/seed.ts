import { computeBoardHash, CRDTStore, type CRDTElement, type CRDTOp } from '@syncboard/crdt';
import type { BoardDoc, BoardOpDoc, ServerStorage } from './types.js';

export function buildRateLimiterData(): { elements: CRDTElement[]; ops: CRDTOp[] } {
  const store = new CRDTStore('seed-server', { now: () => 1_700_000_000_000 });
  const batchId = 'starter-rate-limiter';

  store.createElement({
    id: 'vpc-core',
    kind: 'arch_node',
    zIndex: 'a0',
    batchId,
    recordUndo: false,
    props: {
      archKind: 'vpc_group',
      x: 220,
      y: 26,
      width: 636,
      height: 360,
      label: 'Production VPC',
      techTag: 'Private Subnet',
      metric: 'us-east-1',
    },
  });

  const nodes = [
    { id: 'node-client', archKind: 'client', x: -36, y: 120, label: 'Web Client', techTag: 'Browser / iOS', metric: '10k RPS', zIndex: 'a1' },
    { id: 'node-gateway', archKind: 'api_gateway', x: 264, y: 120, label: 'API Gateway', techTag: 'Token Bucket', metric: '429 Guard', zIndex: 'a2' },
    { id: 'node-limiter', archKind: 'microservice', x: 612, y: 120, label: 'Limiter Service', techTag: 'Node.js 22', metric: 'p95 11ms', zIndex: 'a3' },
    { id: 'node-postgres', archKind: 'sql_db', x: 264, y: 278, label: 'Postgres Rules', techTag: 'Postgres 16', metric: 'Read Replica', zIndex: 'a4' },
    { id: 'node-redis', archKind: 'redis_cache', x: 612, y: 278, label: 'Redis Cache', techTag: 'Sliding Window', metric: 'p99 1.8ms', zIndex: 'a5' },
  ];

  for (const n of nodes) {
    store.createElement({
      id: n.id,
      kind: 'arch_node',
      zIndex: n.zIndex,
      batchId,
      recordUndo: false,
      props: {
        archKind: n.archKind,
        x: n.x,
        y: n.y,
        width: 196,
        height: 68,
        label: n.label,
        techTag: n.techTag,
        metric: n.metric,
      },
    });
  }

  const edges: Array<{
    id: string;
    src: string;
    srcPort: 'e' | 's';
    tgt: string;
    tgtPort: 'w' | 'n';
    routing: 'curved' | 'elbow';
    animated: boolean;
    label: string;
    zIndex: string;
  }> = [
    { id: 'edge-1', src: 'node-client', srcPort: 'e', tgt: 'node-gateway', tgtPort: 'w', routing: 'curved', animated: true, label: 'HTTPS', zIndex: 'a6' },
    { id: 'edge-2', src: 'node-gateway', srcPort: 'e', tgt: 'node-limiter', tgtPort: 'w', routing: 'curved', animated: true, label: 'Check Quota', zIndex: 'a7' },
    { id: 'edge-3', src: 'node-limiter', srcPort: 's', tgt: 'node-redis', tgtPort: 'n', routing: 'curved', animated: true, label: 'INCR', zIndex: 'a8' },
    { id: 'edge-4', src: 'node-gateway', srcPort: 's', tgt: 'node-postgres', tgtPort: 'n', routing: 'elbow', animated: false, label: 'Load Rules', zIndex: 'a9' },
  ];

  for (const e of edges) {
    store.createElement({
      id: e.id,
      kind: 'arrow',
      zIndex: e.zIndex,
      batchId,
      recordUndo: false,
      props: {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
        sourceId: e.src,
        sourcePort: e.srcPort,
        targetId: e.tgt,
        targetPort: e.tgtPort,
        routing: e.routing,
        endArrow: true,
        animated: e.animated,
        label: e.label,
        stroke: '#5a5e8a',
        strokeWidth: 2,
        strokeStyle: e.animated ? 'dashed' : 'solid',
      },
    });
  }

  store.createElement({
    id: 'sticky-fallback',
    kind: 'sticky',
    zIndex: 'aA',
    batchId,
    recordUndo: false,
    props: {
      x: -34,
      y: 256,
      width: 192,
      height: 124,
      rotation: -0.04,
      noteColor: '#ffe45c',
      text: 'Fail open with a local token bucket if Redis goes down. Return 429 + Retry-After header.',
    },
  });

  return {
    elements: store.getSnapshot(),
    ops: [...store.getOpLog()],
  };
}

export function buildRateLimiterSnapshot(): CRDTElement[] {
  return buildRateLimiterData().elements;
}

export function buildSprintData(): { elements: CRDTElement[]; ops: CRDTOp[] } {
  const store = new CRDTStore('seed-sprint', { now: () => 1_700_000_000_000 });
  const batchId = 'starter-sprint';
  const cols = [
    { title: 'To do', stroke: '#3b82f6', fill: '#eff6ff', card: 'Finalize login UX' },
    { title: 'Doing', stroke: '#e08a00', fill: '#fffbeb', card: 'Wire WebSocket sync' },
    { title: 'Done', stroke: '#1f9d55', fill: '#f0fdf4', card: 'Ship CRDT core' },
  ];
  cols.forEach((c, i) => {
    const x = 60 + i * 240;
    store.createElement({
      id: `kb-col-${i}`,
      kind: 'rect',
      batchId,
      recordUndo: false,
      props: { x, y: 80, width: 210, height: 320, cornerRadius: 14, stroke: c.stroke, fill: c.fill, strokeWidth: 2 },
    });
    store.createElement({
      id: `kb-title-${i}`,
      kind: 'text',
      batchId,
      recordUndo: false,
      props: { x: x + 18, y: 96, width: 170, height: 32, fontSize: 18, stroke: '#1b1d4d', text: c.title },
    });
    store.createElement({
      id: `kb-card-${i}`,
      kind: 'sticky',
      batchId,
      recordUndo: false,
      props: { x: x + 16, y: 146, width: 178, height: 92, noteColor: '#ffe45c', text: c.card },
    });
  });
  return {
    elements: store.getSnapshot(),
    ops: [...store.getOpLog()],
  };
}

export function buildProductLaunchBrainstormData(): { elements: CRDTElement[]; ops: CRDTOp[] } {
  const store = new CRDTStore('seed-brainstorm', { now: () => 1_700_000_000_000 });
  const batchId = 'starter-brainstorm';

  const frames = [
    { id: 'frame-hook', title: '1. Positioning & Hook', x: 40, y: 60, w: 280, h: 360 },
    { id: 'frame-channels', title: '2. Launch Channels', x: 360, y: 60, w: 280, h: 360 },
    { id: 'frame-checklist', title: '3. Ship Checklist', x: 680, y: 60, w: 280, h: 360 },
  ];
  frames.forEach((f) => {
    store.createElement({
      id: f.id,
      kind: 'frame',
      batchId,
      recordUndo: false,
      props: {
        x: f.x,
        y: f.y,
        width: f.w,
        height: f.h,
        title: f.title,
        fill: 'rgba(247, 248, 252, 0.78)',
        stroke: '#cfd3e6',
      },
    });
  });

  const stickies = [
    { id: 'sticky-hook', x: 64, y: 120, color: '#ffe45c', rot: -0.025, text: 'Headline: "Sketch while you speak — local-first whiteboard with zero lag."' },
    { id: 'sticky-demo', x: 64, y: 266, color: '#dbeafe', rot: 0.018, text: '45s silent demo: Chaos partition heal -> Time-Travel -> Pin fly-to -> AI layout.' },
    { id: 'sticky-hn', x: 384, y: 120, color: '#c7f9e8', rot: 0.014, text: 'Show HN post with open fuzz test & 50-peer WebSocket latency numbers.' },
    { id: 'sticky-x', x: 384, y: 266, color: '#e5dbff', rot: -0.02, text: 'Short GIF thread comparing R-tree culling at 1,500 objects vs full scan.' },
    { id: 'sticky-bench', x: 704, y: 120, color: '#ffd6d6', rot: 0.016, text: 'Run k6 WS fan-out benchmark and lock p95 < 40ms SLO.' },
    { id: 'sticky-atlas', x: 704, y: 266, color: '#c7f9e8', rot: -0.015, text: 'Enable daily /health watchdog ping to keep MongoDB Atlas M0 active.' },
  ];
  stickies.forEach((s) => {
    store.createElement({
      id: s.id,
      kind: 'sticky',
      batchId,
      recordUndo: false,
      props: {
        x: s.x,
        y: s.y,
        width: 232,
        height: 122,
        rotation: s.rot,
        noteColor: s.color,
        text: s.text,
      },
    });
  });

  // Freehand ink accents (underline & curved sketch highlight)
  store.createElement({
    id: 'sketch-underline',
    kind: 'freehand',
    batchId,
    recordUndo: false,
    props: {
      stroke: '#c9324a',
      strokeWidth: 4,
      highlighter: false,
      points: [
        [58, 448], [130, 442], [210, 450], [290, 444], [350, 448],
      ],
    },
  });
  store.createElement({
    id: 'sketch-highlight',
    kind: 'freehand',
    batchId,
    recordUndo: false,
    props: {
      stroke: '#4438d6',
      strokeWidth: 3,
      highlighter: false,
      points: [
        [692, 442], [755, 454], [835, 446], [912, 452], [952, 444],
      ],
    },
  });

  // Magnetic connectors linking launch narrative across frames
  const links: Array<{ id: string; src: string; tgt: string; label: string; z: string }> = [
    { id: 'bs-edge-1', src: 'sticky-hook', tgt: 'sticky-hn', label: 'Lead with', z: 'd0' },
    { id: 'bs-edge-2', src: 'sticky-hn', tgt: 'sticky-bench', label: 'Proof', z: 'd1' },
  ];
  for (const e of links) {
    store.createElement({
      id: e.id,
      kind: 'arrow',
      batchId,
      recordUndo: false,
      props: {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
        sourceId: e.src,
        sourcePort: 'e',
        targetId: e.tgt,
        targetPort: 'w',
        routing: 'curved',
        endArrow: true,
        animated: true,
        label: e.label,
        stroke: '#5a5e8a',
        strokeWidth: 2,
        strokeStyle: 'dashed',
      },
    });
  }

  return {
    elements: store.getSnapshot(),
    ops: [...store.getOpLog()],
  };
}

export function buildProductLaunchBrainstormSnapshot(): CRDTElement[] {
  return buildProductLaunchBrainstormData().elements;
}

export function buildChaosPlaygroundData(): { elements: CRDTElement[]; ops: CRDTOp[] } {
  return { elements: [], ops: [] };
}

export function buildSprintSnapshot(): CRDTElement[] {
  return buildSprintData().elements;
}

export async function seedDefaultDemoBoards(storage: ServerStorage): Promise<void> {
  const demos: Array<{
    slug: string;
    title: string;
    starter: BoardDoc['starter'];
    build: () => { elements: CRDTElement[]; ops: CRDTOp[] };
  }> = [
    {
      slug: 'SYNC-3KQ8M',
      title: 'Distributed Rate Limiter Architecture',
      starter: 'rate-limiter',
      build: buildRateLimiterData,
    },
    {
      slug: 'SYNC-4PL8B',
      title: 'Product Launch Brainstorm',
      starter: 'brainstorm',
      build: buildProductLaunchBrainstormData,
    },
    {
      slug: 'SYNC-9CH0S',
      title: 'Blank Chaos Playground',
      starter: 'blank',
      build: buildChaosPlaygroundData,
    },
  ];

  for (const demo of demos) {
    const existing = await storage.findBoardBySlug(demo.slug);
    if (existing) continue;

    const now = new Date();
    const { elements, ops } = demo.build();
    const board: BoardDoc = {
      _id: `board-${demo.slug}`,
      slug: demo.slug,
      title: demo.title,
      ownerId: 'system-demo',
      isPublicDemo: true,
      visibility: 'PUBLIC_EDIT',
      starter: demo.starter,
      members: [],
      joinRequests: [],
      latestSeq: ops.length,
      lastCompactedSeq: 0,
      updatedAt: now,
      createdAt: now,
    };
    await storage.createBoard(board);
    if (ops.length > 0) {
      const opDocs: BoardOpDoc[] = ops.map((op, idx) => ({
        ...op,
        _id: `${board._id}:${op.opId}`,
        boardId: board._id,
        seq: idx + 1,
        createdAt: new Date(now.getTime() + idx),
      }));
      await storage.insertOps(opDocs);
    }
    await storage.insertSnapshot({
      _id: `snap-${demo.slug}-0`,
      boardId: board._id,
      seq: 0,
      stateHash: computeBoardHash(elements),
      elements,
      createdAt: now,
    });

    if (demo.slug === 'SYNC-3KQ8M') {
      const baseTime = now.getTime() - 120_000;
      await storage.insertChatMessage({
        _id: `${board._id}:seed-chat-1`,
        boardId: board._id,
        messageId: 'seed-chat-1',
        senderId: 'seed-priya',
        senderName: 'Priya',
        senderColor: '#c9324a',
        recipient: 'Everyone',
        text: 'Should @Everyone make Redis fail open with a local token bucket?',
        mentions: ['Everyone'],
        viewportPin: {
          elementId: 'node-redis',
          label: 'Pin: Redis Cache',
          x: 710,
          y: 312,
          zoom: 1.25,
        },
        createdAt: new Date(baseTime),
      });
      await storage.insertChatMessage({
        _id: `${board._id}:seed-chat-2`,
        boardId: board._id,
        messageId: 'seed-chat-2',
        senderId: 'seed-arjun',
        senderName: 'Arjun',
        senderColor: '#1f9d55',
        recipient: 'Everyone',
        text: "Agreed @Priya — let's keep rule reloads async from Postgres.",
        mentions: ['Priya'],
        viewportPin: {
          elementId: 'node-postgres',
          label: 'Pin: Postgres Rules',
          x: 362,
          y: 312,
          zoom: 1.25,
        },
        createdAt: new Date(baseTime + 45_000),
      });
    } else if (demo.slug === 'SYNC-4PL8B') {
      const baseTime = now.getTime() - 90_000;
      await storage.insertChatMessage({
        _id: `${board._id}:seed-bs-1`,
        boardId: board._id,
        messageId: 'seed-bs-1',
        senderId: 'seed-maya',
        senderName: 'Maya',
        senderColor: '#4438d6',
        recipient: 'Everyone',
        text: 'Love the hero tagline @Everyone — let us keep the demo video under 45 seconds.',
        mentions: ['Everyone'],
        viewportPin: {
          elementId: 'sticky-hook',
          label: 'Pin: Positioning Hook',
          x: 180,
          y: 181,
          zoom: 1.2,
        },
        createdAt: new Date(baseTime),
      });
      await storage.insertChatMessage({
        _id: `${board._id}:seed-bs-2`,
        boardId: board._id,
        messageId: 'seed-bs-2',
        senderId: 'seed-arjun',
        senderName: 'Arjun',
        senderColor: '#1f9d55',
        recipient: 'Everyone',
        text: 'Benchmark results go right into @Maya launch checklist card.',
        mentions: ['Maya'],
        viewportPin: {
          elementId: 'frame-checklist',
          label: 'Pin: Ship Checklist',
          x: 820,
          y: 240,
          zoom: 1.15,
        },
        createdAt: new Date(baseTime + 30_000),
      });
    } else if (demo.slug === 'SYNC-9CH0S') {
      await storage.insertChatMessage({
        _id: `${board._id}:seed-chaos-1`,
        boardId: board._id,
        messageId: 'seed-chaos-1',
        senderId: 'seed-syncboard',
        senderName: 'SyncBoard',
        senderColor: '#4438d6',
        recipient: 'Everyone',
        text: 'Blank playground ready @Everyone — click Chaos in the top bar to split into Peer A and Peer B, disconnect, edit concurrently, then Reconnect.',
        mentions: ['Everyone'],
        viewportPin: null,
        createdAt: now,
      });
    }
  }
}
