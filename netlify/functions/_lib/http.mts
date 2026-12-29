// Shared HTTP helpers for the customer Functions (owner: supabase-auth-engineer).
// Every response carries `Cache-Control: private, no-store`. Error bodies are `{ error: '<code>' }`
// with a short machine code only: no upstream text, no tokens, no personal data.

/** Headers on every response from a Function that touches user data. */
export const NO_STORE: Readonly<Record<string, string>> = Object.freeze({
  'Cache-Control': 'private, no-store',
});

/** JSON response with `no-store`. `body` must never contain tokens or upstream error text. */
export function json(status: number, body: unknown, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders, ...NO_STORE },
  });
}

/** 501 for a feature that is modeled but not connected (D-019 item 3). `code` is e.g. 'payments_not_enabled'. */
export function notEnabled(code: string): Response {
  return json(501, { error: code });
}

export type ReadJsonResult = { ok: true; data: unknown } | { ok: false; response: Response };

/**
 * Read a JSON request body with a hard size cap, even when Content-Length is missing or false.
 * - bigger than `maxBytes`  -> 413 { error: 'payload_too_large' }
 * - empty or not valid JSON -> 400 { error: 'invalid_json' }
 * The caller still validates the shape (reject unknown fields, check types).
 */
export async function readJson(req: Request, maxBytes: number): Promise<ReadJsonResult> {
  const tooLarge = { ok: false as const, response: json(413, { error: 'payload_too_large' }) };
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge;

  let text = '';
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return tooLarge;
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, response: json(400, { error: 'invalid_json' }) };
    }
    const all = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      all.set(c, at);
      at += c.byteLength;
    }
    text = new TextDecoder().decode(all);
  }
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, response: json(400, { error: 'invalid_json' }) };
  }
}
