import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALGO = 'aes-256-gcm';

function resolveKeyBuffer(rawKey = process.env.INTEGRATION_ENCRYPTION_KEY || '') {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) {
    throw new Error('INTEGRATION_ENCRYPTION_KEY is not configured');
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  // Allow arbitrary secret string by deriving 32-byte key deterministically
  return createHash('sha256').update(trimmed).digest();
}

export function encryptSecret(plaintext, rawKey = process.env.INTEGRATION_ENCRYPTION_KEY) {
  if (!plaintext) return '';
  const key = resolveKeyBuffer(rawKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(ciphertext, rawKey = process.env.INTEGRATION_ENCRYPTION_KEY) {
  if (!ciphertext) return '';
  const parts = String(ciphertext).split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted token payload');
  }
  const key = resolveKeyBuffer(rawKey);
  const iv = Buffer.from(parts[0], 'base64url');
  const tag = Buffer.from(parts[1], 'base64url');
  const data = Buffer.from(parts[2], 'base64url');
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function generateStateNonce() {
  return randomBytes(24).toString('base64url');
}

export function generatePkcePair() {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge, method: 'S256' };
}
