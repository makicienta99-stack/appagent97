---
name: delegation-handoffs
description: "How the orchestrator delegates tasks to CleanConnect experts, runs them in parallel, and passes results between them. Use whenever work moves from one agent to another."
---

# Delegation and handoffs

All handoffs go through the **orchestrator**. Experts never call each other directly: they don't have the `Agent` tool.

**Delegation brief** (send this to every expert):
```
Task id / goal:
Context: links to docs and files; decisions that apply
Inputs: what earlier agents produced (paste the summary, list the files)
Deliverable: exact files or report expected
Acceptance criteria:
Constraints: allowed paths, no secrets, batch into one proposal
Return format: summary, files changed, open questions, suggested next owner
```

**Running in parallel:** start every task in the same parallel group at once (several Agent calls in one turn). Wait for all of them, then merge.

**Handoff return:** each expert ends with `Handoff → <agent-id>: <what they need>`, or `Handoff → orchestrator: done`. The orchestrator decides who goes next. It never forwards raw output without checking it against the acceptance criteria.

**Conflicts:** if two experts disagree, ask `software-architect` for a ruling, or ask the leader if a decision in `docs/decisions.md` is affected.
