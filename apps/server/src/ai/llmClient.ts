import { GoogleGenAI } from '@google/genai';
import type { ServerConfig } from '../config.js';
import {
  DIAGRAM_RESPONSE_JSON_SCHEMA,
  sanitizeDiagramGraph,
  type AiDiagramGraph,
} from './schema.js';

export interface AiGenerationOutput {
  graph: AiDiagramGraph;
  promptTokens: number;
  completionTokens: number;
  provider: 'gemini' | 'template-fallback';
}

export interface AiGraphGenerator {
  generate(prompt: string): Promise<AiGenerationOutput>;
}

const SYSTEM_INSTRUCTION = [
  'You design clean, accurate, editable whiteboard diagrams as semantic graphs.',
  'Never output pixel coordinates or layout positions — only semantic groups, nodes, and edges.',
  'Choose layoutMode:',
  '- "layered_lr" for system architectures and distributed services.',
  '- "layered_tb" for vertical pipelines, decision flows, or CI/CD stages.',
  '- "grid_columns" for Kanban boards, Sprint Retrospectives, or SWOT grids (put sticky cards inside frame groups and leave edges empty).',
  'Keep labels concise (2-4 words for arch nodes, short punchy phrases for sticky notes).',
  'Include realistic techTag and metric values on architecture nodes (e.g. "Postgres 16", "p99 2ms").',
  'Limit diagrams to 4-12 nodes for clarity and readability.',
].join('\n');

export function buildHeuristicSemanticGraph(prompt: string): AiDiagramGraph {
  const p = prompt.toLowerCase();

  if (p.includes('retro') || p.includes('kanban') || p.includes('swot') || p.includes('sprint')) {
    return sanitizeDiagramGraph({
      title: p.includes('swot') ? 'SWOT Analysis' : p.includes('kanban') ? 'Sprint Kanban Board' : 'Sprint Retrospective',
      layoutMode: 'grid_columns',
      groups: p.includes('swot')
        ? [
            { id: 's', label: 'Strengths', kind: 'frame' },
            { id: 'w', label: 'Weaknesses', kind: 'frame' },
            { id: 'o', label: 'Opportunities', kind: 'frame' },
            { id: 't', label: 'Threats', kind: 'frame' },
          ]
        : [
            { id: 'well', label: 'Went Well', kind: 'frame' },
            { id: 'improve', label: 'Needs Polish', kind: 'frame' },
            { id: 'blockers', label: 'Blockers', kind: 'frame' },
            { id: 'actions', label: 'Action Items', kind: 'frame' },
          ],
      nodes: [
        { id: 'c1', kind: 'sticky', label: 'Fast CRDT sync under load', groupId: p.includes('swot') ? 's' : 'well', noteColor: '#c7f9e8' },
        { id: 'c2', kind: 'sticky', label: 'LiveKit video dock shipped', groupId: p.includes('swot') ? 's' : 'well', noteColor: '#ffe45c' },
        { id: 'c3', kind: 'sticky', label: 'Add more mobile gestures', groupId: p.includes('swot') ? 'w' : 'improve', noteColor: '#ffe45c' },
        { id: 'c4', kind: 'sticky', label: 'Tighten cold-start bundle', groupId: p.includes('swot') ? 'o' : 'blockers', noteColor: '#ffd6d6' },
        { id: 'c5', kind: 'sticky', label: 'Run k6 50-peer benchmark', groupId: p.includes('swot') ? 't' : 'actions', noteColor: '#dbeafe' },
      ],
      edges: [],
    });
  }

  if (p.includes('url') || p.includes('short')) {
    return sanitizeDiagramGraph({
      title: 'URL Shortener Architecture',
      layoutMode: 'layered_lr',
      groups: [
        { id: 'vpc', label: 'Core VPC', kind: 'vpc_group', techTag: 'Private Subnet', metric: 'us-east-1' },
      ],
      nodes: [
        { id: 'client', kind: 'client', label: 'Web Client', techTag: 'HTTPS / Browser', metric: '50k RPS' },
        { id: 'cdn', kind: 'cdn', label: 'Edge CDN', techTag: '302 Cache', metric: '92% HIT' },
        { id: 'gw', kind: 'api_gateway', label: 'API Gateway', techTag: 'Rate Limit', metric: 'p99 6ms', groupId: 'vpc' },
        { id: 'svc', kind: 'microservice', label: 'Shortener API', techTag: 'Node.js 22', metric: 'Base62 ID', groupId: 'vpc' },
        { id: 'redis', kind: 'redis_cache', label: 'Redis Cache', techTag: 'LRU Hot Keys', metric: 'p99 1.2ms', groupId: 'vpc' },
        { id: 'db', kind: 'sql_db', label: 'Sharded Postgres', techTag: 'Postgres 16', metric: 'Multi-AZ', groupId: 'vpc' },
      ],
      edges: [
        { sourceId: 'client', targetId: 'cdn', label: 'GET /:code', animated: true },
        { sourceId: 'cdn', targetId: 'gw', label: 'Miss', animated: true },
        { sourceId: 'gw', targetId: 'svc', label: 'Route', animated: true },
        { sourceId: 'svc', targetId: 'redis', label: 'Lookup', animated: true },
        { sourceId: 'svc', targetId: 'db', label: 'Write / Fallback', animated: false, routing: 'elbow' },
      ],
    });
  }

  if (p.includes('rag') || p.includes('llm') || p.includes('gpu') || p.includes('ml')) {
    return sanitizeDiagramGraph({
      title: 'RAG Inference Pipeline',
      layoutMode: 'layered_lr',
      groups: [
        { id: 'vpc', label: 'Inference VPC', kind: 'vpc_group', techTag: 'Private GPU', metric: 'us-west-2' },
      ],
      nodes: [
        { id: 'client', kind: 'client', label: 'App Client', techTag: 'SSE Stream', metric: '2k RPS' },
        { id: 'gw', kind: 'api_gateway', label: 'AI Gateway', techTag: 'Quota + Auth', metric: 'p95 12ms', groupId: 'vpc' },
        { id: 'api', kind: 'microservice', label: 'Retriever API', techTag: 'Hybrid Search', metric: 'Top-K=8', groupId: 'vpc' },
        { id: 'vec', kind: 'nosql_db', label: 'Vector Store', techTag: 'HNSW Index', metric: 'p99 18ms', groupId: 'vpc' },
        { id: 'gpu', kind: 'worker_gpu', label: 'Model Worker', techTag: 'GPU Pool', metric: '8x A10G', groupId: 'vpc' },
        { id: 'blob', kind: 'object_storage', label: 'Doc Storage', techTag: 'S3 / R2', metric: 'Source PDFs', groupId: 'vpc' },
      ],
      edges: [
        { sourceId: 'client', targetId: 'gw', label: 'Prompt', animated: true },
        { sourceId: 'gw', targetId: 'api', label: 'Dispatch', animated: true },
        { sourceId: 'api', targetId: 'vec', label: 'Embed Query', animated: true },
        { sourceId: 'api', targetId: 'gpu', label: 'Generate', animated: true },
        { sourceId: 'blob', targetId: 'api', label: 'Chunks', animated: false, routing: 'elbow' },
      ],
    });
  }

  return sanitizeDiagramGraph({
    title: 'Event-Driven Architecture',
    layoutMode: 'layered_lr',
    groups: [
      { id: 'vpc', label: 'Production VPC', kind: 'vpc_group', techTag: 'Private Subnet', metric: 'Multi-AZ' },
    ],
    nodes: [
      { id: 'client', kind: 'client', label: 'Web Client', techTag: 'Browser / App', metric: '15k RPS' },
      { id: 'lb', kind: 'load_balancer', label: 'Load Balancer', techTag: 'L7 Envoy', metric: 'TLS 1.3' },
      { id: 'gw', kind: 'api_gateway', label: 'API Gateway', techTag: 'JWT Auth', metric: '429 Guard', groupId: 'vpc' },
      { id: 'api', kind: 'microservice', label: 'Core Service', techTag: 'Node.js 22', metric: 'p95 14ms', groupId: 'vpc' },
      { id: 'mq', kind: 'message_queue', label: 'Event Queue', techTag: 'Kafka / SQS', metric: '50k msg/s', groupId: 'vpc' },
      { id: 'worker', kind: 'worker_gpu', label: 'Async Worker', techTag: 'Retry DLQ', metric: 'p99 90ms', groupId: 'vpc' },
      { id: 'cache', kind: 'redis_cache', label: 'Redis Cache', techTag: 'Cluster', metric: 'p99 1.8ms', groupId: 'vpc' },
      { id: 'db', kind: 'sql_db', label: 'Primary DB', techTag: 'Postgres 16', metric: 'Read Replica', groupId: 'vpc' },
    ],
    edges: [
      { sourceId: 'client', targetId: 'lb', label: 'HTTPS', animated: true },
      { sourceId: 'lb', targetId: 'gw', label: 'Forward', animated: true },
      { sourceId: 'gw', targetId: 'api', label: 'RPC', animated: true },
      { sourceId: 'api', targetId: 'cache', label: 'GET/SET', animated: true },
      { sourceId: 'api', targetId: 'db', label: 'SQL', animated: false, routing: 'elbow' },
      { sourceId: 'api', targetId: 'mq', label: 'Publish', animated: true },
      { sourceId: 'mq', targetId: 'worker', label: 'Consume', animated: true },
    ],
  });
}

