import { z } from 'zod';

export const ARCH_KINDS = [
  'client',
  'cdn',
  'load_balancer',
  'api_gateway',
  'microservice',
  'worker_gpu',
  'sql_db',
  'nosql_db',
  'redis_cache',
  'message_queue',
  'object_storage',
  'vpc_group',
] as const;

export type ArchNodeKind = (typeof ARCH_KINDS)[number];

export const LAYOUT_MODES = ['layered_lr', 'layered_tb', 'grid_columns'] as const;
export type AiLayoutMode = (typeof LAYOUT_MODES)[number];

export const DIAGRAM_NODE_KINDS = [
  'client',
  'cdn',
  'load_balancer',
  'api_gateway',
  'microservice',
  'worker_gpu',
  'sql_db',
  'nosql_db',
  'redis_cache',
  'message_queue',
  'object_storage',
  'sticky',
  'rect',
  'diamond',
] as const;

export type DiagramNodeKind = (typeof DIAGRAM_NODE_KINDS)[number];

export const AiDiagramGroupSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(60),
  kind: z.enum(['vpc_group', 'frame']).default('vpc_group'),
  techTag: z.string().max(40).optional(),
  metric: z.string().max(32).optional(),
});

export const AiDiagramNodeSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(DIAGRAM_NODE_KINDS),
  label: z.string().min(1).max(120),
  techTag: z.string().max(40).optional(),
  metric: z.string().max(32).optional(),
  groupId: z.string().max(64).nullable().optional(),
  noteColor: z.string().max(16).optional(),
});

export const AiDiagramEdgeSchema = z.object({
  sourceId: z.string().min(1).max(64),
  targetId: z.string().min(1).max(64),
  label: z.string().max(40).optional(),
  animated: z.boolean().optional(),
  routing: z.enum(['curved', 'elbow', 'straight']).optional(),
});

export const AiDiagramGraphSchema = z.object({
  title: z.string().min(1).max(80),
  layoutMode: z.enum(LAYOUT_MODES).default('layered_lr'),
  groups: z.array(AiDiagramGroupSchema).max(8).default([]),
  nodes: z.array(AiDiagramNodeSchema).min(1).max(28),
  edges: z.array(AiDiagramEdgeSchema).max(40).default([]),
});

export type AiDiagramGraph = z.infer<typeof AiDiagramGraphSchema>;
export type AiDiagramGroup = z.infer<typeof AiDiagramGroupSchema>;
export type AiDiagramNode = z.infer<typeof AiDiagramNodeSchema>;
export type AiDiagramEdge = z.infer<typeof AiDiagramEdgeSchema>;

/**
 * Gemini Structured Output JSON schema (kept strictly within the supported
 * subset: type, description, enum, properties, required, items).
 */
export const DIAGRAM_RESPONSE_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  description: 'Semantic whiteboard diagram graph with zero pixel coordinates.',
  properties: {
    title: { type: 'string', description: 'Short 2-6 word diagram title.' },
    layoutMode: {
      type: 'string',
      enum: ['layered_lr', 'layered_tb', 'grid_columns'],
      description: 'Use layered_lr for architectures, layered_tb for flows/pipelines, grid_columns for Kanban/Retro/SWOT boards.',
    },
    groups: {
      type: 'array',
      description: 'Optional containers (vpc_group for cloud subnets, frame for board columns).',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          kind: { type: 'string', enum: ['vpc_group', 'frame'] },
          techTag: { type: 'string' },
          metric: { type: 'string' },
        },
        required: ['id', 'label', 'kind'],
      },
    },
    nodes: {
      type: 'array',
      description: 'Diagram nodes (architecture services, sticky notes, boxes, or decision diamonds).',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          kind: { type: 'string', enum: [...DIAGRAM_NODE_KINDS] },
          label: { type: 'string' },
          techTag: { type: 'string' },
          metric: { type: 'string' },
          groupId: { type: 'string' },
          noteColor: { type: 'string' },
        },
        required: ['id', 'kind', 'label'],
      },
    },
    edges: {
      type: 'array',
      description: 'Directed relationships between node IDs (leave empty for column boards).',
      items: {
        type: 'object',
        properties: {
          sourceId: { type: 'string' },
          targetId: { type: 'string' },
          label: { type: 'string' },
          animated: { type: 'boolean' },
          routing: { type: 'string', enum: ['curved', 'elbow', 'straight'] },
        },
        required: ['sourceId', 'targetId'],
      },
    },
  },
  required: ['title', 'layoutMode', 'groups', 'nodes', 'edges'],
};

function sanitizeId(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'node';
}

/**
 * Validates raw model output with Zod and strips duplicate IDs, dangling
 * group references, self-loops, and edges pointing at non-existent nodes so
 * deterministic ELK layout never crashes.
 */
export function sanitizeDiagramGraph(raw: unknown): AiDiagramGraph {
  const parsed = AiDiagramGraphSchema.parse(raw);

  const seenGroups = new Set<string>();
  const groups: AiDiagramGroup[] = [];
  for (const g of parsed.groups) {
    const id = sanitizeId(g.id);
    if (seenGroups.has(id)) continue;
    seenGroups.add(id);
    groups.push({ ...g, id });
  }

  const seenNodes = new Set<string>();
  const nodes: AiDiagramNode[] = [];
  for (const n of parsed.nodes) {
    const base = sanitizeId(n.id);
    let id = base;
    let suffix = 2;
    while (seenNodes.has(id)) {
      id = `${base}-${suffix}`;
      suffix += 1;
    }
    seenNodes.add(id);
    const rawGroup = n.groupId ? sanitizeId(n.groupId) : null;
    nodes.push({
      ...n,
      id,
      groupId: rawGroup && seenGroups.has(rawGroup) ? rawGroup : null,
    });
  }

  const seenEdges = new Set<string>();
  const edges: AiDiagramEdge[] = [];
  for (const e of parsed.edges) {
    const sourceId = sanitizeId(e.sourceId);
    const targetId = sanitizeId(e.targetId);
    if (sourceId === targetId) continue;
    if (!seenNodes.has(sourceId) || !seenNodes.has(targetId)) continue;
    const key = `${sourceId}->${targetId}:${e.label ?? ''}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    edges.push({ ...e, sourceId, targetId });
  }

  return {
    title: parsed.title.trim(),
    layoutMode: parsed.layoutMode,
    groups,
    nodes,
    edges,
  };
}
