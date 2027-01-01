import type { CRDTStore } from '@syncboard/crdt';

export type StarterTemplateId =
  | 'microservices'
  | 'rate-limiter'
  | 'sprint-retro'
  | 'system-design-canvas';

export interface StarterTemplateMeta {
  id: StarterTemplateId;
  title: string;
  category: 'Architecture' | 'Agile' | 'Interview';
  description: string;
}

export const STARTER_TEMPLATES: readonly StarterTemplateMeta[] = [
  {
    id: 'microservices',
    title: 'Microservices Architecture',
    category: 'Architecture',
    description: 'CDN, Load Balancer, VPC with API Gateway, services, Kafka, Redis & sharded Postgres.',
  },
  {
    id: 'rate-limiter',
    title: 'Distributed Rate Limiter',
    category: 'Architecture',
    description: 'Token-bucket API Gateway, Limiter Service, Redis sliding window & Postgres rules.',
  },
  {
    id: 'sprint-retro',
    title: '4-Column Sprint Retro',
    category: 'Agile',
    description: 'Went Well, Needs Polish, Blockers & Risks, and Action Items frames with stickies.',
  },
  {
    id: 'system-design-canvas',
    title: 'System Design Interview Canvas',
    category: 'Interview',
    description: '4 structured zones: Requirements, Capacity, Core Architecture & Tradeoffs.',
  },
] as const;

function nextTemplateOrigin(store: CRDTStore): { x: number; y: number } {
  const existing = store.getElements();
  if (existing.length === 0) return { x: 40, y: 60 };
  let minX = Infinity;
  let maxY = -Infinity;
  for (const el of existing) {
    if (el.kind === 'arrow' || el.kind === 'freehand') continue;
    const x = Number(el.props['x']?.value ?? 0);
    const y = Number(el.props['y']?.value ?? 0);
    const h = Number(el.props['height']?.value ?? 68);
    if (x < minX) minX = x;
    if (y + h > maxY) maxY = y + h;
  }
  return {
    x: Number.isFinite(minX) ? Math.round(minX) : 40,
    y: Number.isFinite(maxY) ? Math.round(maxY + 96) : 60,
  };
}

function addArrow(
  store: CRDTStore,
  id: string,
  batchId: string,
  src: string,
  srcPort: 'n' | 's' | 'e' | 'w',
  tgt: string,
  tgtPort: 'n' | 's' | 'e' | 'w',
  label: string,
  routing: 'curved' | 'elbow' | 'straight' = 'curved',
  animated = true,
): void {
  store.createElement({
    id,
    kind: 'arrow',
    batchId,
    recordUndo: true,
    props: {
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
      sourceId: src,
      sourcePort: srcPort,
      targetId: tgt,
      targetPort: tgtPort,
      routing,
      endArrow: true,
      animated,
      label,
      stroke: '#5a5e8a',
      strokeWidth: 2,
      strokeStyle: animated ? 'dashed' : 'solid',
    },
  });
}

/**
 * Inserts one of the 4 bundled zero-API offline starter templates as a single
 * atomic undoable CRDT batch with unique element IDs and non-overlapping layout.
 */
