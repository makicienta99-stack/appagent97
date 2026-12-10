// Calls to the console Functions. Every call carries `Authorization: Bearer <access token>` (no cookies, D-016).
// The server answers with stable error codes only; the UI maps them to Wren's strings.
import { getAccessToken } from './auth.js';

let onAuthLost = () => {};
/** Called with 'signed_out' (401) or 'mfa_required' (403) so the app can route back to sign-in / MFA. */
export function setAuthLostHandler(fn) { onAuthLost = fn; }

export async function api(path, { method = 'GET', body, signal } = {}) {
  if (!navigator.onLine) return { ok: false, status: 0, error: 'offline' };
  const token = await getAccessToken();
  if (!token) { onAuthLost('signed_out'); return { ok: false, status: 401, error: 'sign_in_required' }; }
  let res;
  try {
    res = await fetch(path, {
      method,
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    return { ok: false, status: 0, error: e?.name === 'AbortError' ? 'aborted' : 'network' };
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body */ }
  if (res.status === 401) onAuthLost('signed_out');
  if (res.status === 403 && data?.error === 'mfa_required') onAuthLost('mfa_required');
  return { ok: res.ok, status: res.status, data, error: res.ok ? null : (data?.error ?? 'generic') };
}

/** Parse an SSE byte stream from fetch into (event, data) calls. Exported for tests. */
export async function readSse(body, onEvent) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = 'message';
      const data = [];
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      }
      if (!data.length) continue;
      try { onEvent(event, JSON.parse(data.join('\n'))); } catch { /* ignore a malformed frame */ }
    }
  }
}

/** POST /api/agent-chat and stream events. Resolves with { ok, status, error } when the stream ends. */
export async function streamChat(payload, onEvent, signal) {
  if (!navigator.onLine) return { ok: false, status: 0, error: 'offline' };
  const token = await getAccessToken();
  if (!token) { onAuthLost('signed_out'); return { ok: false, status: 401, error: 'sign_in_required' }; }
  let res;
  try {
    res = await fetch('/api/agent-chat', {
      method: 'POST',
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    return { ok: false, status: 0, error: e?.name === 'AbortError' ? 'aborted' : 'network' };
  }
  if (!res.ok || !res.body) {
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.status === 401) onAuthLost('signed_out');
    if (res.status === 403 && data?.error === 'mfa_required') onAuthLost('mfa_required');
    return { ok: false, status: res.status, error: data?.error ?? (res.status === 429 ? 'rate_limited' : 'generic') };
  }
  try {
    await readSse(res.body, onEvent);
  } catch (e) {
    return { ok: false, status: 0, error: e?.name === 'AbortError' ? 'aborted' : 'network' };
  }
  return { ok: true, status: 200, error: null };
}
