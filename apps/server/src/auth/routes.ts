import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import type { ServerConfig } from '../config.js';
import type { ServerStorage, UserDoc } from '../db/types.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  type AccessTokenPayload,
} from './jwt.js';
import { hashPassword, verifyPassword } from './password.js';

const REFRESH_COOKIE = 'syncboard_refresh';
const AVATAR_COLORS = ['#4438d6', '#c9324a', '#1f9d55', '#e08a00', '#8b45d6', '#0ea5e9'];
const GUEST_ADJECTIVES = ['Swift', 'Calm', 'Bright', 'Bold', 'Clever', 'Keen'];
const GUEST_NOUNS = ['Architect', 'Sketcher', 'Builder', 'Mapper', 'Pilot', 'Drafter'];

function pickColor(): string {
  return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]!;
}

function randomGuestName(): string {
  const a = GUEST_ADJECTIVES[Math.floor(Math.random() * GUEST_ADJECTIVES.length)]!;
  const n = GUEST_NOUNS[Math.floor(Math.random() * GUEST_NOUNS.length)]!;
  return `${a} ${n}`;
}

export async function getRequestUser(
  req: FastifyRequest,
  config: ServerConfig,
): Promise<AccessTokenPayload | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return null;
  return verifyAccessToken(token, config);
}

function setRefreshCookie(reply: FastifyReply, token: string, config: ServerConfig): void {
  reply.setCookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    path: '/api/v1/auth',
    maxAge: 7 * 24 * 60 * 60,
  });
}

