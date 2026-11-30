import {createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes: Buffer) {
  let accumulator = 0, bits = 0, result = '';
  for (const byte of bytes) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += alphabet[(accumulator >>> bits) & 31];
    }
  }
  if (bits) result += alphabet[(accumulator << (5 - bits)) & 31];
  return result;
}

export function encryptFactor(key: Buffer, adminId: string, secret: Buffer) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(adminId));
  const value = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), value]).toString('base64url');
}

export function decryptFactor(key: Buffer, adminId: string, value: string) {
  const data = Buffer.from(value, 'base64url');
  if (data.length !== 48) throw new Error('Invalid encrypted admin factor');
  const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  cipher.setAAD(Buffer.from(adminId));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
}

export function factorCode(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export function factorStep(secret: Buffer, code: string, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return undefined;
  const step = Math.floor(now / 30_000);
  const supplied = Buffer.from(code);
  return [step, step - 1, step + 1].find(candidate =>
    candidate >= 0 && timingSafeEqual(supplied, Buffer.from(factorCode(secret, candidate))));
}
