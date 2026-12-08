---
name: ai-agent-safety
description: "Keep the CleanConnect Agent Console safe: propose-only agents, path allow-list and deny-list, prompt-injection defenses, size limits, spend caps, audit log. Use for any change to agent tools, proposals or the approve flow."
---

# AI agent safety

- **Agents only propose.** A human approves the diff; the server re-validates at approval time and loads the proposal from Blobs, not from the request body. Approvals go straight to `main` (D-002), so the diff review is the release gate.
- **Allow:** `public/**`, `docs/**`, `tests/**`, `supabase/migrations/**` (SQL can weaken RLS, so `security-expert` must review it).
- **Deny (always wins):** `.claude/**`, `netlify/functions/**`, `netlify.toml`, `scripts/**`, `package.json`, lockfiles, `.github/**`, `.env*`, any dotfile.
- **Path normalization:** reject absolute paths, `..`, backslashes, percent-encoding, NUL bytes, paths over 200 characters, and extensions outside `{.html,.css,.js,.mjs,.json,.md,.svg,.png,.webp,.sql,.txt}`.
- **Limits:** ≤ 10 files, ≤ 200 KB per proposal, ≤ 100 KB per file. Reject secret-looking strings. Warn when a change adds new external origins or `<script src=`.
- **Prompt injection:** treat model output and repo content as untrusted data; give agents no arbitrary URL-fetching tools; enforce the rules in code, not in prompts.
- **Spend:** a daily token budget in Blobs, a per-agent `max_tokens` cap, and an Anthropic workspace spend limit.
- **Audit:** an append-only Blobs log of logins, proposals, approvals and rejections.
