import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AiGraphGenerator } from './ai/llmClient.js';
import { registerAuthRoutes } from './auth/routes.js';
import { loadConfig, type ServerConfig } from './config.js';
import { seedDefaultDemoBoards } from './db/seed.js';
import type { ServerStorage } from './db/types.js';
import { registerAiRoutes } from './routes/ai.js';
import { registerBoardRoutes } from './routes/boards.js';
import { registerRtcRoutes } from './routes/rtc.js';
import { SyncWebSocketHub } from './ws/hub.js';

export interface ServerBundle {
  app: FastifyInstance;
  hub: SyncWebSocketHub;
  storage: ServerStorage;
  config: ServerConfig;
}

export async function buildServer(
  storage: ServerStorage,
  configOverrides: Partial<ServerConfig> = {},
  options?: { aiGenerator?: AiGraphGenerator },
): Promise<ServerBundle> {
  const config = loadConfig(configOverrides);
  await storage.init();
  await seedDefaultDemoBoards(storage);

  const app = Fastify({ logger: false });

  const allowedOrigins = Array.from(
    new Set([
      ...config.corsOrigin
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]),
  );

  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  await app.register(cookie);

  app.get('/api/v1/health', async (_req, reply) => {
    try {
      const dbStatus = await storage.ping();
      return reply.status(200).send({
        ok: true,
        status: 'healthy',
        database: dbStatus,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      return reply.status(503).send({
        ok: false,
        status: 'degraded',
        database: { ok: false, mode: storage.mode, error: err instanceof Error ? err.message : 'Ping failed' },
        timestamp: new Date().toISOString(),
      });
    }
  });

  const hub = new SyncWebSocketHub(storage, config);
  hub.attach(app.server);

  await registerAuthRoutes(app, storage, config);
  await registerBoardRoutes(app, storage, config, hub);
  await registerRtcRoutes(app, storage, config, hub);
  await registerAiRoutes(app, storage, config, hub, options?.aiGenerator);

  app.addHook('onClose', async () => {
    await hub.close();
    await storage.close();
  });

  return { app, hub, storage, config };
}
