# 0001. Monorepo with pnpm workspaces

- Status: Accepted
- Date: 2026-12-09

## Context

The project needs at least five packages (core, cuda-bindings, cuda, metal,
umbrella) that are released separately but developed together. Users on a Mac
should not have to install CUDA bindings, and vice versa.

## Decision

- One repository with pnpm workspaces (`packages/*`, `examples/*`).
- TypeScript project references (`tsc -b`) for builds in dependency order;
  Vitest `projects` for tests; changesets for per-package versions and changelogs.
- Packages export a `@cuda-typescript/source` condition that points at `src/`,
  so tests and examples run against source without a build.
- No Turborepo/Nx until build times justify it.

## Consequences

- Cross-package changes land in one PR.
- Each package needs its own `package.json`, `tsconfig.json` and `README.md`
  (generated from the same template; see `docs/guides/development-setup.md`).
