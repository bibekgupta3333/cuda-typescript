# Workflow: record a decision (ADR)

1. Copy the template from `docs/adr/README.md` to `docs/adr/NNNN-short-title.md`
   using the next free number.
2. Fill in Context (forces, constraints, evidence such as probes with dates),
   Decision, and Consequences (including the downsides).
3. Add a row to the index in `docs/adr/README.md`.
4. If it replaces an earlier ADR, set the old one to `Superseded by NNNN`;
   change nothing else in it.
5. Update docs that describe the affected area, and `MEMORY.md` if the decision
   comes with a gotcha.
