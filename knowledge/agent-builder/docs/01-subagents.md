# Claude Code subagents (.claude/agents/*.md)

Source: https://code.claude.com/docs/en/sub-agents (read 2026-12-08)

## File format
Markdown file with YAML frontmatter; the body is the subagent's system prompt. Project scope: `.claude/agents/`.

## Frontmatter fields (from the docs' table)
| Field | Required | Notes |
|---|---|---|
| `name` | Yes | Unique, ≤ 256 chars, no `:`; filename need not match |
| `description` | Yes | When Claude should delegate. Add "use proactively" to encourage automatic delegation |
| `tools` | No | Comma-separated or YAML list. Omitted = inherit all tools available to subagents. If nothing resolves, the agent fails to launch |
| `disallowedTools` | No | Removed from the inherited/specified pool. Applied **before** `tools`. A specifier like `Bash(git push *)` still removes the **whole** tool |
| `model` | No | `sonnet`, `opus`, `haiku`, `fable`, a full model ID, or `inherit` |
| `permissionMode` | No | `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `plan` |
| `maxTurns` | No | Stops after N turns, output marked partial |
| `skills` | No | Preload skills: the **full skill content** is injected at startup (first 32 names). Unlisted skills remain invocable via the Skill tool |
| `mcpServers`, `hooks`, `memory`, `background`, `effort`, `isolation`, `omitClaudeMd`, `initialPrompt`, `autoCompactWindow` | No | See docs |
- **camelCase field names must match exactly** — unknown fields are ignored **silently**. Find typos with `claude --debug` and search the log for `does not recognize or apply`.
- Skills with `disable-model-invocation: true` can't be preloaded.
- To keep a subagent from spawning others, omit `Agent` from `tools` or put it in `disallowedTools` (CleanConnect: everyone except the orchestrator).

## Writing good agents
- One clear responsibility per agent; the description says *when* to use it, the body says *how*.
- Least privilege: reviewers get read-only tools.
- End with a handoff format so the orchestrator can route results.
