# Architecture Decision Records

Sources:
- https://adr.github.io/
- https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions (Michael Nygard)

## Facts
- An ADR captures **one** architecturally significant decision with its **context** and **consequences** (Nygard).
- Nygard's sections: **Title, Status (proposed/accepted/deprecated/superseded), Context, Decision, Consequences**.
- Keep ADRs short, numbered, immutable once accepted — supersede with a new record instead of editing.
- The collection forms the project's decision log (adr.github.io).

## CleanConnect
Decisions are `D-00N` entries in `docs/decisions.md` (leader decisions are binding). The architect drafts entries with Status "proposed"; the leader accepts. See example 01.
