---
name: git-github-workflow
description: "Git and GitHub conventions for CleanConnect: commits, messages, main-branch flow, conflict handling. Use when preparing commits or agent change proposals."
---

# Git and GitHub workflow

- Approved Agent Console changes are committed **straight to `main`** as one atomic commit (D-002). The ref update is non-force: if `main` moved, refresh the proposal and review it again.
- Commit message: `<area>: <imperative summary>` on the first line (≤ 72 characters), then a body explaining why. Console commits use `agent(<name>): <summary>` plus an `Approved-by:` trailer.
- One logical change per proposal; batch related files together (each push to `main` = one 15-credit deploy).
- Never commit `.env*`, secrets, build output or `node_modules/`.
- Rollback: Netlify instant rollback first, then `git revert` the commit.
- `.claude/**` changes (agents and skills) are committed by the leader through Claude Code, never through the console.
