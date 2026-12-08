# Netlify Blobs

Source: https://docs.netlify.com/build/data-and-storage/netlify-blobs/ (read 2026-12-08)

## API (verbatim signatures)
- `getStore(name, { region, siteID, token })` — site-wide store, **persists across deploys**, all contexts. Default region **`us-east-2`** unless set.
- `getDeployStore(name, …)` — scoped to one deploy.
- `await store.set(key, value, { metadata, onlyIfMatch, onlyIfNew })` → `{ modified, etag }`. Value: `ArrayBuffer`, `Blob` or string.
- `await store.setJSON(key, value, { metadata, onlyIfMatch, onlyIfNew })`.
- `await store.get(key, { consistency, type })` — `type`: `arrayBuffer | blob | json | stream | text` (default text). Missing → `null`.
- `await store.getWithMetadata(key, { consistency, etag, type })` → `{ data, etag, metadata }` or `null`.
- `await store.delete(key)`; `await store.list({ directories, paginate, prefix })` → `{ blobs: [{ etag, key }], directories }`.

## Consistency
- Default **eventual**: new blobs are available immediately; **updates and deletes propagate within 60 seconds**.
- `consistency: "strong"` per store or per read for read-after-write (slower reads). The CLI always uses strong.

## Limits
- Store names: no `/` or `:`, ≤ 64 bytes. Keys: non-empty, can't start with `/`, ≤ **600 bytes**. Object ≤ **5 GB**; metadata ≤ **2 KB**.

## CleanConnect uses
- `agent-jobs`: background job progress/results (`setJSON(jobId, …, { onlyIfNew: true })` on create).
- `console-audit`: append-only audit entries (`audit/<ISO time>-<id>`).
- `rate-counters`: per-IP counters for endpoints beyond the 2 Free-plan rate-limit rules — use **strong** consistency and `onlyIfMatch` (example 03).
