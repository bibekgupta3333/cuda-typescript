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
- CUDA (verified against NVIDIA docs, 2026-12-09):
  - `cuLaunchHostFunc` callbacks are not called after a context error, so a wait relying only on them hangs. Always keep an event-query error path (ADR 0009).
  - Async copies to and from pageable memory (any JS `ArrayBuffer`) can block the host; use pinned staging.
  - Contexts are current per thread; stream-ordered calls on explicit streams take the stream's context.
- Metal: `makeCommandBuffer` blocks the calling thread when the queue's command buffers (default 64) are all in flight; apply back-pressure on the JS side.
- Coverage: `*.native.ts` adapters are excluded from the PR gate; `pnpm test:hw:metal|cuda` (Vitest `--mode hw-<backend>`) covers only that backend's adapters.
- ESLint's typed linting only sees files in a tsconfig: test folders need their own `tsconfig.json` extending `tsconfig.test.json`.
- 2026-12-09: Contract constructors are public (no modifier), not `protected`. A TypeScript subclass without its own constructor inherits a protected one, so `new MetalStream()` fails to compile, and the obvious fix (`constructor() { super(); }`) is rejected by `no-useless-constructor`. `abstract` already blocks `new Stream()`.
- 2026-12-09: Vitest type tests (`*.test-d.ts`) are type-checked with `typecheck.tsconfig: './test/tsconfig.json'`, resolved per project root, so a package adding type tests needs `test/tsconfig.json`. Type-checking is experimental in Vitest 5; pin Vitest when upgrading.
- 2026-12-09: Metal addon (W2): a local named `id` in Objective-C++ shadows the `id` type and breaks every later declaration with confusing errors; `NODE_API_ADDON(ns::Class)` fails (the macro pastes the name into an identifier), and an instance method named `Init` hides `Napi::Addon::Init`.
- 2026-12-09: Metal addon (W2): `binding.gyp` lives in `packages/metal/native/`, not the package root, because pnpm/npm run `node-gyp rebuild` implicitly for a root `binding.gyp`, which would break `pnpm install` on Linux and Windows. Build with `pnpm build:native`.
- 2026-12-09: Metal (W2): `leaks --atExit` reports one 448-byte `node::AsyncResource` per environment that called `init()`: Node's own threadsafe-function object, never freed at main-thread exit. It doesn't grow with work. Releasing the function at environment teardown didn't remove it and could race Node's own cleanup, so it's accepted.
- 2026-12-09: Metal (W2): `pnpm add node-gyp@13.2.0` (released that day) made pnpm 11 write a `minimumReleaseAgeExclude` into `pnpm-workspace.yaml`; pin a version older than a day instead (13.1.0).
- 2026-12-09: Vitest exposes `--mode` as `import.meta.env.MODE`; hardware tests use it to fail, not skip, when the backend is unavailable in `test:hw:*` runs.
