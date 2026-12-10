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

- WBS: added de-risking spikes S1/S2 (M0.5) and a Metal walking skeleton (M1a)
  before the full core API (M1b); fixed task dependencies (1.9 moved to 2.8, 10.5
  waits for the native interfaces); added pinned host memory (3.8), the `*.native.ts`
  coverage convention (10.15), new risks and open questions Q6 to Q8.
- Proposed ADR 0009: CUDA completion through host callbacks instead of koffi
  worker threads (CUDA contexts are per thread).
- README no longer links the WBS; the usage sample uses `backend.device(0)`.

- Project renamed from `cuda-javascript` to `cuda-typescript`; `AGENT.md` renamed to `AGENTS.md`.
