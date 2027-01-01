import { computeBoardHash } from '@syncboard/crdt';
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { canEditBoard, isBoardOwner, resolveBoardRole } from '../auth/rbac.js';
import { getRequestUser } from '../auth/routes.js';
import type { ServerConfig } from '../config.js';
import { buildProductLaunchBrainstormSnapshot, buildRateLimiterSnapshot, buildSprintSnapshot } from '../db/seed.js';
import type { BoardDoc, BoardRole, BoardStarter, BoardVisibility, ServerStorage } from '../db/types.js';
import type { SyncWebSocketHub } from '../ws/hub.js';

function generateSlug(): string {
  const token = randomBytes(4).readUInt32BE(0).toString(36).slice(0, 5).toUpperCase().padEnd(5, 'X');
  return `SYNC-${token}`;
}

function serializeBoard(board: BoardDoc, role: BoardRole | null, livePeers: number) {
  return {
    id: board._id,
    code: board.slug,
    slug: board.slug,
    title: board.title,
    ownerId: board.ownerId,
    isPublicDemo: board.isPublicDemo,
    visibility: board.visibility,
    starter: board.starter,
    role,
    participantCount: Math.max(1, livePeers || board.members.length || (board.isPublicDemo ? 2 : 1)),
    latestSeq: board.latestSeq,
    joinRequests: board.joinRequests.map((r) => ({
      id: r.userId,
      name: r.displayName,
      requestedAt: r.requestedAt.toISOString(),
    })),
    members: board.members,
    updatedAt: board.updatedAt.getTime(),
  };
}

