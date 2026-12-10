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
- Metal addon (spike S2, 2026-12-10; details in docs/research/spike-metal-completion.md):
  - Wrap every N-API entry point in `@autoreleasepool`. Node's main thread never drains a pool, so an autoreleased `MTLBuffer` leaks silently, and `leaks` does not report it.
  - Node deletes a threadsafe function at env teardown whatever its thread count is. Completion handlers must post through a mutex and an alive flag that the TSFN finalizer clears, or a worker exit with work in flight aborts the process.
  - Node `dlclose`s an addon when its last env ends; Metal still holds the handler blocks. Pin the addon with `dlopen(self, RTLD_NODELETE)`, or that same worker exit segfaults.
  - Settling waits inside the TSFN callback can stall timers about 10 ms (Node drains up to 1,000 TSFN calls per wake-up). Queue in the callback and settle in a `setImmediate` drain (max drift 1.5 to 2.9 ms; about 31% slower at 4 in flight).
  - On M4 Pro and macOS 26.4, out-of-bounds or wild GPU accesses and purged buffers produce no command-buffer error, and no compute watchdog fires within 60 s. Writes past a buffer may silently corrupt other memory (not checked); only stores to wild addresses far from any allocation were shown to be dropped. Command-buffer error codes can only be tested through fault injection.
  - ASan from Command Line Tools clang 17 hangs at startup on macOS 26.4 (even for a trivial C program), so it can't be used on this Mac yet.