function toPublicUser(payload: AccessTokenPayload) {
  return {
    id: payload.sub,
    fullName: payload.name,
    email: payload.email ?? 'guest@syncboard.local',
    color: payload.color,
    isGuest: payload.isGuest,
  };
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  storage: ServerStorage,
  config: ServerConfig,
): Promise<void> {
  app.post('/api/v1/auth/guest', async (req, reply) => {
    const body = (req.body ?? {}) as { displayName?: string };
    const name =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 48)
        : randomGuestName();

    const payload: AccessTokenPayload = {
      sub: `guest-${randomBytes(6).toString('hex')}`,
      name,
      email: null,
      color: pickColor(),
      isGuest: true,
    };

    const accessToken = await signAccessToken(payload, config, '24h');
    return reply.status(200).send({
      accessToken,
      user: toPublicUser(payload),
    });
  });

  app.post('/api/v1/auth/register', async (req, reply) => {
    const body = (req.body ?? {}) as { fullName?: string; email?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const fullName =
      typeof body.fullName === 'string' && body.fullName.trim()
        ? body.fullName.trim().slice(0, 64)
        : email.split('@')[0] ?? 'User';

    if (!email || !email.includes('@')) {
      return reply.status(400).send({ error: 'INVALID_EMAIL', message: 'Valid email is required' });
    }
    if (password.length < 6) {
      return reply.status(400).send({ error: 'WEAK_PASSWORD', message: 'Password must be at least 6 characters' });
    }

    const userDoc: UserDoc = {
      _id: `u-${randomBytes(8).toString('hex')}`,
      email,
      passwordHash: hashPassword(password),
      oauthProvider: null,
      displayName: fullName,
      avatarColor: pickColor(),
      createdAt: new Date(),
    };

    try {
      await storage.createUser(userDoc);
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        return reply.status(409).send({ error: 'EMAIL_EXISTS', message: 'An account with this email already exists' });
      }
      throw err;
    }

    const payload: AccessTokenPayload = {
      sub: userDoc._id,
      name: userDoc.displayName,
      email: userDoc.email,
      color: userDoc.avatarColor,
      isGuest: false,
    };

    const accessToken = await signAccessToken(payload, config, '15m');
    const refreshToken = await signRefreshToken(userDoc._id, config);
    setRefreshCookie(reply, refreshToken, config);

    return reply.status(201).send({
      accessToken,
      user: toPublicUser(payload),
    });
  });

  app.post('/api/v1/auth/login', async (req, reply) => {
    const body = (req.body ?? {}) as { email?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const user = await storage.findUserByEmail(email);
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      return reply.status(401).send({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    }

    const payload: AccessTokenPayload = {
      sub: user._id,
      name: user.displayName,
      email: user.email,
      color: user.avatarColor,
      isGuest: false,
    };

    const accessToken = await signAccessToken(payload, config, '15m');
    const refreshToken = await signRefreshToken(user._id, config);
    setRefreshCookie(reply, refreshToken, config);

    return reply.status(200).send({
      accessToken,
      user: toPublicUser(payload),
    });
  });

  app.post('/api/v1/auth/refresh', async (req, reply) => {
    const refreshToken = req.cookies[REFRESH_COOKIE];
    if (!refreshToken) {
      return reply.status(401).send({ error: 'NO_REFRESH_TOKEN', message: 'Refresh cookie missing' });
    }

    const userId = await verifyRefreshToken(refreshToken, config);
    if (!userId) {
      return reply.status(401).send({ error: 'INVALID_REFRESH_TOKEN', message: 'Refresh token invalid or expired' });
    }

    const user = await storage.findUserById(userId);
    if (!user) {
      return reply.status(401).send({ error: 'USER_NOT_FOUND', message: 'User no longer exists' });
    }

    const payload: AccessTokenPayload = {
      sub: user._id,
      name: user.displayName,
      email: user.email,
      color: user.avatarColor,
      isGuest: false,
    };

    const accessToken = await signAccessToken(payload, config, '15m');
    const nextRefresh = await signRefreshToken(user._id, config);
    setRefreshCookie(reply, nextRefresh, config);

    return reply.status(200).send({
      accessToken,
      user: toPublicUser(payload),
    });
  });

  app.post('/api/v1/auth/logout', async (_req, reply) => {
    reply.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
    return reply.status(200).send({ ok: true });
  });

  app.get('/api/v1/auth/me', async (req, reply) => {
    const user = await getRequestUser(req, config);
    if (!user) {
      return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'Authentication required' });
    }
    return reply.status(200).send({ user: toPublicUser(user) });
  });

  // OAuth2 hooks for GitHub and Google
  app.get('/api/v1/auth/oauth/:provider/start', async (req, reply) => {
    const { provider } = req.params as { provider: string };
    if (provider !== 'github' && provider !== 'google') {
      return reply.status(404).send({ error: 'UNKNOWN_PROVIDER', message: 'Supported providers: github, google' });
    }

    if (provider === 'github') {
      if (!config.githubClientId) {
        return reply.status(501).send({
          error: 'OAUTH_NOT_CONFIGURED',
          message: 'Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env to enable GitHub sign-in.',
        });
      }
      const redirect = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(config.githubClientId)}&scope=read:user%20user:email`;
      return reply.redirect(redirect);
    }

    if (!config.googleClientId) {
      return reply.status(501).send({
        error: 'OAUTH_NOT_CONFIGURED',
        message: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env to enable Google sign-in.',
      });
    }
    const redirectUri = `${req.protocol}://${req.hostname}/api/v1/auth/oauth/google/callback`;
    const redirect = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(config.googleClientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=openid%20email%20profile`;
    return reply.redirect(redirect);
  });

  app.get('/api/v1/auth/oauth/:provider/callback', async (req, reply) => {
    const { provider } = req.params as { provider: string };
    const { code } = (req.query ?? {}) as { code?: string };
    if (!code) {
      return reply.status(400).send({ error: 'MISSING_CODE', message: 'Missing OAuth authorization code' });
    }
    return reply.status(501).send({
      error: 'OAUTH_NOT_CONFIGURED',
      provider,
      message: 'Configure OAuth client credentials and redirect URI to finalize provider exchange.',
    });
  });
}
