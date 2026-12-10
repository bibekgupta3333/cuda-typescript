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
  - 2026-12-09: cuda-python's Cython bindings take enum values from the C headers, so the numeric `CUresult`/`nvrtcResult` codes appear only in the `_v2` error factories (`status == 700 -> IllegalAddressError`). `scripts/generate-cuda-result-tables.ts` joins them to the enum names through the class names (four exceptions are listed in the script).
  - 2026-12-10: koffi 3.5 writes an `_Out_` value only into an existing array slot: pass `[null]`, since `[]` stays empty. That is why `Out<T>` is `[T | null]`. Pointers, including named handle types, come back as `bigint` addresses, and NULL comes back as `null`.
  - 2026-12-09: koffi type names are global per koffi module instance and re-declaring one throws, so `declareDriverTypes` runs once per instance. koffi's install script only builds from source as a fallback; pnpm 11 fails the install on it (`ERR_PNPM_IGNORED_BUILDS`) unless `allowBuilds` names it, and we set `koffi: false` because the prebuilt binaries come from optional dependencies.
  - 2026-12-09: koffi 3.5.0 was published that same day, so pnpm's `minimumReleaseAge` blocked it. `pnpm-workspace.yaml` exempts those exact versions; drop the exemption list once they are old enough.
  - 2026-12-09: `dlopen` reads `LD_LIBRARY_PATH` once at process start, so changing `process.env` later doesn't reach the OS loader. The pathfinder lists `LD_LIBRARY_PATH` entries as explicit absolute candidates for that reason.
  - 2026-12-09: NVRTC 13 dropped `sm_50` to `sm_72` (Maxwell, Pascal, Volta) from `nvrtcGetSupportedArchs`, and PTX can't target an older device, so those GPUs need NVRTC 12; `selectCompileTarget` throws `CompileError` naming the arch. Never pick "the newest supported arch" without capping it at the device's.
  - 2026-12-09: `nvrtcCompileProgram` runs through koffi async on the libuv thread pool (4 threads by default, shared with fs, dns and crypto), so several long compiles can starve other async I/O; `UV_THREADPOOL_SIZE` raises the limit. Verified against the NVRTC docs §13.2 and the libuv docs.
  - 2026-12-09: On Linux, NVRTC raises the process stack limit with `setrlimit` during a compile; pass `-modify-stack-limit=false` to stop it. Verified against the NVRTC docs §13.2.
  - 2026-12-09: CUDA minor version compatibility covers CUBIN only: NVRTC 12.8 CUBIN loads on a 12.0 driver, but its PTX needs a 12.8+ driver to JIT (`CUDA_ERROR_UNSUPPORTED_PTX_VERSION`), and NVRTC 13 output needs a 13.x driver. See `requireLoadableImage`. (`cudaDriverGetVersion` returning 0 for "no driver" is Runtime API only; unverified for the Driver API's `cuDriverGetVersion`, which `checkDriverVersion` handles defensively.)
- Metal: `makeCommandBuffer` blocks the calling thread when the queue's command buffers (default 64) are all in flight; apply back-pressure on the JS side.
- Coverage: `*.native.ts` adapters are excluded from the PR gate; `pnpm test:hw:metal|cuda` (Vitest `--mode hw-<backend>`) covers only that backend's adapters.
- ESLint's typed linting only sees files in a tsconfig: test folders need their own `tsconfig.json` extending `tsconfig.test.json`.
