# Claude Messages API and models

Sources:
- https://platform.claude.com/docs/en/api/messages
- https://platform.claude.com/docs/en/about-claude/models/overview
- https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking
- https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
- Anthropic's official `claude-api` skill reference (cached 2026-11-03)

## Facts
- Everything goes through **`POST /v1/messages`**. Official TypeScript SDK: `@anthropic-ai/sdk` (`new Anthropic()` reads `ANTHROPIC_API_KEY`; in a Netlify Function pass `apiKey: Netlify.env.get('ANTHROPIC_API_KEY')`).
- Required body: `model`, `max_tokens`, `messages` (alternating `user`/`assistant`). `system` is a top-level string or blocks.
- **Models (IDs are complete; never add date suffixes):**

| Model | ID | Input / Output $ per 1M tokens |
|---|---|---|
| Claude Opus 5.5 (default) | `claude-opus-5-5` | $4 / $20 |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | $2 / $10 |
| Claude Haiku 5.5 | `claude-haiku-5-5` | $0.10 / $0.50 (≤100K-token prompts) |

  All three have a 1M-token context; Opus/Sonnet support up to 128K output (stream for large `max_tokens`).
- **Thinking:** use `thinking: { type: "adaptive" }` (or omit it). On Opus 5.5, `{type:"disabled"}` and `budget_tokens` return **400**. Depth is controlled by **`output_config: { effort: "low"|"medium"|"high"|"xhigh"|"max" }`**; Opus 5.5's default is **`medium`** — set it explicitly.
- **No assistant prefill** on current models (400). Use structured outputs or tools for format.
- **`stop_reason`** values to handle: `end_turn`, `tool_use`, `max_tokens`, `pause_turn`, `refusal`. On `refusal`, `stop_details.category` explains why (e.g. `cyber`, `bio`).
- **Refusal fallback (opt-in):** on the **beta** namespace (`client.beta.messages.create/stream`), `betas: ["server-side-fallback-2026-07-01"]` + `fallbacks: "default"` re-runs a declined request on a fallback model inside the same call. A final `stop_reason: "refusal"` means the whole chain declined.
- SDK defaults: 10-minute timeout, **2 automatic retries** — don't write your own retry loop. Catch typed errors (`Anthropic.RateLimitError`, `Anthropic.APIError`) most-specific first.

## CleanConnect mapping (from docs/04-agent-console.md)
Agent frontmatter `model: opus|sonnet|haiku` → `claude-opus-5-5` / `claude-sonnet-5-5` / `claude-haiku-5-5`. The key lives only in the Netlify env var `ANTHROPIC_API_KEY`.
