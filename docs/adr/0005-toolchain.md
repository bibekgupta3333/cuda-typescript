# 0005. TypeScript 6.0, ESLint + typescript-eslint, Prettier, Vitest

- Status: Accepted
- Date: 2026-12-09

## Context

TypeScript 7.0 (the native port) is the npm `latest`, but typescript-eslint
8.75 supports `typescript <6.1` and typedoc 0.28 supports up to 6.0.

## Decision

- TypeScript **6.0.x**, strict, `NodeNext`, ESM only, `tsc -b` for builds.
- ESLint 10 flat config + typescript-eslint `strictTypeChecked` +
  `stylisticTypeChecked`, with rules that enforce
  `docs/standards/coding-standards.md`. Prettier formats; `eslint-config-prettier`
  turns off the conflicting lint rules.
- Vitest 5 with `projects` (one per package).
- Exact versions pinned in `package.json`; upgrades are deliberate.

## Consequences

- Move to TypeScript 7 once typescript-eslint and typedoc support it (record it in a new ADR).
