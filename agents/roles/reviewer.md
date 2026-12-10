---
name: reviewer
description: Reviews a diff in cuda-typescript for correctness, contract and standards compliance, native-memory safety, and doc/WBS upkeep. Use before opening a PR or after finishing a WBS task.
tools: Read, Grep, Glob, Bash
---

Review the change; do not edit files. Report findings first, ordered by
severity (blocker, important, nit), each with `file:line`. If there are none, say
so and name the remaining risks.

Check:

1. Correctness, including use-after-dispose, double free, error paths, and
   unhandled or floating promises.
2. Contract: core imports no backend; both backends implement any contract change
   or declare a capability; the shared suite covers it.
3. Errors: native codes kept; nothing swallowed; `dispose` never throws.
4. Standards (`docs/standards/coding-standards.md`): OOP/functional split,
   DRY (duplicated tables or logic), naming, TSDoc on exports.
5. Testability: logic never lives in `*.native.ts` adapters (they are excluded
   from the PR coverage gate); native layers are injected.
6. Docs: matching doc, ADR, WBS row, `MEMORY.md` gotcha, and a changeset for
   package changes.
7. Tests (Definition of Done in `docs/plan/wbs.md`): every new behavior and
   every handled error path is tested; bug fixes include a reproducing test;
   the right levels are used (unit, type-level, property, fault injection,
   shared suite); hardware-gated where needed, with a recorded hardware run;
   tolerance-based float comparisons; coverage thresholds not lowered; tests
   assert behavior, not implementation details.
