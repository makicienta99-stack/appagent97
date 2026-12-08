# Netlify Functions: syntax, routing, config

Sources:
- https://docs.netlify.com/build/functions/get-started/
- https://docs.netlify.com/build/functions/api/
- https://docs.netlify.com/build/functions/overview/

## Facts
- Default directory: `netlify/functions/`. TypeScript (`.mts`) and JavaScript (`.mjs`) are bundled automatically.
- **Modern syntax:** a default export taking a Web `Request` and a `Context`, returning a Web `Response`:
```ts
import type { Config, Context } from "@netlify/functions";
export default async (req: Request, context: Context) => {
  return Response.json({ ok: true });
};
export const config: Config = { path: "/api/health", method: ["GET"] };
```
- `config.path` sets a custom route (string or array, supports `:params` available as `context.params`); without it the function is at `/.netlify/functions/<name>`. `config.method` restricts methods. `config.excludedPath` and `preferStatic` also exist.
- `Context` includes `geo`, `ip`, `requestId`, `site`, `deploy`, `cookies` (`context.cookies.set/get/delete`), `params`.
- **Environment:** `Netlify.env.get("NAME")` (or `process.env.NAME`).
- **Background function:** `export const config = { background: true }` or a filename ending `-background`. Caller gets an immediate **202**; no response body.
- **Streaming:** return a `Response` whose body is a `ReadableStream`.
- **Rate limiting** in code: `config.rateLimit = { windowLimit, windowSize, aggregateBy: ["ip", "domain"] }` (`windowSize` in seconds, max 180), optional `action: "rewrite"` with `to`.
