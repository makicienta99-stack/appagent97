# Claude Code skills (.claude/skills/<name>/SKILL.md)

Source: https://code.claude.com/docs/en/skills (read 2026-12-08)

## Frontmatter (from the docs' reference)
| Field | Notes |
|---|---|
| `name` | Command name in the `/` menu; **defaults to the directory name** |
| `description` | Recommended. What it does and when to use it — Claude decides from this. **Put the key use case first**: `description` + `when_to_use` are truncated at **1,536 characters** in the listing |
| `when_to_use` | Extra trigger phrases; counts toward the 1,536 cap |
| `argument-hint`, `arguments` | Autocomplete hint; named positional args |
| `disable-model-invocation` | `true` = only the user can run it with `/name`; also **can't be preloaded into subagents** |
| `user-invocable` | `false` = hidden from `/` menu, Claude-only background knowledge |
| `allowed-tools` / `disallowed-tools` | Tools pre-approved / removed while the skill is active |
| `context: fork`, `agent` | Run the skill in its own subagent context |
- Substitutions in the body: `$ARGUMENTS`, `$ARGUMENTS[N]`, `$N`, `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}`.
- For the Skills API / claude.ai uploads, only `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools` are allowed — other keys are rejected there.
- Reference content (conventions, facts) vs task content (step-by-step actions, often `disable-model-invocation: true`).

## CleanConnect conventions
- Every skill is reference content preloaded through agents' `skills:` lists, so none use `disable-model-invocation`.
- Keep SKILL.md focused; put long reference material in the agent's `knowledge/` folder instead.
