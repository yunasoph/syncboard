import type { CRDTOp } from '@syncboard/crdt';

export interface AiDiagramQuota {
  limit: number;
  used: number;
  remaining: number;
}

export interface AiDiagramResult {
  batchId: string;
  title: string;
  layoutMode: 'layered_lr' | 'layered_tb' | 'grid_columns';
  provider: 'gemini' | 'template-fallback';
  elementIds: string[];
  nodeCount: number;
  edgeCount: number;
  layoutMs: number;
  ops: CRDTOp[];
  quota: AiDiagramQuota;
}

/**
 * Transport-agnostic AI diagram generation port.
 */
export interface AiDiagramPort {
  generateDiagram(input: {
    roomCode: string;
    prompt: string;
    origin?: { x: number; y: number };
  }): Promise<AiDiagramResult>;
}
