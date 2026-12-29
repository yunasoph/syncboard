import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer, type ServerBundle } from '../src/app.js';
import { MemoryStorage } from '../src/db/memoryStorage.js';

describe('Server Health & Auth Endpoints', () => {
  let bundle: ServerBundle;

  beforeEach(async () => {
    bundle = await buildServer(new MemoryStorage(), {
      jwtAccessSecret: 'test-access-secret-1234567890123456',
      jwtRefreshSecret: 'test-refresh-secret-1234567890123456',
      isProd: false,
    });
  });

  afterEach(async () => {
    await bundle.app.close();
  });

  it('serves GET /api/v1/health with database ping ok', async () => {
    const res = await bundle.app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.database.ok).toBe(true);
    expect(body.database.mode).toBe('memory');
  });

  it('issues zero-friction guest JWT tokens via POST /api/v1/auth/guest', async () => {
    const res = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/auth/guest',
      payload: { displayName: 'Recruiter Guest' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.accessToken).toBe('string');
    expect(body.user.fullName).toBe('Recruiter Guest');
    expect(body.user.isGuest).toBe(true);

    const meRes = await bundle.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.fullName).toBe('Recruiter Guest');
  });

  it('registers with Argon2id, enforces unique email, logs in, and refreshes via HttpOnly cookie', async () => {
    const reg = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { fullName: 'Rida Test', email: 'rida@example.com', password: 'strongpassword' },
    });
    expect(reg.statusCode).toBe(201);
    const setCookie = reg.headers['set-cookie'];
    expect(String(setCookie)).toContain('syncboard_refresh=');
    expect(String(setCookie)).toContain('HttpOnly');

    // Duplicate email rejected with 409
    const dup = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { fullName: 'Rida 2', email: 'rida@example.com', password: 'strongpassword' },
    });
    expect(dup.statusCode).toBe(409);

    // Wrong password rejected with 401
    const badLogin = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'rida@example.com', password: 'wrongpassword' },
    });
    expect(badLogin.statusCode).toBe(401);

    // Valid login succeeds
    const login = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'rida@example.com', password: 'strongpassword' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user.email).toBe('rida@example.com');

    // Extract refresh cookie and mint new access token
    const cookieHeader = Array.isArray(login.headers['set-cookie'])
      ? login.headers['set-cookie'][0]!
      : String(login.headers['set-cookie']);
    const pair = cookieHeader.split(';')[0]!;

    const refresh = await bundle.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: pair },
    });
    expect(refresh.statusCode).toBe(200);
    expect(typeof refresh.json().accessToken).toBe('string');
  }, 15_000);

  it('returns clear 501 guidance for unconfigured OAuth providers', async () => {
    const res = await bundle.app.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/github/start',
    });
    expect(res.statusCode).toBe(501);
    expect(res.json().error).toBe('OAUTH_NOT_CONFIGURED');
  });
});
