# Changelog

Repository-level changes. Package changes are recorded with
[changesets](https://github.com/changesets/changesets) and appear in each
package's own `CHANGELOG.md` once released.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Monorepo foundation (WBS 1.x): pnpm workspaces, Node 26 via `.node-version`,
  TypeScript 6.0 project references, ESLint + Prettier, Vitest projects,
  changesets and a CI workflow.
- Package scaffolds: `@cuda-typescript/core`, `@cuda-typescript/cuda-bindings`,
  `@cuda-typescript/cuda`, `@cuda-typescript/metal`, `cuda-typescript`.
- Documentation: research, architecture, ADRs 0001-0008, WBS, guides, coding standards.
- Testing plan in the WBS: Definition of Done, testing strategy (13 test levels),
  coverage targets, and section 10.0 test infrastructure tasks.
- Coverage gates (`@vitest/coverage-v8`, thresholds per scope); `pnpm check` runs `test:coverage`.
- Agent framework: `AGENTS.md`, `agents/` roles and workflows, `CLAUDE.md` importing `AGENTS.md`.

### Changed

- Project renamed from `cuda-javascript` to `cuda-typescript`; `AGENT.md` renamed to `AGENTS.md`.
