# Time, memory and size limits

Sources:
- https://docs.netlify.com/build/functions/overview/#default-deployment-options
- https://docs.netlify.com/build/functions/background-functions/
- https://docs.netlify.com/build/functions/lambda-compatibility/#streaming-functions

| Type | Limit |
|---|---|
| Synchronous function | **60 s** execution (not configurable on Free) |
| Streaming function | **60 s**; response body up to **20 MB** |
| Background function | **15 min**; returns 202 at once; **retried after 1 min, then 2 min** if it errors |
| Memory | 1024 MB default |
| Request/response (buffered) | 6 MB payload |
| Env vars available to functions | 4 KB total (AWS Lambda limit) |

## Patterns
- Claude turns that can exceed 60 s: kick off a **background function**, write progress/result to **Netlify Blobs** keyed by job id, browser polls a sync function (or use the 60 s streaming window for short turns).
- Background retries mean handlers must be **idempotent** — use a job id and `onlyIfNew` writes.
- Never rely on in-memory state between invocations.