export function insertStarterTemplate(
  store: CRDTStore,
  templateId: StarterTemplateId,
): { batchId: string; elementIds: string[]; title: string } {
  const run = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const batchId = `tpl-${templateId}-${run}`;
  const origin = nextTemplateOrigin(store);
  const ox = origin.x;
  const oy = origin.y;
  const elementIds: string[] = [];

  const track = (id: string) => {
    elementIds.push(id);
    return id;
  };

  if (templateId === 'microservices') {
    const vpc = track(`ms-${run}-vpc`);
    store.createElement({
      id: vpc,
      kind: 'arch_node',
      batchId,
      recordUndo: true,
      props: {
        archKind: 'vpc_group',
        x: ox + 510,
        y: oy,
        width: 890,
        height: 410,
        label: 'Production VPC',
        techTag: 'Private Subnet',
        metric: 'Multi-AZ',
      },
    });

    const nodes = [
      { key: 'cdn', archKind: 'cdn', x: ox, y: oy + 110, label: 'Edge CDN', techTag: 'Static + Cache', metric: '97% HIT' },
      { key: 'lb', archKind: 'load_balancer', x: ox + 250, y: oy + 110, label: 'Load Balancer', techTag: 'L7 Envoy', metric: 'TLS 1.3' },
      { key: 'gw', archKind: 'api_gateway', x: ox + 550, y: oy + 110, label: 'API Gateway', techTag: 'JWT + Quota', metric: '429 Guard' },
      { key: 'auth', archKind: 'microservice', x: ox + 840, y: oy + 46, label: 'Auth Service', techTag: 'Argon2 / JWT', metric: 'p95 16ms' },
      { key: 'order', archKind: 'microservice', x: ox + 840, y: oy + 150, label: 'Order Service', techTag: 'Node.js 22', metric: 'p95 14ms' },
      { key: 'mq', archKind: 'message_queue', x: ox + 840, y: oy + 266, label: 'Event Stream', techTag: 'Kafka / SQS', metric: '50k msg/s' },
      { key: 'redis', archKind: 'redis_cache', x: ox + 1150, y: oy + 46, label: 'Redis Cache', techTag: 'Cluster', metric: 'p99 1.6ms' },
      { key: 'db', archKind: 'sql_db', x: ox + 1150, y: oy + 150, label: 'Sharded SQL', techTag: 'Postgres 16', metric: 'Multi-AZ' },
      { key: 'worker', archKind: 'worker_gpu', x: ox + 1150, y: oy + 266, label: 'Billing Worker', techTag: 'Async Jobs', metric: 'DLQ Safe' },
      { key: 's3', archKind: 'object_storage', x: ox + 250, y: oy + 266, label: 'Object Storage', techTag: 'S3 / R2', metric: 'Assets' },
    ];
    for (const n of nodes) {
      store.createElement({
        id: track(`ms-${run}-${n.key}`),
        kind: 'arch_node',
        batchId,
        recordUndo: true,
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

    const id = (k: string) => `ms-${run}-${k}`;
    addArrow(store, track(`ms-${run}-e1`), batchId, id('cdn'), 'e', id('lb'), 'w', 'HTTPS');
    addArrow(store, track(`ms-${run}-e2`), batchId, id('cdn'), 's', id('s3'), 'w', 'Origin', 'elbow', false);
    addArrow(store, track(`ms-${run}-e3`), batchId, id('lb'), 'e', id('gw'), 'w', 'Forward');
    addArrow(store, track(`ms-${run}-e4`), batchId, id('gw'), 'e', id('auth'), 'w', 'Verify');
    addArrow(store, track(`ms-${run}-e5`), batchId, id('gw'), 'e', id('order'), 'w', 'Route');
    addArrow(store, track(`ms-${run}-e6`), batchId, id('auth'), 'e', id('redis'), 'w', 'Session');
    addArrow(store, track(`ms-${run}-e7`), batchId, id('order'), 'e', id('db'), 'w', 'Write', 'curved', false);
    addArrow(store, track(`ms-${run}-e8`), batchId, id('order'), 's', id('mq'), 'n', 'Emit');
    addArrow(store, track(`ms-${run}-e9`), batchId, id('mq'), 'e', id('worker'), 'w', 'Consume');
    return { batchId, elementIds, title: 'Microservices Architecture' };
  }

  if (templateId === 'rate-limiter') {
    store.createElement({
      id: track(`rl-${run}-vpc`),
      kind: 'arch_node',
      batchId,
      recordUndo: true,
      props: {
        archKind: 'vpc_group',
        x: ox + 256,
        y: oy,
        width: 636,
        height: 360,
        label: 'Production VPC',
        techTag: 'Private Subnet',
        metric: 'us-east-1',
      },
    });
    const nodes = [
      { key: 'client', archKind: 'client', x: ox, y: oy + 94, label: 'Web Client', techTag: 'Browser / iOS', metric: '10k RPS' },
      { key: 'gw', archKind: 'api_gateway', x: ox + 300, y: oy + 94, label: 'API Gateway', techTag: 'Token Bucket', metric: '429 Guard' },
      { key: 'lim', archKind: 'microservice', x: ox + 648, y: oy + 94, label: 'Limiter Service', techTag: 'Node.js 22', metric: 'p95 11ms' },
      { key: 'pg', archKind: 'sql_db', x: ox + 300, y: oy + 252, label: 'Postgres Rules', techTag: 'Postgres 16', metric: 'Read Replica' },
      { key: 'redis', archKind: 'redis_cache', x: ox + 648, y: oy + 252, label: 'Redis Cache', techTag: 'Sliding Window', metric: 'p99 1.8ms' },
    ];
    for (const n of nodes) {
      store.createElement({
        id: track(`rl-${run}-${n.key}`),
        kind: 'arch_node',
        batchId,
        recordUndo: true,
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
    store.createElement({
      id: track(`rl-${run}-note`),
      kind: 'sticky',
      batchId,
      recordUndo: true,
      props: {
        x: ox + 2,
        y: oy + 230,
        width: 192,
        height: 124,
        rotation: -0.03,
        noteColor: '#ffe45c',
        text: 'Fail open with a local token bucket if Redis goes down. Return 429 + Retry-After header.',
      },
    });
    const id = (k: string) => `rl-${run}-${k}`;
    addArrow(store, track(`rl-${run}-e1`), batchId, id('client'), 'e', id('gw'), 'w', 'HTTPS');
    addArrow(store, track(`rl-${run}-e2`), batchId, id('gw'), 'e', id('lim'), 'w', 'Check Quota');
    addArrow(store, track(`rl-${run}-e3`), batchId, id('lim'), 's', id('redis'), 'n', 'INCR');
    addArrow(store, track(`rl-${run}-e4`), batchId, id('gw'), 's', id('pg'), 'n', 'Load Rules', 'elbow', false);
    return { batchId, elementIds, title: 'Distributed Rate Limiter' };
  }

  if (templateId === 'sprint-retro') {
    const columns = [
      { key: 'well', title: 'Went Well', color: '#c7f9e8', cards: ['Sub-40ms CRDT sync live', 'Zero-login guest demo flow'] },
      { key: 'polish', title: 'Needs Polish', color: '#ffe45c', cards: ['Add mobile pinch-zoom hints', 'Tighten bundle splitting'] },
      { key: 'blockers', title: 'Blockers & Risks', color: '#ffd6d6', cards: ['Safari audio autoplay quirks', 'TURN relay cost guardrails'] },
      { key: 'actions', title: 'Action Items', color: '#dbeafe', cards: ['Run k6 50-peer load test', 'Write deploy runbook & README'] },
    ];
    columns.forEach((col, cIdx) => {
      const fx = ox + cIdx * 284;
      store.createElement({
        id: track(`sr-${run}-f-${col.key}`),
        kind: 'frame',
        batchId,
        recordUndo: true,
        props: {
          x: fx,
          y: oy,
          width: 256,
          height: 332,
          title: col.title,
          fill: 'rgba(247, 248, 252, 0.78)',
          stroke: '#cfd3e6',
        },
      });
      col.cards.forEach((text, rIdx) => {
        store.createElement({
          id: track(`sr-${run}-c-${col.key}-${rIdx}`),
          kind: 'sticky',
          batchId,
          recordUndo: true,
          props: {
            x: fx + 18,
            y: oy + 52 + rIdx * 124,
            width: 220,
            height: 108,
            rotation: (rIdx - 0.5) * 0.012,
            noteColor: col.color,
            text,
          },
        });
      });
    });
    return { batchId, elementIds, title: '4-Column Sprint Retro' };
  }

  // 'system-design-canvas'
  const zones = [
    { key: 'req', title: '1. Requirements & SLOs', x: ox, y: oy, w: 300, h: 250, color: '#dbeafe', notes: ['Functional: Core user journeys & APIs', 'Non-functional: p99 < 150ms, 99.95% SLA'] },
    { key: 'cap', title: '2. Capacity Estimation', x: ox + 332, y: oy, w: 300, h: 250, color: '#e5dbff', notes: ['DAU / Peak QPS / Read:Write ratio', 'Storage & bandwidth over 5 years'] },
    { key: 'trade', title: '4. Bottlenecks & Tradeoffs', x: ox + 664, y: oy, w: 300, h: 250, color: '#ffe45c', notes: ['Hot-key caching, backpressure & retries', 'Consistency vs availability tradeoffs'] },
  ];
  zones.forEach((z) => {
    store.createElement({
      id: track(`sd-${run}-f-${z.key}`),
      kind: 'frame',
      batchId,
      recordUndo: true,
      props: {
        x: z.x,
        y: z.y,
        width: z.w,
        height: z.h,
        title: z.title,
        fill: 'rgba(247, 248, 252, 0.78)',
        stroke: '#cfd3e6',
      },
    });
    z.notes.forEach((text, i) => {
      store.createElement({
        id: track(`sd-${run}-n-${z.key}-${i}`),
        kind: 'sticky',
        batchId,
        recordUndo: true,
        props: {
          x: z.x + 18,
          y: z.y + 48 + i * 96,
          width: z.w - 36,
          height: 82,
          noteColor: z.color,
          text,
        },
      });
    });
  });

  store.createElement({
    id: track(`sd-${run}-arch-vpc`),
    kind: 'arch_node',
    batchId,
    recordUndo: true,
    props: {
      archKind: 'vpc_group',
      x: ox,
      y: oy + 286,
      width: 964,
      height: 196,
      label: '3. Core Architecture',
      techTag: 'Sketch & connect components',
      metric: 'Live Editable',
    },
  });

  const skel = [
    { key: 'client', archKind: 'client', x: ox + 36, y: oy + 364, label: 'Client', techTag: 'Web / Mobile', metric: 'Peak QPS' },
    { key: 'gw', archKind: 'api_gateway', x: ox + 276, y: oy + 364, label: 'API Gateway', techTag: 'Auth / Rate', metric: 'p99 6ms' },
    { key: 'svc', archKind: 'microservice', x: ox + 516, y: oy + 364, label: 'App Service', techTag: 'Stateless', metric: 'Auto-scale' },
    { key: 'db', archKind: 'sql_db', x: ox + 748, y: oy + 364, label: 'Primary DB', techTag: 'Postgres / NoSQL', metric: 'Replicated' },
  ];
  skel.forEach((n) => {
    store.createElement({
      id: track(`sd-${run}-${n.key}`),
      kind: 'arch_node',
      batchId,
      recordUndo: true,
      props: {
        archKind: n.archKind,
        x: n.x,
        y: n.y,
        width: 184,
        height: 68,
        label: n.label,
        techTag: n.techTag,
        metric: n.metric,
      },
    });
  });
  const id = (k: string) => `sd-${run}-${k}`;
  addArrow(store, track(`sd-${run}-e1`), batchId, id('client'), 'e', id('gw'), 'w', 'HTTPS');
  addArrow(store, track(`sd-${run}-e2`), batchId, id('gw'), 'e', id('svc'), 'w', 'Route');
  addArrow(store, track(`sd-${run}-e3`), batchId, id('svc'), 'e', id('db'), 'w', 'Query', 'curved', false);
  return { batchId, elementIds, title: 'System Design Interview Canvas' };
}
