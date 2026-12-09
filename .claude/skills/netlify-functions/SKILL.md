---
name: netlify-functions
description: "Write Netlify Functions for CleanConnect: modern default-export handlers, config routes, streaming, background mode, limits, idempotency. Use when creating or changing anything in netlify/functions/."
---

# Netlify Functions

```ts
import type { Config, Context } from "@netlify/functions";
export default async (req: Request, context: Context) => new Response("ok");
export const config: Config = { path: "/api/thing", method: "POST" };
```

- **Limits:** synchronous and streaming functions get **60 s** (not configurable); streaming responses up to 20 MB; default memory 1024 MB.
- **Streaming:** return `new Response(readableStream, { headers: { "content-type": "text/event-stream" } })`.
- **Background:** `config.background = true` → the client gets a `202` immediately and the return value is discarded. Limit 15 min; on error, Netlify retries after 1 and 2 minutes, so the function must be **idempotent**. Write results to Blobs.
- **Env vars:** read with `Netlify.env.get("NAME")`. Set them in the Netlify UI scoped to Functions; `netlify.toml` env vars are build-time only.
- **Rate limit:** `config.rateLimit` exists, but the Free plan allows only **2 rules per project**, reserved for `agent-chat` and `proposal-approve` on the console project (D-016). Use Blobs counters elsewhere.
- Every console function: verify the session first, return generic errors, send `Cache-Control: no-store`.
- Shared code goes in `netlify/functions/_lib/`.
