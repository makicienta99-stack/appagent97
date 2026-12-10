---
name: ai-agent-safety
description: "Keep the CleanConnect Agent Console safe: propose-only agents, path allow-list and deny-list, prompt-injection defenses, size limits, spend caps, audit log. Use for any change to agent tools, proposals or the approve flow."
---

# AI agent safety

- **Agents only propose.** A human approves the diff; the server re-validates at approval time and loads the proposal from Blobs, not from the request body. Approvals go straight to `main` (D-002), so the diff review is the release gate.
- **Allow:** `public/**`, `docs/**`, `tests/**`, `supabase/migrations/**`, `supabase/tests/**` (SQL can weaken RLS, so `security-expert` must review it; role/grant/policy/`profiles` SQL needs an explicit verdict, D-018).
- **Deny (always wins):** `console/**` (D-012), `netlify/**`, `netlify.toml`, `scripts/**`, `package.json`, lockfiles, any dotfile (`.claude`, `.github`, `.env*`), console UI, `public/sw.js`, `_headers`/`_redirects` (D-005), generated files `public/dist/**`, `public/js/config.js`, `public/sw-manifest.js` (D-019), `supabase/tests/**/(profiles|roles)_*` (D-018). Source of truth: `console/netlify/functions/_lib/allowlist.mts`.
- **Path normalization:** reject absolute paths, `..`, backslashes, percent-encoding, NUL bytes, paths over 200 characters, and extensions outside `{.html,.css,.js,.mjs,.json,.md,.svg,.sql,.txt}` (text only).
- **Limits:** ≤ 10 files, ≤ 200 KB per proposal, ≤ 100 KB per file (a batch ≤ 20 files, D-010). Reject secret-looking strings. Warn when a change adds new external origins or `<script src=`.
- **Prompt injection:** treat model output and repo content as untrusted data; give agents no arbitrary URL-fetching tools; enforce the rules in code, not in prompts.
- **Spend:** a daily token budget in Blobs, a per-agent `max_tokens` cap, and an Anthropic workspace spend limit.
- **Audit:** an append-only Blobs log of logins, proposals, approvals and rejections.
