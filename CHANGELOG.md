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

- WBS restructured after a two-judge review:
  - de-risking spikes S0 to S2 (M0.5) and a Metal walking skeleton (M1a) before
    the full core API (M1b);
  - CUDA work split so its fault injection needs no GPU (3.2a/3.2b, 10.5a/10.5b);
  - pinned staging (3.8) made a prerequisite of async completion (3.5);
  - new tasks: waits that time out or abort (2.9), the device-failure model (2.10),
    sticky-error recovery (3.9), context entry for worker threads (3.10), a
    test-kit scaffold (1.12) and a Metal CI probe (10.16);
  - owners, a spike exception in the Definition of Done, parallel critical-path
    tracks, new risks, and open questions Q6 to Q8.
- Proposed ADR 0009: CUDA async execution, completion and failure model
  (pinned staging, event-based completion with an error path, sticky-error
  handling). The ADR index now defines partial supersession and `See also:`
  pointers.
- Coverage: `*.native.ts` adapters excluded from the PR gate; `pnpm test:hw:metal`
  and `pnpm test:hw:cuda` cover only the active backend's adapters.
- Vitest projects now include `examples/*` packages.
- README no longer links the WBS; the usage sample uses `backend.device(0)`.
- Project renamed from `cuda-javascript` to `cuda-typescript`; `AGENT.md` renamed to `AGENTS.md`.
