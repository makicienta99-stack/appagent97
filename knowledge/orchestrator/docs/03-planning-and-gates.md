# Planning waves and the release gate

Sources:
- https://code.claude.com/docs/en/agent-teams#best-practices
- https://code.claude.com/docs/en/sub-agents
- CleanConnect `docs/decisions.md` (D-001…D-004) and `CLAUDE.md`

## The CleanConnect loop
1. **Plan:** split the goal into tasks with one owner, the files it may touch, acceptance criteria and dependencies.
2. **Design wave (parallel):** software-architect + ux-designer-apple-hig (Wren) + ui-designer-apple-liquid-glass (Sable).
3. **Build wave (parallel, separate files):** supabase-integration-expert, mobile-pwa-expert, agent-console-engineer, netlify-engineer, payments-engineer.
4. **Gate wave (parallel):** security-expert + qa-engineer. **Nothing reaches the leader until both report PASS.**
5. **Report:** one summary for the leader, with what changed, test evidence, and the approval request.

## Free-plan discipline (D-003)
Every production deploy costs 15 of 300 monthly credits: batch a feature's approved files into **one** commit (Git Data API), and prefer Deploy Previews (0 credits) for QA.
