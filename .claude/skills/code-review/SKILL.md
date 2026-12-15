---
name: code-review
description: "Review a CleanConnect diff for correctness, clarity, architecture fit and project rules before it is proposed for approval. Use on every change set."
---

# Code review checklist

- [ ] Fits D-001: static front end + Netlify Functions + Supabase only.
- [ ] Touches only allowed paths (see the `ai-agent-safety` skill); no edits to `.claude/**`, `console/**`, `netlify/**`, `netlify.toml`, `tests/unit/**`, `tests/helpers/**` or generated files (`public/dist/**`, `public/js/config.js`, `public/sw-manifest.js`) through the console flow.
- [ ] No secrets, tokens or keys in code, logs or client bundles.
- [ ] Every migration has an explicit security verdict; `public/**` JS using node APIs (`node:`, `child_process`, `require(`, `process.`, `writeFile`, `globalThis[`, non-literal `import()`) is flagged.
- [ ] Every new table has RLS enabled and policies; prices and fees are computed server-side.
- [ ] Errors are handled; Functions return generic error messages.
- [ ] Code is readable: small functions, clear names, no dead code.
- [ ] Tests added or updated, and they pass.
- [ ] Accessibility: semantic HTML, labels, focus, contrast.
- [ ] Docs updated if behavior or a decision changed.

Report findings as `file:line — severity (blocker/major/minor) — issue — fix`. Approve only with zero blockers.
