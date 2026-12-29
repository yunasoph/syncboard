import { jwtVerify, SignJWT } from 'jose';
import type { ServerConfig } from '../config.js';

export interface AccessTokenPayload {
  sub: string;
  name: string;
  email: string | null;
  color: string;
  isGuest: boolean;
}

function secretBytes(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  payload: AccessTokenPayload,
  config: ServerConfig,
  expiresIn: string = payload.isGuest ? '24h' : '15m',
): Promise<string> {
  return new SignJWT({
    name: payload.name,
    email: payload.email,
    color: payload.color,
    isGuest: payload.isGuest,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretBytes(config.jwtAccessSecret));
}

export async function verifyAccessToken(
  token: string,
  config: ServerConfig,
): Promise<AccessTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretBytes(config.jwtAccessSecret));
    if (typeof payload.sub !== 'string') return null;
    return {
      sub: payload.sub,
      name: typeof payload['name'] === 'string' ? payload['name'] : 'Guest',
      email: typeof payload['email'] === 'string' ? payload['email'] : null,
      color: typeof payload['color'] === 'string' ? payload['color'] : '#4438d6',
      isGuest: Boolean(payload['isGuest']),
    };
  } catch {
    return null;
  }
}

export async function signRefreshToken(
  userId: string,
  config: ServerConfig,
): Promise<string> {
  return new SignJWT({ tokenType: 'refresh' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secretBytes(config.jwtRefreshSecret));
}

export async function verifyRefreshToken(
  token: string,
  config: ServerConfig,
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secretBytes(config.jwtRefreshSecret));
    if (payload['tokenType'] !== 'refresh' || typeof payload.sub !== 'string') return null;
    return payload.sub;
  } catch {
    return null;
  }
}
