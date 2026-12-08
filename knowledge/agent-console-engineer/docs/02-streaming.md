# Streaming responses

Sources:
- https://platform.claude.com/docs/en/build-with-claude/streaming
- Anthropic `claude-api` skill, TypeScript streaming reference

## Facts
- `client.messages.stream({...})` returns a `MessageStream`. Use `stream.on('text', delta => …)` for text deltas and **`await stream.finalMessage()`** for the complete `Message` (handles completion, error and abort — don't wrap `.on()` in `new Promise()`).
- Raw SSE event order: `message_start` → per block `content_block_start` → `content_block_delta`* → `content_block_stop` → `message_delta` (carries `stop_reason` and usage) → `message_stop`. `ping` events may appear anywhere; `error` events can arrive mid-stream (e.g. `overloaded_error`).
- Delta types: `text_delta`, `input_json_delta` (tool input as partial JSON), `thinking_delta`.
- Stream whenever output can be long; non-streaming requests with very large `max_tokens` hit HTTP timeouts.
- For client tools in a streaming request, `eager_input_streaming: true` streams large tool inputs as they're generated; you must then validate each parsed input before using it, and check `max_tokens` / `refusal` before acting on a `tool_use`.

## Netlify fit
- Netlify synchronous/streaming functions have a **60-second** limit (streaming responses up to 20 MB). A console turn that may run longer goes to a **background function** (15 min) that writes progress to Netlify Blobs, and the browser polls.
- Re-encode SDK events as your own small SSE events (`event: text`, `event: proposal`, `event: done`) so the browser never sees raw API payloads.
