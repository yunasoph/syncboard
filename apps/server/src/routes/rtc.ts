import type { FastifyInstance } from 'fastify';
import { AccessToken } from 'livekit-server-sdk';
import { randomBytes } from 'node:crypto';
import { resolveBoardRole } from '../auth/rbac.js';
import { getRequestUser } from '../auth/routes.js';
import type { ServerConfig } from '../config.js';
import type { ServerStorage } from '../db/types.js';
import { MAX_CALL_PARTICIPANTS, type SyncWebSocketHub } from '../ws/hub.js';

const AVATAR_COLORS = ['#4438d6', '#c9324a', '#1f9d55', '#e08a00', '#8b45d6', '#0ea5e9'];

const MEDIA_LIMITS = {
  maxWidth: 1280,
  maxHeight: 720,
  maxFrameRate: 24,
  cameraMaxBitrateBps: 900_000,
  screenMaxBitrateBps: 1_500_000,
} as const;

export async function registerRtcRoutes(
  app: FastifyInstance,
  storage: ServerStorage,
  config: ServerConfig,
  hub: SyncWebSocketHub,
): Promise<void> {
  app.post('/api/v1/boards/:slug/rtc/session', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const body = (req.body ?? {}) as { displayName?: string; peerId?: string };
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

    const userId = user?.sub ?? `anon-${randomBytes(4).toString('hex')}`;
    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 48)
        : user?.name ?? 'Guest';
    const color = user?.color ?? AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]!;

    const rawPeerId =
      typeof body.peerId === 'string' && body.peerId.trim()
        ? body.peerId.trim().slice(0, 32)
        : randomBytes(4).toString('hex');
    const participantIdentity = `${userId}:${rawPeerId}`;

    if (!hub.canUserJoinCall(board.slug, userId)) {
      return reply.status(409).send({
        error: 'CALL_FULL',
        maxParticipants: MAX_CALL_PARTICIPANTS,
        message: `Call is at the ${MAX_CALL_PARTICIPANTS}-participant maximum.`,
      });
    }

    const livekitConfigured = Boolean(
      config.livekitUrl && config.livekitApiKey && config.livekitApiSecret,
    );

    if (!livekitConfigured) {
      return reply.status(200).send({
        mode: 'signaling-only',
        url: null,
        token: null,
        roomName: board.slug,
        participant: {
          identity: participantIdentity,
          userId,
          name: displayName,
          color,
        },
        maxParticipants: MAX_CALL_PARTICIPANTS,
        mediaLimits: MEDIA_LIMITS,
      });
    }

    const accessToken = new AccessToken(config.livekitApiKey, config.livekitApiSecret, {
      identity: participantIdentity,
      name: displayName,
      ttl: '15m',
      metadata: JSON.stringify({ userId, color }),
    });
    accessToken.addGrant({
      roomJoin: true,
      room: board.slug,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const token = await accessToken.toJwt();

    return reply.status(200).send({
      mode: 'livekit',
      url: config.livekitUrl,
      token,
      roomName: board.slug,
      participant: {
        identity: participantIdentity,
        userId,
        name: displayName,
        color,
      },
      maxParticipants: MAX_CALL_PARTICIPANTS,
      mediaLimits: MEDIA_LIMITS,
    });
  });
}
