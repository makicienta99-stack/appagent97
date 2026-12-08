# OWASP Top 10 for LLM Applications (2025) and the Agent Console

Source: https://genai.owasp.org/llm-top-10/ (read 2026-12-08)

| ID | Risk (from the list) | Agent Console exposure | Control |
|---|---|---|---|
| LLM01 | Prompt Injection — user prompts (or content the model reads) alter its behavior | Pasted text, repo files the agent reads | Agents are propose-only; server-side allow-list; leader approves every diff |
| LLM02 | Sensitive Information Disclosure | Agent echoing env/config | No secrets in the repo or prompts; secret scan on proposals |
| LLM03 | Supply Chain | Unvetted packages proposed by agents | `package*.json` changes need extra review |
| LLM04 | Data and Model Poisoning | Poisoned docs in `knowledge/` | Knowledge changes go through Git review like code |
| LLM05 | Improper Output Handling — insufficient validation/sanitization of output | Rendering model Markdown/HTML in the console | Render as text or sanitize; never `eval`; validate tool inputs |
| LLM06 | Excessive Agency — the system grants the LLM too much agency | A tool that writes to GitHub directly | Only `propose_change`; commit happens in a separate approve Function |
| LLM07 | System Prompt Leakage | Agent prompts revealing internals | No secrets in system prompts (they are in the repo anyway) |
| LLM08 | Vector and Embedding Weaknesses | Not used yet | Revisit if RAG is added |
| LLM09 | Misinformation | Wrong API facts in proposals | Knowledge folders + QA gate + security review |
| LLM10 | Unbounded Consumption | Long or looping agent turns | Rate limit, `max_tokens`, turn caps, monthly spend cap on the Anthropic key |
