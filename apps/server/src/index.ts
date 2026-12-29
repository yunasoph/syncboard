import { buildServer } from './app.js';
import { loadConfig } from './config.js';
import { MemoryStorage } from './db/memoryStorage.js';
import { MongoStorage } from './db/mongoStorage.js';
import type { ServerStorage } from './db/types.js';

export type { BoardDoc, BoardRole, BoardVisibility, ServerStorage } from './db/types.js';

async function createStorage(mongodbUri: string): Promise<ServerStorage> {
  if (!mongodbUri) {
    console.log('[syncboard-server] MONGODB_URI not set — using in-memory storage adapter');
    return new MemoryStorage();
  }
  const mongo = new MongoStorage(mongodbUri);
  try {
    await mongo.init();
    console.log('[syncboard-server] Connected to MongoDB');
    return mongo;
  } catch (err) {
    console.warn(
      `[syncboard-server] MongoDB unreachable (${err instanceof Error ? err.message : 'error'}) — falling back to in-memory storage`,
    );
    return new MemoryStorage();
  }
}

async function main() {
  const config = loadConfig();
  const storage = await createStorage(config.mongodbUri);
  const { app } = await buildServer(storage, config);

  await app.listen({ port: config.port, host: config.host });
  console.log(`[syncboard-server] Listening on http://localhost:${config.port} (storage=${storage.mode})`);
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[syncboard-server] Fatal startup error:', err);
    process.exit(1);
  });
}
