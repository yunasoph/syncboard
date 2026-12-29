import type { ArchNodeKind } from '../canvas/types';

export type ArchCategory =
  | 'Edge & Traffic'
  | 'Compute & Logic'
  | 'Data & State'
  | 'Infrastructure';

export interface ArchNodeDefinition {
  kind: ArchNodeKind;
  title: string;
  shortLabel: string;
  category: ArchCategory;
  color: string;
  tintLight: string;
  tintDark: string;
  defaultTechTag: string;
  defaultMetric: string;
  defaultWidth: number;
  defaultHeight: number;
  isContainer?: boolean;
  /** SVG path strings drawn in a 24x24 viewBox (stroke style). */
  iconPaths: string[];
}

export const ARCH_CATEGORIES: readonly ArchCategory[] = [
  'Edge & Traffic',
  'Compute & Logic',
  'Data & State',
  'Infrastructure',
];

export const ARCH_NODE_CATALOG: readonly ArchNodeDefinition[] = [
  {
    kind: 'client',
    title: 'Client',
    shortLabel: 'Web / Mobile',
    category: 'Edge & Traffic',
    color: '#4655f5',
    tintLight: '#eef0ff',
    tintDark: '#262d66',
    defaultTechTag: 'Web / iOS',
    defaultMetric: '10k RPS',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: ['M3 5h18v11H3z', 'M8 20h8', 'M12 16v4'],
  },
  {
    kind: 'cdn',
    title: 'CDN',
    shortLabel: 'Edge Cache',
    category: 'Edge & Traffic',
    color: '#0ea5e9',
    tintLight: '#e0f2fe',
    tintDark: '#16354d',
    defaultTechTag: 'Cloudflare',
    defaultMetric: '98% HIT',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: [
      'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
      'M3.6 9h16.8',
      'M3.6 15h16.8',
      'M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9s1.3-6.3 3.8-9z',
    ],
  },
  {
    kind: 'load_balancer',
    title: 'Load Balancer',
    shortLabel: 'Traffic Split',
    category: 'Edge & Traffic',
    color: '#6366f1',
    tintLight: '#e0e7ff',
    tintDark: '#272c5e',
    defaultTechTag: 'L7 Envoy',
    defaultMetric: 'p99 4ms',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: [
      'M4 12h6',
      'M10 12l4-6h6',
      'M10 12h10',
      'M10 12l4 6h6',
      'M18 4l2 2-2 2',
      'M18 10l2 2-2 2',
      'M18 16l2 2-2 2',
    ],
  },
  {
    kind: 'api_gateway',
    title: 'API Gateway',
    shortLabel: 'Auth & Rate',
    category: 'Edge & Traffic',
    color: '#8b5cf6',
    tintLight: '#f3e8ff',
    tintDark: '#35265c',
    defaultTechTag: 'Token Gate',
    defaultMetric: '429 Guard',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: [
      'M4 8h13l-4-4',
      'M20 16H7l4 4',
    ],
  },
  {
    kind: 'microservice',
    title: 'Microservice',
    shortLabel: 'Stateless API',
    category: 'Compute & Logic',
    color: '#0fae86',
    tintLight: '#e1f8f1',
    tintDark: '#163c35',
    defaultTechTag: 'Node.js 22',
    defaultMetric: 'p95 14ms',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: [
      'M12 3l8 4.5v9L12 21l-8-4.5v-9z',
      'M4 7.5l8 4.5 8-4.5',
      'M12 12v9',
    ],
  },
  {
    kind: 'worker_gpu',
    title: 'Worker / GPU',
    shortLabel: 'Async Compute',
    category: 'Compute & Logic',
    color: '#ec4899',
    tintLight: '#fce7f3',
    tintDark: '#471e38',
    defaultTechTag: 'CUDA Pool',
    defaultMetric: '8x A10G',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: [
      'M7 7h10v10H7z',
      'M10 10h4v4h-4z',
      'M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
    ],
  },
  {
    kind: 'sql_db',
    title: 'SQL DB',
    shortLabel: 'Relational',
    category: 'Data & State',
    color: '#d97706',
    tintLight: '#fef3c7',
    tintDark: '#453118',
    defaultTechTag: 'Postgres 16',
    defaultMetric: 'Multi-AZ',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: [
      'M5 6c0-2.2 3.1-3.5 7-3.5s7 1.3 7 3.5-3.1 3.5-7 3.5S5 8.2 5 6z',
      'M5 6v12c0 2.2 3.1 3.5 7 3.5s7-1.3 7-3.5V6',
      'M5 12c0 2.2 3.1 3.5 7 3.5s7-1.3 7-3.5',
    ],
  },
  {
    kind: 'nosql_db',
    title: 'NoSQL DB',
    shortLabel: 'Document / KV',
    category: 'Data & State',
    color: '#f59e0b',
    tintLight: '#fef9c3',
    tintDark: '#423717',
    defaultTechTag: 'Mongo Atlas',
    defaultMetric: 'Sharded',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: [
      'M12 3L4 7.5 12 12l8-4.5z',
      'M4 12l8 4.5 8-4.5',
      'M4 16.5L12 21l8-4.5',
    ],
  },
  {
    kind: 'redis_cache',
    title: 'Redis Cache',
    shortLabel: 'In-Memory',
    category: 'Data & State',
    color: '#ff6b6b',
    tintLight: '#ffe8e8',
    tintDark: '#4a2125',
    defaultTechTag: 'Redis Cluster',
    defaultMetric: 'p99 1.8ms',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: ['M13 3L5 14h6l-1 7 9-12h-6z'],
  },
  {
    kind: 'message_queue',
    title: 'Message Queue',
    shortLabel: 'Event Stream',
    category: 'Data & State',
    color: '#9b5cf6',
    tintLight: '#f3e8ff',
    tintDark: '#362357',
    defaultTechTag: 'Kafka / SQS',
    defaultMetric: '50k msg/s',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: ['M4 7h12', 'M4 12h16', 'M4 17h12', 'M17 5l3 2-3 2', 'M17 15l3 2-3 2'],
  },
  {
    kind: 'object_storage',
    title: 'Object Storage',
    shortLabel: 'Blob / Media',
    category: 'Infrastructure',
    color: '#14b8a6',
    tintLight: '#ccfbf1',
    tintDark: '#163a39',
    defaultTechTag: 'S3 / R2',
    defaultMetric: '11-9s Dur.',
    defaultWidth: 196,
    defaultHeight: 68,
    iconPaths: ['M3 7h18v12H3z', 'M3 7l3-3h12l3 3', 'M9 12h6'],
  },
  {
    kind: 'vpc_group',
    title: 'VPC Group',
    shortLabel: 'Private Subnet',
    category: 'Infrastructure',
    color: '#64748b',
    tintLight: 'rgba(100, 116, 139, 0.08)',
    tintDark: 'rgba(148, 163, 184, 0.10)',
    defaultTechTag: 'Private VPC',
    defaultMetric: 'us-east-1',
    defaultWidth: 420,
    defaultHeight: 260,
    isContainer: true,
    iconPaths: [
      'M5 5h14v14H5z',
      'M8 5V3M16 5V3M8 21v-2M16 21v-2M5 8H3M5 16H3M21 8h-2M21 16h-2',
    ],
  },
];

export const ARCH_NODE_MAP: Readonly<Record<ArchNodeKind, ArchNodeDefinition>> = Object.fromEntries(
  ARCH_NODE_CATALOG.map((def) => [def.kind, def]),
) as Record<ArchNodeKind, ArchNodeDefinition>;
