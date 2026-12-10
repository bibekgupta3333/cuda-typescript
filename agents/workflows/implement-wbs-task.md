# Workflow: implement a WBS task

1. **Pick** a task from `docs/plan/wbs.md` whose dependencies are `done`. Set it
   to `doing`.
2. **Read** `AGENTS.md`, the role file for the package, the docs linked from the
   task, and `MEMORY.md`.
3. **Plan** briefly. If the task needs a decision not covered by an ADR, follow
   [record-decision](record-decision.md) first.
4. **Test first** where practical. Cover the levels the WBS testing strategy
   assigns to the layer, including error paths through fault injection; gate
   hardware tests (`docs/guides/testing.md`).
5. **Implement** following `docs/standards/coding-standards.md`.
6. **Verify:** `pnpm check` is green (includes coverage gates). For hardware tasks, also run on the
   required hardware and note GPU/OS/driver/Node.
7. **Document** in the same change: affected docs, package README, WBS status
   (`done`), `MEMORY.md` for any gotcha, and `pnpm changeset` for package changes.
8. **Review** with the `reviewer` role and fix the findings before opening a PR.
