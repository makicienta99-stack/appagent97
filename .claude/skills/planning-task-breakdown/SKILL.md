---
name: planning-task-breakdown
description: "Break a CleanConnect goal into small, ordered tasks with owners, acceptance criteria and dependencies. Use when starting any feature, release or multi-agent piece of work."
---

# Planning and task breakdown

1. Restate the goal in one sentence and link the doc it touches (`docs/01`–`05`, `docs/decisions.md`).
2. Check it against the decisions in `docs/decisions.md` (no servers, commits go straight to `main`, Netlify Free plan, fine-grained token). Flag any conflict before planning.
3. Split the work into tasks of at most half a day. For each task, write:
   - **Owner:** an agent id from `docs/expert-roster.md`
   - **Inputs / outputs:** files and paths
   - **Acceptance criteria:** testable statements
   - **Depends on:** task ids
4. Mark the tasks that can run **in parallel** (no shared files, no ordering dependency).
5. Always add review tasks: `security-expert` for anything touching auth, RLS, secrets, Functions or the console; `qa-engineer` for tests.
6. Batch work into as few production deploys as possible (Netlify Free: 15 of 300 credits per deploy).

Output a markdown table: `id | task | owner | depends on | parallel group | acceptance criteria`.
