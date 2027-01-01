import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const rootEnvPath = resolve(process.cwd(), '.env');
const parentEnvPath = resolve(process.cwd(), '../../.env');

if (typeof process.loadEnvFile === 'function') {
  if (existsSync(rootEnvPath)) {
    process.loadEnvFile(rootEnvPath);
  } else if (existsSync(parentEnvPath)) {
    process.loadEnvFile(parentEnvPath);
  }
}

export interface ServerConfig {
  port: number;
  host: string;
  isProd: boolean;
  corsOrigin: string;
  mongodbUri: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  githubClientId: string;
  githubClientSecret: string;
  googleClientId: string;
  googleClientSecret: string;
  livekitUrl: string;
  livekitApiKey: string;
  livekitApiSecret: string;
  llmApiKey: string;
  llmModel: string;
}

function normalizeLlmModel(raw: string | undefined): string {
  const cleaned = (raw ?? '').trim();
  if (!cleaned || cleaned.startsWith('gemini-2.') || cleaned.startsWith('gemini-1.')) {
    return 'gemini-3.5-flash-lite';
  }
  return cleaned;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const isProd = (overrides.isProd ?? process.env['NODE_ENV'] === 'production');
  return {
    port: overrides.port ?? Number(process.env['PORT'] ?? 4000),
    host: overrides.host ?? (process.env['HOST'] ?? '0.0.0.0'),
    isProd,
    corsOrigin: overrides.corsOrigin ?? (process.env['CORS_ORIGIN'] ?? 'http://localhost:5173'),
    mongodbUri: overrides.mongodbUri ?? (process.env['MONGODB_URI'] ?? ''),
    jwtAccessSecret:
      overrides.jwtAccessSecret ??
      (process.env['JWT_ACCESS_SECRET'] ?? 'syncboard-dev-access-secret-change-in-production-32b'),
    jwtRefreshSecret:
      overrides.jwtRefreshSecret ??
      (process.env['JWT_REFRESH_SECRET'] ?? 'syncboard-dev-refresh-secret-change-in-production-32b'),
    githubClientId: overrides.githubClientId ?? (process.env['GITHUB_CLIENT_ID'] ?? ''),
    githubClientSecret: overrides.githubClientSecret ?? (process.env['GITHUB_CLIENT_SECRET'] ?? ''),
    googleClientId: overrides.googleClientId ?? (process.env['GOOGLE_CLIENT_ID'] ?? ''),
    googleClientSecret: overrides.googleClientSecret ?? (process.env['GOOGLE_CLIENT_SECRET'] ?? ''),
    livekitUrl: overrides.livekitUrl ?? (process.env['LIVEKIT_URL'] ?? ''),
    livekitApiKey: overrides.livekitApiKey ?? (process.env['LIVEKIT_API_KEY'] ?? ''),
    livekitApiSecret: overrides.livekitApiSecret ?? (process.env['LIVEKIT_API_SECRET'] ?? ''),
    llmApiKey:
      overrides.llmApiKey ??
      (process.env['LLM_API_KEY'] ?? process.env['GEMINI_API_KEY'] ?? ''),
    llmModel: normalizeLlmModel(overrides.llmModel ?? process.env['LLM_MODEL']),
  };
}
