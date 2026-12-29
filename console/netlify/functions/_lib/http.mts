// Small HTTP helpers. Every console response is private and never cached (docs/04 §5).
export const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/** Generic error body: a stable code only, never upstream text. */
export const fail = (status: number, error: string, extra: Record<string, unknown> = {}) => json(status, { error, ...extra });

export type ReadResult = { ok: true; value: Record<string, unknown> } | { ok: false; response: Response };

/** Read a JSON object body with a byte cap; requires Content-Type application/json. */
export async function readJson(req: Request, maxBytes: number): Promise<ReadResult> {
  const ct = req.headers.get('content-type') ?? '';
  if (!/^application\/json(\s*;|$)/i.test(ct)) return { ok: false, response: fail(415, 'json_required') };
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > maxBytes) return { ok: false, response: fail(413, 'too_large') };
  let buf: ArrayBuffer;
  try { buf = await req.arrayBuffer(); } catch { return { ok: false, response: fail(400, 'bad_request') }; }
  if (buf.byteLength > maxBytes) return { ok: false, response: fail(413, 'too_large') };
  try {
    const v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, response: fail(400, 'bad_request') };
    return { ok: true, value: v as Record<string, unknown> };
  } catch {
    return { ok: false, response: fail(400, 'bad_request') };
  }
}

/** True when every key of `obj` is in `allowed` (reject unknown fields). */
export const onlyKeys = (obj: Record<string, unknown>, allowed: string[]) => Object.keys(obj).every((k) => allowed.includes(k));

/** Server-Sent Events frame. Data is JSON, so a newline in agent text can never break the framing. */
export const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