export class GeminiGraphGenerator implements AiGraphGenerator {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: Pick<ServerConfig, 'llmApiKey' | 'llmModel'>) {
    this.apiKey = config.llmApiKey;
    this.model = config.llmModel || 'gemini-3.5-flash-lite';
  }

  async generate(prompt: string): Promise<AiGenerationOutput> {
    if (!this.apiKey) {
      return {
        graph: buildHeuristicSemanticGraph(prompt),
        promptTokens: 0,
        completionTokens: 0,
        provider: 'template-fallback',
      };
    }

    const ai = new GoogleGenAI({ apiKey: this.apiKey });
    const interaction = await ai.interactions.create({
      model: this.model,
      store: false,
      system_instruction: SYSTEM_INSTRUCTION,
      input: prompt,
      generation_config: {
        max_output_tokens: 2048,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: DIAGRAM_RESPONSE_JSON_SCHEMA,
      },
    });

    const text = interaction.output_text;
    if (!text || !text.trim()) {
      throw new Error('Model returned an empty diagram payload.');
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(text);
    } catch {
      const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
      if (!fenced?.[1]) {
        throw new Error('Model response was not valid JSON.');
      }
      rawJson = JSON.parse(fenced[1]);
    }

    const graph = sanitizeDiagramGraph(rawJson);
    return {
      graph,
      promptTokens: interaction.usage?.total_input_tokens ?? 0,
      completionTokens: interaction.usage?.total_output_tokens ?? 0,
      provider: 'gemini',
    };
  }
}
