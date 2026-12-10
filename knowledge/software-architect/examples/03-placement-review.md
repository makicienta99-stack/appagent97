# Example 03: a placement ruling (where does this feature's code and data live?)

**Request:** "Cleaners upload before/after photos; customers see them; an AI summary of the job is generated."

| Piece | Placement | Why (knowledge note) |
|---|---|---|
| Upload/view photos | Browser → Supabase Storage, private bucket `job-photos`, RLS on `storage.objects` | Storage enforces RLS; no Function hop needed (supabase-architecture, storage access control) |
| Thumbnails | Generated client-side before upload (canvas, 1280 px max) | No server to run image jobs (D-001); saves Storage on the Free plan |
| AI job summary | Background Netlify Function (`job-summary-background`), result saved to `bookings.summary` through a `security definer` RPC called with the caller's user token and the publishable key (no secret key, D-016; RLS + RPC checks decide who may write) | Claude key must stay server-side; may exceed 60 s; idempotent on booking id because background functions retry |
| Trigger for summary | Cleaner taps "Finish job" → PWA calls `/api/jobs/:id/finish` (sync Function) which enqueues the background run | Keeps the user request under 60 s |
| Status updates | Supabase Realtime on `bookings` (RLS applies) | Live UI without polling |

**Rejected:** Supabase Edge Function for the summary (violates D-001: one server runtime); storing photos in Netlify Blobs (no per-user RLS).

Handoff → orchestrator: supabase-integration-expert (bucket + policies + `summary` column), netlify-engineer + agent-console-engineer (background function), mobile-pwa-expert (upload UI), then security + QA.
