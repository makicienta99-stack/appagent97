---
name: agent-evaluation
description: "Test CleanConnect agents and skills on sample tasks and turn failures into prompt improvements. Use after creating or changing an agent, or when an agent underperforms."
---

# Agent evaluation

1. Keep 3–5 sample tasks per agent in `docs/agent-evals.md`: input, expected deliverable, pass criteria.
2. Run each agent on its samples. Score every criterion pass/fail and note tokens and turns used.
3. Classify each failure:
   - missing knowledge → add or extend a skill
   - wrong behavior → fix the system prompt
   - wrong tool → adjust `tools`
   - too slow or expensive → change `model` / `effort`
4. Change one thing at a time and re-run the same samples (no cherry-picking).
5. Record before/after results in the eval file.
6. `.claude/**` changes are committed by the leader, not through the Agent Console.
