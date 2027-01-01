import type { CRDTElement } from '@syncboard/crdt';
import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import { layoutSemanticGraphWithElk } from '../ai/elkLayout.js';
import { GeminiGraphGenerator, type AiGraphGenerator } from '../ai/llmClient.js';
import { canEditBoard, resolveBoardRole } from '../auth/rbac.js';
import { getRequestUser } from '../auth/routes.js';
import type { ServerConfig } from '../config.js';
import type { ServerStorage } from '../db/types.js';
import type { SyncWebSocketHub } from '../ws/hub.js';

const DAY_MS = 86_400_000;
const GUEST_DAILY_LIMIT = 5;
const USER_DAILY_LIMIT = 15;

function computeSafeOrigin(
  elements: readonly CRDTElement[],
  requested?: { x?: number; y?: number },
): { x: number; y: number } {
  if (
    requested &&
    typeof requested.x === 'number' &&
    typeof requested.y === 'number' &&
    Number.isFinite(requested.x) &&
    Number.isFinite(requested.y)
  ) {
    return { x: requested.x, y: requested.y };
  }
  if (elements.length === 0) return { x: 60, y: 80 };

  let minX = Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    if (el.kind === 'arrow' || el.kind === 'freehand') continue;
    const x = Number(el.props['x']?.value ?? 0);
    const y = Number(el.props['y']?.value ?? 0);
    const h = Number(el.props['height']?.value ?? 68);
    if (x < minX) minX = x;
    if (y + h > maxY) maxY = y + h;
  }

  return {
    x: Number.isFinite(minX) ? Math.round(minX) : 60,
    y: Number.isFinite(maxY) ? Math.round(maxY + 96) : 80,
  };
}

export async function registerAiRoutes(
  app: FastifyInstance,
  storage: ServerStorage,
  config: ServerConfig,
  hub: SyncWebSocketHub,
  injectedGenerator?: AiGraphGenerator,
): Promise<void> {
  const generator = injectedGenerator ?? new GeminiGraphGenerator(config);

  app.post('/api/v1/boards/:slug/ai-template', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const body = (req.body ?? {}) as {
      prompt?: string;
      origin?: { x?: number; y?: number };
    };

    const user = await getRequestUser(req, config);
    const board = await storage.findBoardBySlug(slug);
    if (!board) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }

    const role = resolveBoardRole(board, user);
    if (!canEditBoard(role)) {
      return reply.status(403).send({
        error: 'FORBIDDEN',
        message: role === 'VIEWER' ? 'Read-only access — cannot generate onto this board.' : 'This board is private.',
      });
    }

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 600) {
      return reply.status(400).send({
        error: 'INVALID_PROMPT',
        message: 'Prompt must be between 1 and 600 characters.',
      });
    }

    const limit = user && !user.isGuest ? USER_DAILY_LIMIT : GUEST_DAILY_LIMIT;
    const ipHash = createHash('sha256')
      .update(`${req.ip}:${config.jwtAccessSecret}`)
      .digest('hex')
      .slice(0, 32);
    const used = await storage.countAiUsageSince(ipHash, new Date(Date.now() - DAY_MS));

    if (used >= limit) {
      return reply.status(429).send({
        error: 'RATE_LIMITED',
        message: `Daily AI generation limit reached (${used}/${limit}). Use the 4 instant offline templates anytime.`,
        quota: { limit, used, remaining: 0 },
      });
    }

    let generated;
    try {
      generated = await generator.generate(prompt);
    } catch (err) {
      return reply.status(502).send({
        error: 'AI_GENERATION_FAILED',
        message: err instanceof Error ? err.message : 'Diagram generation failed.',
      });
    }

    const existingElements = await hub.getRoomElements(board.slug);
    const origin = computeSafeOrigin(existingElements, body.origin);
    const laidOut = await layoutSemanticGraphWithElk(generated.graph, origin);
    const batchId = `ai-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;

    const committed = await hub.commitServerElements(board.slug, batchId, laidOut.elements);
    if (!committed) {
      return reply.status(500).send({ error: 'COMMIT_FAILED', message: 'Failed to commit generated diagram.' });
    }

    await storage.logAiUsage({
      _id: `ai-log-${randomBytes(8).toString('hex')}`,
      ipHash,
      userId: user?.sub ?? null,
      promptTokens: generated.promptTokens,
      completionTokens: generated.completionTokens,
      layoutMs: laidOut.layoutMs,
      createdAt: new Date(),
    });

    const nextUsed = used + 1;
    return reply.status(200).send({
      ok: true,
      batchId,
      title: generated.graph.title,
      layoutMode: generated.graph.layoutMode,
      provider: generated.provider,
      elementIds: laidOut.elements.map((e) => e.id),
      nodeCount: generated.graph.nodes.length,
      edgeCount: generated.graph.edges.length,
      layoutMs: laidOut.layoutMs,
      ops: committed.ops,
      quota: {
        limit,
        used: nextUsed,
        remaining: Math.max(0, limit - nextUsed),
      },
    });
  });
}
