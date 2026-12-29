import { argon2id } from '@noble/hashes/argon2';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const MEMORY_KIB = 19456; // 19 MiB (OWASP Argon2id baseline, lightweight for 384m containers)
const ITERATIONS = 2;
const PARALLELISM = 1;
const HASH_LENGTH = 32;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = argon2id(password, salt, {
    m: MEMORY_KIB,
    t: ITERATIONS,
    p: PARALLELISM,
    dkLen: HASH_LENGTH,
  });
  const saltB64 = salt.toString('base64').replace(/=+$/, '');
  const hashB64 = Buffer.from(hash).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=${MEMORY_KIB},t=${ITERATIONS},p=${PARALLELISM}$${saltB64}$${hashB64}`;
}

export function verifyPassword(password: string, encoded: string): boolean {
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[1] !== 'argon2id') return false;

  const paramsPart = parts[3]!;
  const saltB64 = parts[4]!;
  const hashB64 = parts[5]!;

  const mMatch = /m=(\d+)/.exec(paramsPart);
  const tMatch = /t=(\d+)/.exec(paramsPart);
  const pMatch = /p=(\d+)/.exec(paramsPart);
  if (!mMatch || !tMatch || !pMatch) return false;

  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = Buffer.from(
    argon2id(password, salt, {
      m: Number(mMatch[1]),
      t: Number(tMatch[1]),
      p: Number(pMatch[1]),
      dkLen: expected.length,
    }),
  );

  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
