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
- Metal (2026-12-09, WBS 10.16): GitHub-hosted macOS runners are not GPU-less. They expose an `Apple Paravirtual device` that runs compute, so `hasMetal()` is true in CI and Metal-gated tests run there; it lacks `apple6`+/`metal3`, so gate feature tests on `supportsFamily`. It is not real hardware for the Definition of Done ([note](docs/research/github-macos-metal.md)).
- Metal: `makeCommandBuffer` blocks the calling thread when the queue's command buffers (default 64) are all in flight; apply back-pressure on the JS side.
- Metal addon (spike S2, 2026-12-10; details in docs/research/spike-metal-completion.md):
  - Wrap every N-API entry point in `@autoreleasepool`. Node's main thread never drains a pool, so an autoreleased `MTLBuffer` leaks silently, and `leaks` does not report it.
  - Node deletes a threadsafe function at env teardown whatever its thread count is. Completion handlers must post through a mutex and an alive flag that the TSFN finalizer clears, or a worker exit with work in flight aborts the process.
  - Node `dlclose`s an addon when its last env ends; Metal still holds the handler blocks. Pin the addon with `dlopen(self, RTLD_NODELETE)`, or that same worker exit segfaults.
  - Settling waits inside the TSFN callback can stall timers about 10 ms (Node drains up to 1,000 TSFN calls per wake-up). Queue in the callback and settle in a `setImmediate` drain (max drift 1.5 to 2.9 ms; about 31% slower at 4 in flight).
  - On M4 Pro and macOS 26.4, out-of-bounds or wild GPU accesses and purged buffers produce no command-buffer error, and no compute watchdog fires within 60 s. Writes past a buffer may silently corrupt other memory (not checked); only stores to wild addresses far from any allocation were shown to be dropped. Command-buffer error codes can only be tested through fault injection.
  - ASan from Command Line Tools clang 17 hangs at startup on macOS 26.4 (even for a trivial C program), so it can't be used on this Mac yet.
- Coverage: `*.native.ts` adapters are excluded from the PR gate; `pnpm test:hw:metal|cuda` (Vitest `--mode hw-<backend>`) covers only that backend's adapters.
- ESLint's typed linting only sees files in a tsconfig: test folders need their own `tsconfig.json` extending `tsconfig.test.json`.
