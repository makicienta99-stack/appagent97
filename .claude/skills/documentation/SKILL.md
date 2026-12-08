---
name: documentation
description: "Write and maintain CleanConnect docs in docs/ (decisions, schemas, flows, runbooks). Use when a change alters behavior, architecture, a decision or a setup step."
---

# Documentation

- Docs live in `docs/` as markdown. The index is `docs/README.md`; add new files there.
- Decisions go in `docs/decisions.md` as a new `D-00N` entry (date, decision, why, consequences, when to revisit). Never rewrite an old entry; supersede it with a new one.
- Use tables for comparisons, fenced code for commands and config, and plain English.
- Cite official sources (Netlify, Supabase, MDN, Claude, GitHub) with links when a number or limit is stated.
- Label estimates and assumptions as such.
- Keep docs-only commits separate when possible: the Netlify `ignore` build skips them, so they cost no deploy credits.
