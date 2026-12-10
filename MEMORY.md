# MEMORY.md

Lasting project knowledge: decisions, constraints, and gotchas that aren't obvious from the code or git history. Keep entries short and dated (YYYY-MM-DD). Update or remove entries that stop being true.

## Decisions

<!-- - YYYY-MM-DD: Decision — why -->

- 2026-12-09: Project renamed and moved from `cuda-javascript` to `cuda-typescript` (`/Users/bibekgupta/Downloads/projects/cuda-typescript`).
- 2026-12-09: Two backends from day one: CUDA (NVIDIA) and Metal/MPS (Apple). Metal is built first because the dev machine (Apple M4 Pro) can verify it; see docs/plan/wbs.md.
- 2026-12-09: Reference implementation is NVIDIA/cuda-python, shallow-cloned at `../cuda-python` (commit c38bf5e). Study its layering (pathfinder → bindings → core) before designing the TS equivalent.

## Constraints

- This Mac cannot run CUDA. CUDA work needs an NVIDIA host (WBS open question Q1).
- Only Xcode Command Line Tools are installed: the offline `metal` compiler is missing, so MSL is compiled at runtime (`newLibraryWithSource`).

## Gotchas

- TypeScript 7.0 is npm `latest`, but typescript-eslint 8.75 and typedoc 0.28 need `typescript <6.1`. Stay on 6.0.x (ADR 0005).
- Node 25+ no longer bundles corepack; install pnpm separately.
- Vitest runs Node tests in Vite's SSR environment: workspace source resolution needs `ssr.resolve.conditions` (not `resolve.conditions`), and projects need `extends: true` to inherit the root config. Without that, tests silently import the built `dist/`.
- Windows git checks out CRLF by default; `.gitattributes` forces LF so Prettier passes in Windows CI. Keep it when adding file types.
- ESLint's typed linting only sees files in a tsconfig: test folders need their own `tsconfig.json` extending `tsconfig.test.json`.
