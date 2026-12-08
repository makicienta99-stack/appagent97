# Delegating to subagents (how the orchestrator runs the team)

Source: https://code.claude.com/docs/en/sub-agents (read 2026-12-08)

## Facts from the docs
- Each subagent runs in **its own context window** with its own system prompt, tools and permissions, and **returns its result to the caller** — the main conversation only sees the final report.
- Claude delegates based on the task, the subagent's **`description`**, and context; you can also name the subagent explicitly ("use the security-expert").
- Custom subagents spawned from the main conversation **start in the background by default**; several can run **in parallel**. `background: true` keeps one in the background even when asked to wait.
- A subagent's `skills:` preload full skill content; `tools`/`disallowedTools` limit what it can do. Restrict which subagents a lead can spawn with `tools: Agent(name1, name2)`.
- Subagents can be **resumed** with their context to continue work.
- Start a session as an agent: `claude --agent orchestrator`.

## CleanConnect rules derived from this
- Only the orchestrator has `Agent(...)`; experts have `disallowedTools: Agent`, so every handoff comes back to the orchestrator.
- Brief each expert with everything it needs (it does not see this conversation): goal, files, constraints, acceptance criteria, and the decisions that apply.
- Launch independent tasks in the **same turn** (parallel); chain only true dependencies.
