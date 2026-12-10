// Builds unsigned-looking HS256 JWTs for guard tests. The guard's Supabase calls are STUBBED, so the
// signature is never verified here; real signature checks are Supabase's job and are covered by e2e (live).
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function makeJwt(claims = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: '00000000-0000-0000-0000-00000000000a', aud: 'authenticated', role: 'authenticated',
    aal: 'aal1', session_id: 'sess-1', iat: now, exp: now + 3600, ...claims };
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.c2lnbmF0dXJl`;
}
