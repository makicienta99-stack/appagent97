# Agent teams vs subagents

Source: https://code.claude.com/docs/en/agent-teams (read 2026-12-08)

## Facts from the docs
- **Agent teams** coordinate multiple Claude Code instances: one **lead** session, teammates with their own context windows who **message each other directly**, share a **task list** (pending / in progress / completed, with dependencies; blocked tasks aren't self-claimed).
- **Subagents** only report back to the main agent. Use **subagents for quick, focused workers that report back**; use **agent teams when teammates need to share findings, challenge each other, and coordinate on their own**.
- Teams are **experimental and off by default**: enable with `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`.
- Limitations: no session resumption of in-process teammates, task status can lag, one team per session, **no nested teams**, lead is fixed.
- **Best practices:** start with **3–5 teammates**; size tasks as self-contained units with a clear deliverable (a function, a test file, a review) — too small wastes coordination, too large risks wasted effort; **avoid file conflicts** — two teammates editing one file overwrite each other, so give each a separate set of files.

## CleanConnect choice
Default to **subagents** run by the orchestrator (fits our handoff-through-the-orchestrator rule and the security/QA gate). The file-ownership and task-sizing advice applies to our build waves too: each builder owns separate files.