export async function registerBoardRoutes(
  app: FastifyInstance,
  storage: ServerStorage,
  config: ServerConfig,
  hub: SyncWebSocketHub,
): Promise<void> {
  app.get('/api/v1/boards', async (req) => {
    const user = await getRequestUser(req, config);
    const boards = await storage.listBoardsForUser(user?.sub ?? null);
    return {
      boards: boards.map((b) =>
        serializeBoard(b, resolveBoardRole(b, user), hub.getRoomPeerCount(b.slug)),
      ),
    };
  });

  app.post('/api/v1/boards', async (req, reply) => {
    const user = await getRequestUser(req, config);
    const body = (req.body ?? {}) as {
      title?: string;
      visibility?: BoardVisibility;
      starter?: BoardStarter;
    };

    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 80)
        : 'Untitled board';
    const visibility: BoardVisibility =
      body.visibility === 'PRIVATE' || body.visibility === 'PUBLIC_VIEW' || body.visibility === 'PUBLIC_EDIT'
        ? body.visibility
        : 'PUBLIC_EDIT';
    const starter: BoardStarter =
      body.starter === 'rate-limiter' ||
      body.starter === 'brainstorm' ||
      body.starter === 'sprint' ||
      body.starter === 'blank'
        ? body.starter
        : 'blank';

    let slug = generateSlug();
    while (await storage.findBoardBySlug(slug)) {
      slug = generateSlug();
    }

    const ownerId = user?.sub ?? `anon-${randomBytes(5).toString('hex')}`;
    const ownerName = user?.name ?? 'Host';
    const now = new Date();
    const board: BoardDoc = {
      _id: `board-${randomBytes(8).toString('hex')}`,
      slug,
      title,
      ownerId,
      isPublicDemo: false,
      visibility,
      starter,
      members: [{ userId: ownerId, displayName: ownerName, role: 'OWNER' }],
      joinRequests: [],
      latestSeq: 0,
      lastCompactedSeq: 0,
      updatedAt: now,
      createdAt: now,
    };

    await storage.createBoard(board);

    if (starter !== 'blank') {
      const elements =
        starter === 'rate-limiter'
          ? buildRateLimiterSnapshot()
          : starter === 'brainstorm'
            ? buildProductLaunchBrainstormSnapshot()
            : buildSprintSnapshot();
      await storage.insertSnapshot({
        _id: `snap-${board._id}-0`,
        boardId: board._id,
        seq: 0,
        stateHash: computeBoardHash(elements),
        elements,
        createdAt: now,
      });
    }

    return reply.status(201).send({
      board: serializeBoard(board, 'OWNER', 0),
    });
  });

  app.get('/api/v1/boards/:slug/history', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const query = (req.query ?? {}) as { afterSeq?: string; limit?: string };
    const user = await getRequestUser(req, config);
    const board = await storage.findBoardBySlug(slug);
    if (!board) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }
    const role = resolveBoardRole(board, user);
    if (!role) {
      return reply.status(403).send({
        error: 'FORBIDDEN',
        message: 'This board is private.',
      });
    }

    const rawLimit = Number(query.limit ?? 5000);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(10_000, Math.floor(rawLimit))) : 5000;
    const requestedAfter = Number(query.afterSeq ?? 0);
    const afterSeq = Number.isFinite(requestedAfter) ? Math.max(0, Math.floor(requestedAfter)) : 0;

    let baseSeq = 0;
    let baseSnapshot: unknown[] = [];
    let ops = await storage.getOpsAfterSeq(board._id, afterSeq, limit);

    if (ops.length === 0 && board.lastCompactedSeq > 0 && afterSeq < board.lastCompactedSeq) {
      const snap = await storage.getLatestSnapshot(board._id);
      if (snap) {
        baseSeq = snap.seq;
        baseSnapshot = snap.elements;
        ops = await storage.getOpsAfterSeq(board._id, Math.max(afterSeq, baseSeq), limit);
      }
    }

    const latestSeq = ops.length > 0 ? Math.max(board.latestSeq, ops[ops.length - 1]!.seq) : board.latestSeq;

    return {
      slug: board.slug,
      baseSeq,
      latestSeq,
      baseSnapshot,
      ops,
    };
  });

  app.get('/api/v1/boards/:slug/chat', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const query = (req.query ?? {}) as { before?: string; limit?: string };
    const user = await getRequestUser(req, config);
    const board = await storage.findBoardBySlug(slug);
    if (!board) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }
    const role = resolveBoardRole(board, user);
    if (!role) {
      return reply.status(403).send({
        error: 'FORBIDDEN',
        message: 'This board is private.',
      });
    }

    const rawLimit = Number(query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 50;

    let before: Date | undefined;
    if (typeof query.before === 'string' && query.before.trim()) {
      const numeric = Number(query.before);
      const parsed = Number.isFinite(numeric) ? new Date(numeric) : new Date(query.before);
      if (!Number.isNaN(parsed.getTime())) {
        before = parsed;
      }
    }

    const { messages, hasMore } = await storage.listChatMessages(board._id, { before, limit });
    const nextCursor = hasMore && messages.length > 0 ? messages[0]!.createdAt.toISOString() : null;

    return {
      slug: board.slug,
      messages: messages.map((m) => ({
        messageId: m.messageId,
        boardId: m.boardId,
        senderId: m.senderId,
        senderName: m.senderName,
        senderColor: m.senderColor,
        recipient: m.recipient,
        text: m.text,
        mentions: m.mentions,
        viewportPin: m.viewportPin,
        createdAt: m.createdAt.toISOString(),
      })),
      hasMore,
      nextCursor,
    };
  });

  app.get('/api/v1/boards/:slug', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const user = await getRequestUser(req, config);
    const board = await storage.findBoardBySlug(slug);
    if (!board) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }
    const role = resolveBoardRole(board, user);
    if (!role) {
      return reply.status(403).send({
        error: 'FORBIDDEN',
        requiresApproval: true,
        slug: board.slug,
        message: 'This board is private. Request approval from the host.',
      });
    }
    return { board: serializeBoard(board, role, hub.getRoomPeerCount(board.slug)) };
  });

  app.patch('/api/v1/boards/:slug', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const user = await getRequestUser(req, config);
    const board = await storage.findBoardBySlug(slug);
    if (!board) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }

    const role = resolveBoardRole(board, user);
    const body = (req.body ?? {}) as {
      title?: string;
      visibility?: BoardVisibility;
      members?: BoardDoc['members'];
    };

    const wantsPermissionChange = body.visibility !== undefined || body.members !== undefined;
    if (wantsPermissionChange && !isBoardOwner(role)) {
      return reply.status(403).send({ error: 'OWNER_ONLY', message: 'Only board owner can change visibility or members' });
    }
    if (!canEditBoard(role)) {
      return reply.status(403).send({ error: 'FORBIDDEN', message: 'Read-only access' });
    }

    const patch: Partial<BoardDoc> = {};
    if (typeof body.title === 'string' && body.title.trim()) {
      patch.title = body.title.trim().slice(0, 80);
    }
    if (
      body.visibility === 'PUBLIC_EDIT' ||
      body.visibility === 'PUBLIC_VIEW' ||
      body.visibility === 'PRIVATE'
    ) {
      patch.visibility = body.visibility;
    }
    if (Array.isArray(body.members)) {
      patch.members = body.members;
    }

    const updated = await storage.updateBoard(slug, patch);
    if (!updated) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }
    hub.notifyBoardUpdated(updated);
    return { board: serializeBoard(updated, role, hub.getRoomPeerCount(updated.slug)) };
  });

  app.delete('/api/v1/boards/:slug', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const user = await getRequestUser(req, config);
    const board = await storage.findBoardBySlug(slug);
    if (!board) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }
    const role = resolveBoardRole(board, user);
    if (!isBoardOwner(role) && !board.isPublicDemo) {
      return reply.status(403).send({ error: 'OWNER_ONLY', message: 'Only board owner can delete this board' });
    }
    await storage.deleteBoard(slug);
    return { ok: true };
  });

  // Waiting-room knock & host accept/reject endpoints
  app.post('/api/v1/boards/:slug/knock', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const user = await getRequestUser(req, config);
    const body = (req.body ?? {}) as { displayName?: string };
    const board = await storage.findBoardBySlug(slug);
    if (!board) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }
    const requesterId = user?.sub ?? `req-${randomBytes(5).toString('hex')}`;
    const requesterName = user?.name ?? body.displayName?.trim() ?? 'Guest';
    const exists = board.joinRequests.some((r) => r.userId === requesterId);
    if (!exists) {
      const nextRequests = [
        ...board.joinRequests,
        { userId: requesterId, displayName: requesterName, requestedAt: new Date() },
      ];
      const updated = await storage.updateBoard(slug, { joinRequests: nextRequests });
      if (updated) hub.notifyBoardUpdated(updated);
    }
    return reply.status(200).send({ ok: true, userId: requesterId, status: 'pending' });
  });

  app.post('/api/v1/boards/:slug/requests/:userId', async (req, reply) => {
    const { slug, userId } = req.params as { slug: string; userId: string };
    const user = await getRequestUser(req, config);
    const board = await storage.findBoardBySlug(slug);
    if (!board) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Board not found' });
    }
    const role = resolveBoardRole(board, user);
    if (!isBoardOwner(role) && !canEditBoard(role)) {
      return reply.status(403).send({ error: 'FORBIDDEN', message: 'Only hosts can manage join requests' });
    }

    const body = (req.body ?? {}) as { action?: 'accept' | 'reject'; role?: BoardRole };
    const targetReq = board.joinRequests.find((r) => r.userId === userId);
    const remainingRequests = board.joinRequests.filter((r) => r.userId !== userId);
    const nextMembers = [...board.members];

    if (body.action === 'accept' && targetReq && !nextMembers.some((m) => m.userId === userId)) {
      nextMembers.push({
        userId: targetReq.userId,
        displayName: targetReq.displayName,
        role: body.role === 'VIEWER' ? 'VIEWER' : 'EDITOR',
      });
    }

    const updated = await storage.updateBoard(slug, {
      joinRequests: remainingRequests,
      members: nextMembers,
    });
    if (updated) hub.notifyBoardUpdated(updated);
    return { board: updated ? serializeBoard(updated, role, hub.getRoomPeerCount(updated.slug)) : null };
  });
}