- 2026-12-10: A package export that maps only the `@cuda-typescript/source` condition (`@cuda-typescript/cuda-bindings/testing` → `test/support/`) resolves in Vitest, `tsc` and ESLint inside the workspace and nowhere else, which is how test fakes are shared without publishing them or making the test-kit depend on a backend (ADR 0010). The packaging tests (attw) still fail on such a subpath in the packed manifest, so `publishConfig.exports` (which pnpm packs in place of `exports`) leaves it out. `FakeCudaDriver` lost its `results` field: use `driver.faults.failEveryCall(api, code)`.
- 2026-12-10: Test fakes keep only Driver API methods on the prototype (helpers are `#private`, extras are accessors): the declaration-table test compares the fake's prototype methods with `DRIVER_DECLARATIONS`.
- Coverage: `*.native.ts` adapters are excluded from the PR gate; `pnpm test:hw:metal|cuda` (Vitest `--mode hw-<backend>`) covers only that backend's adapters.
- ESLint's typed linting only sees files in a tsconfig: test folders need their own `tsconfig.json` extending `tsconfig.test.json`.
- 2026-12-09: Node's type stripping (how `scripts/` run, no build) does not map `./x.js` to `./x.ts`: script imports must name the `.ts` file, which needs `allowImportingTsExtensions` (only allowed with `noEmit`). A `noEmit` project still type-checks under the root `tsc -b` references.
- 2026-12-09: Contract constructors are public (no modifier), not `protected`. A TypeScript subclass without its own constructor inherits a protected one, so `new MetalStream()` fails to compile, and the obvious fix (`constructor() { super(); }`) is rejected by `no-useless-constructor`. `abstract` already blocks `new Stream()`.
- 2026-12-09: Vitest type tests (`*.test-d.ts`) are type-checked with `typecheck.tsconfig: './test/tsconfig.json'`, resolved per project root, so a package adding type tests needs `test/tsconfig.json`. Type-checking is experimental in Vitest 5; pin Vitest when upgrading.
- 2026-12-09: Forced GC in tests: on Node 26 (V8 14.6) a synchronous `gc()` scans the stack conservatively and may not collect an object that is already unreachable. Use `await gc({ type: 'major', execution: 'async' })` (needs `--expose-gc`, set for the core Vitest project only in `vitest.config.ts`).
- 2026-12-09: An `Error` whose `.stack` was never read keeps every captured frame's receiver (`this`) alive. `GpuResourceWarning` formats its stack in the constructor, so a listener that keeps the warning does not keep the resource alive.
- 2026-12-09: fast-check's `fc.integer()` and `fc.nat()` stop at 32-bit signed values, so they never reach the `u32` range or `MAX_LAUNCH_DIMENSION` (`2^32 - 1`). Use the test-kit's `arbSafeInteger(min, max)` (a mapped `fc.bigInt`).
- 2026-12-09: Vitest's `%j` in `it.each` titles calls `JSON.stringify` and fails the whole file on a `bigint` ("Do not know how to serialize a BigInt"); use `%s` for rows with `u64` values.
- 2026-12-09: `FC_PATH` applies to every property in the run, so replay a failure with `-t "<test name>"`; other properties given the same path can fail with an invalid-path error.
- 2026-12-09: `packages/core` has a dev-only workspace cycle with `packages/test-kit` (core's tests use the test-kit, which depends on core). pnpm accepts it; `tsc -b` doesn't see it because core's `tsconfig.json` excludes `test/`. Keep test-kit out of core's `src/` and its project references.
- Typed-array reads are `number | undefined` under `noUncheckedIndexedAccess`, and lint forbids both `as number` (`non-nullable-type-assertion-style`) and `!` (`no-non-null-assertion`). In test-kit use `elementAt(array, i)` (NaN when out of range).
- 2026-12-09: Metal addon (W2): a local named `id` in Objective-C++ shadows the `id` type and breaks every later declaration with confusing errors; `NODE_API_ADDON(ns::Class)` fails (the macro pastes the name into an identifier), and an instance method named `Init` hides `Napi::Addon::Init`.
- 2026-12-09: Metal addon (W2): `binding.gyp` lives in `packages/metal/native/`, not the package root, because pnpm/npm run `node-gyp rebuild` implicitly for a root `binding.gyp`, which would break `pnpm install` on Linux and Windows. Build with `pnpm build:native`.
- 2026-12-09: Metal (W2): `leaks --atExit` reports one 448-byte `node::AsyncResource` per environment that called `init()`: Node's own threadsafe-function object, never freed at main-thread exit. It doesn't grow with work. Releasing the function at environment teardown didn't remove it and could race Node's own cleanup, so it's accepted.
- 2026-12-09: Metal (W2): `pnpm add node-gyp@13.2.0` (released that day) made pnpm 11 write a `minimumReleaseAgeExclude` into `pnpm-workspace.yaml`; pin a version older than a day instead (13.1.0).
- 2026-12-09: Vitest exposes `--mode` as `import.meta.env.MODE`; hardware tests use it to fail, not skip, when the backend is unavailable in `test:hw:*` runs.
- 2026-12-10: Packaging (WBS 10.11): `attw` exits 0 for a package with no types at all, so `scripts/test-packaging` checks for that itself. On Windows, `pnpm`/`npm` are `.cmd` shims that only spawn with `shell: true`.
- 2026-12-10: Packaging (WBS 10.11): published manifests still carry the dev-only `@cuda-typescript/source` condition, which points at `src/` (not in the tarball), so `exportTargets` in `scripts/test-packaging/src/manifest.ts` exempts `SOURCE_CONDITION`. When WBS 10.17 strips the condition at pack time, remove that exemption so the test checks every target.
- 2026-12-10: Metal fault injection (WBS 10.5a) reuses the test-kit `FaultPlan`, which plans integer statuses only; `FakeMetalNative` registers each injected addon error under a fault id and the plan returns that id as the call's status. `nth` counts calls over the fake's whole lifetime, not from when the fault is planned. Call `native.assertFaultsFired()`: a fault that never fires makes the test pass without testing anything.
- 2026-12-10: `using` disposes when the function returns, before a returned promise settles: `return buffer.read(dst)` inside a `using` scope rejects with `DisposedError`. Write `return await ...` there (the fault sweep hit this).
- 2026-12-10: TypeScript narrows a `let fn: (() => void) | undefined` that is only assigned inside a callback to `undefined`, so a later `fn?.()` is typed `never`. Collect callbacks in an array instead.
