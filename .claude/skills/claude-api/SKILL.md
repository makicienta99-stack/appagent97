---
name: claude-api
description: "Call the Claude Messages API from Netlify Functions with the official @anthropic-ai/sdk: models, streaming, tool use, refusals, caching, cost control. Use when writing or reviewing any code that talks to Claude."
---

# Claude API (from Netlify Functions only)

- SDK: `@anthropic-ai/sdk`. The key comes from `Netlify.env.get("ANTHROPIC_API_KEY")`, server-side only.
- **Models:**
  - default `claude-opus-5-5` ($4/$20 per million tokens)
  - `sonnet` → `claude-sonnet-5-5` ($2/$10)
  - `haiku` → `claude-haiku-5-5` ($0.10/$0.50)
  - Use exact IDs; never append dates.
- **Streaming:** use `client.messages.stream({...})` (or `client.beta.messages.stream` when sending betas) and relay `text` events as SSE. Use `await stream.finalMessage()` for the full result.
- **Thinking:** `thinking: { type: "adaptive" }`. On Opus 5.5, `disabled` and `budget_tokens` return a 400. Set `output_config: { effort }` explicitly (Opus 5.5 defaults to `medium`): `low` for chat, `high` for code proposals.
- **Tools:** `tool_choice: {type: "tool"|"any"}` returns a **400** on Opus 5.5 and Sonnet 5.5. Use `auto` + `strict: true` + a system prompt that names the tool. Validate tool input against the schema yourself before using it.
- **Refusals:** send `betas: ["server-side-fallback-2026-07-01"]` and `fallbacks: "default"`. Always check `stop_reason` (`refusal`, `max_tokens`) before acting on content.
- **No assistant prefill** on current models (400).
- **Caching:** put `cache_control: { type: "ephemeral" }` on the stable system prompt. Check `usage.cache_read_input_tokens`.
- **Errors:** catch typed SDK errors (`Anthropic.RateLimitError`, `APIError`); never relay upstream error bodies to the browser.
- **Budget:** check the daily token budget in Blobs before each call, record `usage` afterwards, and cap `max_tokens`.
- **Docs:** https://platform.claude.com/docs/en/api/messages
