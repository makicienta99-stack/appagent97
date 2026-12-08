---
name: agent-prompt-design
description: "Write or improve a Claude Code subagent (.claude/agents/*.md) or skill (.claude/skills/*/SKILL.md) for the CleanConnect team. Use when creating, editing or debugging an agent or skill."
---

# Agent and prompt design

**Subagent file** (`.claude/agents/<id>.md`):
- Frontmatter: `name` and `description` are required.
- Optional fields: `tools` / `disallowedTools`, `model` (`opus`/`sonnet`/`haiku`/`inherit`), `effort`, `skills` (preloaded in full, up to 32), `color`, plus our custom `personality` (read by the Agent Console; Claude Code ignores it).
- The body becomes the agent's whole system prompt.
- Only the orchestrator has the `Agent` tool. Every other agent lists `Agent` in `disallowedTools`, so all handoffs go through the orchestrator.

**Skill file** (`.claude/skills/<name>/SKILL.md`):
- `description` comes first: what the skill does + when to use it (the listing is truncated at 1,536 characters).
- Keep the body short and imperative: preloaded content costs tokens every turn.
- Never set `disable-model-invocation: true` on a skill an agent preloads; it blocks preloading.

**Writing rules:**
- State the role, scope, inputs, outputs and handoff format.
- Say what the agent must *not* do.
- Prefer checklists over prose, and remove instructions an agent already follows by default.
- After any change, update `docs/expert-roster.md` so roles, skills and files stay in sync.
