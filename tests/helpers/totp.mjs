// RFC 6238 TOTP (SHA-1, 6 digits, 30 s) with node:crypto, so tests need no extra dependency.
import crypto from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Decode(s) {
  let bits = '';
  for (const ch of s.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase()) bits += B32.indexOf(ch).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
export function totp(secret, at = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/**
 * A code nobody else has used in this 30 s step. Supabase accepts each TOTP code once, and the suite runs several
 * workers, so the step is claimed with an atomic mkdir in the OS temp dir; if it is taken, wait for the next step.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export async function freshTotp(secret) {
  const tag = crypto.createHash('sha256').update(secret).digest('hex').slice(0, 12);
  const dir = path.join(os.tmpdir(), `cc-totp-${tag}`);
  fs.mkdirSync(dir, { recursive: true });
  for (;;) {
    const step = Math.floor(Date.now() / 30_000);
    try { fs.mkdirSync(path.join(dir, String(step))); return totp(secret, step * 30_000 + 1000); } catch { /* taken */ }
    await new Promise((r) => setTimeout(r, (step + 1) * 30_000 - Date.now() + 500));
  }
}
