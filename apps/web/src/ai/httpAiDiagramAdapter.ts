import { resolveApiUrl } from '../config/endpoints';
import type { AiDiagramPort, AiDiagramResult } from '../ports/aiDiagramPort';

export class HttpAiDiagramAdapter implements AiDiagramPort {
  private readonly getToken: () => string | null;

  constructor(getToken: () => string | null) {
    this.getToken = getToken;
  }

  async generateDiagram(input: {
    roomCode: string;
    prompt: string;
    origin?: { x: number; y: number };
  }): Promise<AiDiagramResult> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('You are offline. Try one of the 4 instant offline starter templates.');
    }

    const token = this.getToken();
    const headers: HeadersInit = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(
      resolveApiUrl(`/boards/${encodeURIComponent(input.roomCode.toUpperCase())}/ai-template`),
      {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          prompt: input.prompt,
          origin: input.origin,
        }),
      },
    );

    if (!res.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`Unexpected response from server (${res.status}).`);
    }

    const data = (await res.json()) as Partial<AiDiagramResult> & {
      ok?: boolean;
      message?: string;
      error?: string;
    };

    if (!res.ok || !data.ops || !data.batchId) {
      throw new Error(data.message ?? `Generation failed (${res.status}).`);
    }

    return {
      batchId: data.batchId,
      title: data.title ?? 'Generated diagram',
      layoutMode: data.layoutMode ?? 'layered_lr',
      provider: data.provider ?? 'gemini',
      elementIds: Array.isArray(data.elementIds) ? data.elementIds : [],
      nodeCount: Number(data.nodeCount ?? 0),
      edgeCount: Number(data.edgeCount ?? 0),
      layoutMs: Number(data.layoutMs ?? 0),
      ops: data.ops,
      quota: data.quota ?? { limit: 5, used: 1, remaining: 4 },
    };
  }
}
