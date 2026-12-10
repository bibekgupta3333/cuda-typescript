# Work Breakdown Structure (WBS)

Owner: project maintainers. Last updated: 2026-12-09.

This is the plan of record. When a task's status changes, update its row in the
same PR. A task is `done` only when it meets the [Definition of Done](#definition-of-done)
and its own acceptance criteria.

**Status:** `todo` · `doing` · `done` · `blocked` · `moved → ID` (IDs are never reused or renumbered).
**Size:** S (under half a day), M (1 to 2 days), L (3 to 5 days), XL (needs splitting before starting).
**HW:** hardware needed to verify. `-` none, `mac` Apple Silicon, `nv` NVIDIA GPU on Linux/Windows.
**Owner:** the role in [`agents/roles/`](../../agents/README.md) that does the work: `core`, `cuda`, `metal`, or `maint` (a human maintainer).

## Goal

A typed TypeScript library for GPU compute in Node.js with one API and two
backends:

- **CUDA** (NVIDIA)
- **Metal/MPS** (Apple Silicon)

It follows the layers of NVIDIA's `cuda-python` (discovery, bindings, core);
see the [architecture overview](../architecture/overview.md). Every layer is
tested at the levels in the [testing strategy](#testing-strategy).

## Definition of Done

Every task, except the two kinds listed after this list:

1. **Tests ship with the code.** New or changed behavior has tests at every
   level the [testing strategy](#testing-strategy) assigns to that layer. A bug
   fix starts with a failing test that reproduces it.
2. **Error paths are tested, not just the happy path.** Each thrown error type and
   each native failure code the code handles has a test, using fault injection
   (10.5a for Metal, 10.5b for CUDA).
3. **Coverage gates pass** ([targets](#coverage-targets)); coverage never drops below the
   current threshold.
4. **Hardware tasks are verified on hardware.** Tasks marked `mac`/`nv` pass their
   hardware-gated tests on a real GPU; the PR records GPU, OS, driver and Node.
   A skipped test does not count as passing.
5. `pnpm check` is green (format, lint, build, tests with coverage).
6. Docs, this WBS row, `MEMORY.md` (gotchas) and a changeset are updated
   ([documentation rules](../README.md#maintenance-rules)).
7. The `reviewer` role found no blockers, including the test-quality checks.

**Exceptions:**

- **Spikes (S0 to S2)** are throw-away experiments. Done means:
  - a dated note in `docs/research/` that answers every question the spike lists, with measurements;
  - the linked ADR moved to Accepted or revised;
  - any bug-reproduction tests kept and committed;
  - the spike code itself deleted, not merged.
- **Walking-skeleton tasks (W1 to W3)** meet items 1 and 3 to 7. Item 2 (error
  paths) is deferred: 10.5a must backfill fault-injection tests for the W2 code
  before M1b.

## Testing strategy

| Level                      | What it proves                                                                       | Tooling                                          | Runs                                                   | WBS          |
| -------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------ | ------------------------------------------------------ | ------------ |
| Unit                       | Classes and pure functions behave correctly, including errors                        | Vitest                                           | every PR, every OS                                     | all          |
| Type-level                 | Public API types accept valid usage and reject invalid usage                         | Vitest `expectTypeOf` (`*.test-d.ts`)            | every PR                                               | 10.2         |
| Property-based             | Pure helpers hold their invariants for all inputs                                    | fast-check                                       | every PR                                               | 10.3         |
| Fault injection            | Each native error code maps correctly; rollback leaves no leak or half-created state | Fake bindings / fake native layer                | every PR (no GPU needed)                               | 10.5a, 10.5b |
| Shared backend suite       | Every backend behaves the same through the core API                                  | `packages/test-kit`                              | fake backend every PR; Metal and CUDA on GPU hosts     | 2.6          |
| Numerical correctness      | GPU results match CPU references within stated tolerances                            | test-kit references + tolerance helpers          | GPU hosts                                              | 10.9         |
| Native memory safety       | No leaks, overflows or use-after-free in native code                                 | ASan + `leaks` (macOS), compute-sanitizer (CUDA) | recorded runs per milestone; nightly once 10.12 exists | 10.6         |
| Stress and soak            | No growth in host or GPU memory over long alloc/launch/dispose loops                 | Vitest (tagged `stress`)                         | recorded runs per milestone; nightly once 10.12 exists | 10.7         |
| Concurrency/responsiveness | Concurrent streams/promises are correct; the event loop stays responsive             | Timer-drift checks                               | GPU hosts                                              | 10.8         |
| Examples                   | Every example runs and checks its own output                                         | Vitest project per example                       | GPU hosts (skipped elsewhere)                          | W3, 10.10    |
| Packaging                  | Packed tarballs install and import on every OS, with or without a GPU                | publint, arethetypeswrong, tarball install       | every PR (Linux/macOS/Windows)                         | 10.11        |
| Mutation                   | Tests actually catch regressions in core logic                                       | StrykerJS                                        | weekly; gate before 1.0                                | 10.13        |
| Performance                | No regressions in launch latency, copy bandwidth or GEMM                             | benchmarks (6.4)                                 | GPU hosts, release candidates                          | 10.14        |

**Design for testability:** backends receive their bindings (CUDA) or native
module (Metal) through an injected interface. Fake implementations can then
exercise all TypeScript backend logic, including every error path, on any
machine. The CUDA interface (3.2a) needs no GPU, so CUDA backend logic is
fault-tested on this Mac before an NVIDIA host exists.

### Coverage targets

Enforced by `vitest.config.ts` thresholds (10.1, 10.15).

| Scope                                                            | Lines | Branches | Functions | Statements |
| ---------------------------------------------------------------- | ----- | -------- | --------- | ---------- |
| `packages/core`                                                  | 95%   | 90%      | 95%       | 95%        |
| All other packages (PR gate)                                     | 90%   | 85%      | 90%       | 90%        |
| Hardware run: the active backend's packages, incl. `*.native.ts` | 90%   | 85%      | 90%       | 90%        |
| Mutation score, `packages/core` (1.0)                            | 80%   | -        | -         | -          |

**Hardware adapter convention (10.15):** the only code that calls a real native
library (koffi declarations that open `libcuda`, the loader for the Metal `.node`
addon) lives in files named `*.native.ts`. They live only in backend packages
and stay thin, with no logic; every other file talks to them through an injected
interface.

- **PR gate:** excludes every `*.native.ts` file.
- **Hardware run** (`pnpm test:hw:metal` or `pnpm test:hw:cuda`): includes only
  that backend's adapters and applies the hardware thresholds to that backend's
  packages.
- **Logic stays out of `*.native.ts`.** It must never move there to escape the gate; the
  reviewer checks this.

## Milestones

| ID       | Milestone                 | Exit criteria                                                                                                                                                        | Depends on |
| -------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **M0**   | Foundation                | `pnpm check` (with coverage gates) passes on Node 24 and 26 in CI; test-kit scaffold; docs and agent framework in place.                                             | -          |
| **M0.5** | De-risking spikes         | S2 done before W2. S0 and S1 run in parallel with M1a and should finish before 2.1 is finalized. Results in `docs/research/`; ADR 0009 accepted or revised.          | M0         |
| **M1a**  | Metal walking skeleton    | vectorAdd runs on Apple Silicon through a **draft** core API (W1 to W3), as a Vitest project. The lessons are recorded and feed into 2.1.                            | M0, S2     |
| **M1b**  | Core API + Metal hardened | Final contracts (2.x); shared suite, fault-injection and type-level tests pass on Metal; recorded ASan/`leaks` run clean.                                            | M1a        |
| **M2**   | CUDA vectorAdd            | Same example and shared suite pass on an NVIDIA GPU (Linux; Windows best effort); recorded compute-sanitizer run clean. CUDA fault-injection tests pass on every PR. | M1b, S1    |
| **M3**   | 0.1.0 preview release     | Umbrella package, backend auto-selection, prebuilds, published to npm. Packaging tests pass on all OSes; recorded soak runs clean; Apple Silicon runner (9.3a) live. | M2         |
| **M4**   | Libraries                 | BLAS GEMM through cuBLAS and MPS behind one API, matching CPU references within tolerance.                                                                           | M3         |
| **M5**   | Generated CUDA bindings   | Driver/Runtime/NVRTC bindings generated from headers, with golden tests for the generator; hand-written ones retired.                                                | M2         |
| **M6**   | 1.0                       | API frozen, docs site, NVIDIA runner (9.3b) and nightly hardware CI, benchmarks with regression gates, mutation score met, support policy.                           | M4, M5     |

**Why Metal first:** this development machine (Apple M4 Pro) can verify Metal
right away. CUDA needs an NVIDIA host (S0).

**Why a walking skeleton (M1a) before the full core (M1b):** a contract designed
before any GPU code exists encodes guesses. W1 to W3 push the thinnest possible
vectorAdd through a draft API on real hardware. S1 tests the CUDA side of the
same guesses. 2.1 then finalizes the contract from both, before the shared suite
and the fakes are built on top of it.

## 1.0 Foundation (M0)

| ID   | Task                                                                                    | Deliverable                                       | Acceptance criteria                                                                      | Size | HW  | Owner | Status      |
| ---- | --------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---- | --- | ----- | ----------- |
| 1.1  | Workspace: pnpm workspaces, `.node-version` 26, engines, git                            | root `package.json`, `pnpm-workspace.yaml`        | `pnpm install` works on Node 26                                                          | S    | -   | maint | done        |
| 1.2  | TypeScript: strict base config, project references, `@cuda-typescript/source` condition | `tsconfig.base.json`, per-package `tsconfig.json` | `pnpm build` emits `dist/` for every package                                             | S    | -   | maint | done        |
| 1.3  | Lint and format: ESLint flat + typescript-eslint, Prettier, standards encoded as rules  | `eslint.config.js`, `.prettierrc.json`            | `pnpm lint` and `pnpm format:check` pass                                                 | S    | -   | maint | done        |
| 1.4  | Tests: Vitest projects, workspace smoke test                                            | `vitest.config.ts`                                | `pnpm test` passes; smoke test resolves every package from source                        | S    | -   | maint | done        |
| 1.5  | Release tooling: changesets                                                             | `.changeset/`                                     | `pnpm changeset status` passes (needs a first commit on `main`)                          | S    | -   | maint | done        |
| 1.6  | CI: lint/build/test with coverage on Linux, macOS, Windows × Node 24, 26                | `.github/workflows/ci.yml`                        | Green on first push to a GitHub remote; coverage report uploaded as artifact             | S    | -   | maint | done        |
| 1.7  | Docs framework: index, research, architecture, ADRs, WBS, guides, standards             | `docs/`                                           | Every doc linked from `docs/README.md`; link check passes                                | M    | -   | maint | done        |
| 1.8  | Agent framework: `AGENTS.md`, `agents/roles`, `agents/workflows`, `.claude/agents` link | `AGENTS.md`, `agents/`                            | Claude Code lists the project subagents                                                  | S    | -   | maint | done        |
| 1.9  | Hardware-gated test helpers                                                             | -                                                 | Needs backend `isAvailable()`                                                            | S    | -   | core  | moved → 2.8 |
| 1.10 | Resolve open questions Q2 to Q4 (license, npm scope, name)                              | ADRs                                              | One ADR per decision, linked from the ADR index                                          | S    | -   | maint | todo        |
| 1.11 | Docs link check in CI (relative links resolve)                                          | `scripts/check-links`                             | Broken link fails `pnpm check`; the script has a unit test                               | S    | -   | maint | todo        |
| 1.12 | `packages/test-kit` scaffold (private): package, tsconfig, Vitest project, README       | `packages/test-kit`                               | `pnpm check` green with it included; listed in `AGENTS.md` and the architecture overview | S    | -   | core  | todo        |

## M0.5 De-risking spikes

Spikes follow the [spike exception](#definition-of-done). Each one is time-boxed
to its size.

| ID  | Spike                                                                                                                                                                                                                     | Deliverable                                 | Acceptance criteria                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Size | HW  | Owner | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --- | ----- | ------ |
| S0  | Provision an NVIDIA host (resolves Q1): a cloud GPU or a local Linux box with a current driver and NVRTC                                                                                                                  | access notes in `docs/guides/` (no secrets) | `nvidia-smi`, driver version and NVRTC version recorded; Node 26 + pnpm install the repo and `pnpm check` passes there                                                                                                                                                                                                                                                                                                                                                                                  | S    | nv  | maint | todo   |
| S1  | CUDA completion, errors and copies with koffi: the candidate mechanisms in [ADR 0009](../adr/0009-cuda-completion-via-host-callbacks.md)                                                                                  | `docs/research/spike-cuda-completion.md`    | Answers every question in ADR 0009 "Spike S1 must show", with measurements; applies the ADR's decision rule; ADR 0009 accepted or revised                                                                                                                                                                                                                                                                                                                                                               | M    | nv  | cuda  | todo   |
| S2  | Metal completion to Promise: `addCompletedHandler` (registered before `commit`) + `Napi::ThreadSafeFunction` in non-blocking mode; lifetimes under ARC and JS GC; command-buffer errors; process exit with work in flight | `docs/research/spike-metal-completion.md`   | 10k pipelined command buffers with at most `maxCommandBufferCount` in flight; Promises resolve on success; they reject with the mapped error when a command buffer reports an error (induced by a kernel writing past a small buffer with `MTLCommandBufferErrorOptionEncoderExecutionStatus`; if Metal reports nothing, that is recorded as a finding) and on abort/timeout; the JS thread never blocks in `commandBuffer`; no crash; clean `leaks`; ADR 0004 and the Metal part of ADR 0009 confirmed | M    | mac | metal | todo   |

## M1a Metal walking skeleton

| ID  | Task                                                                                                                        | Deliverable                    | Acceptance criteria                                                                                                                                                                                            | Size | HW  | Owner | Status |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --- | ----- | ------ |
| W1  | Draft contracts, only what vectorAdd needs: `Backend`, `Device`, `Buffer`, `Program`, `Kernel`, `Stream.launch/synchronize` | `packages/core` (marked draft) | Every exported function and class has a unit test; marked `@experimental` in TSDoc; type-level tests started (10.2)                                                                                            | S    | -   | core  | todo   |
| W2  | Minimal Metal addon + `MetalBackend` implementing the draft; the native module behind an injected interface (`*.native.ts`) | `packages/metal`               | Builds with Command Line Tools; a hardware test on Apple Silicon allocates, writes, reads back and frees a buffer; the native interface is defined, which unblocks 10.5a                                       | M    | mac | metal | todo   |
| W3  | `examples/vector-add` on Metal through the draft API, as a Vitest project                                                   | example + smoke test           | 1M elements match the CPU reference on Apple Silicon; the test skips with a reason (inline `backend.isAvailable()`) on Linux/Windows CI; contract lessons written into `docs/architecture/backend-contract.md` | S    | mac | metal | todo   |

## 2.0 Core API: `@cuda-typescript/core` (M1b)

| ID   | Task                                                                                                                                                                                                | Deliverable                 | Acceptance criteria                                                                                                                                                                                                                         | Size | HW  | Owner | Status |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --- | ----- | ------ |
| 2.1  | Contracts, finalized from W1 to W3 and S1 lessons: `Backend`, `Device`, `Stream`, `Buffer`, `Program`, `Kernel`, `GpuEvent`, value types (`Dim3`, `LaunchConfig`, `DeviceInfo`, `Capabilities`)     | `src/contracts/`            | Matches [backend contract](../architecture/backend-contract.md); TSDoc on all exports; type-level tests for valid and invalid usage (10.2)                                                                                                  | M    | -   | core  | todo   |
| 2.2  | `NativeResource` base: dispose / `Symbol.dispose`, idempotent, use-after-dispose error, `FinalizationRegistry` leak warning                                                                         | `src/lifecycle/`            | Tests: double dispose, `using`, use-after-dispose throws, release failure becomes a warning (never throws), leak warning under forced GC (Vitest `execArgv: ['--expose-gc']`)                                                               | M    | -   | core  | todo   |
| 2.3  | Error model: `GpuError` → `BackendUnavailableError`, `CompileError` (with log), `LaunchError`, `DisposedError`, `UnsupportedKernelLanguageError`, `DeviceLostError`, `TimeoutError`                 | `src/errors/`               | One test per error class: code, API name, message, `cause` chain, `instanceof`. Argument errors stay standard (`RangeError`, `TypeError`), and abort uses the standard `DOMException` named `AbortError`; all three stay outside `GpuError` | S    | -   | core  | done   |
| 2.4  | Pure helpers: `Dim3` normalization, launch-config validation, kernel-arg typing (`i32`/`u32`/`f32`/`f64`/`u64`/buffer)                                                                              | `src/launch/`               | Property-based tests (10.3) for invariants and bounds; example tests for every rejected input                                                                                                                                               | M    | -   | core  | todo   |
| 2.5  | `BackendRegistry`: register, priority, `CUDA_TS_BACKEND` override, lazy `isAvailable()` with reasons                                                                                                | `src/registry/`             | Tests with fake backends: priority, override, invalid override, all unavailable, `isAvailable()` throwing is recorded as a reason                                                                                                           | M    | -   | core  | todo   |
| 2.6  | Shared backend test suite (runs against every available backend)                                                                                                                                    | `packages/test-kit`         | Covers every behavior in the backend contract's shared-suite list; developed against 2.7 (delivered together with it)                                                                                                                       | L    | -   | core  | todo   |
| 2.7  | Fake in-memory backend (CPU) for unit tests of core and the umbrella package                                                                                                                        | `packages/test-kit`         | Passes 2.6 in every PR (kernels limited to built-ins); delivered together with 2.6                                                                                                                                                          | M    | -   | core  | todo   |
| 2.8  | Hardware-gated test helpers (`hasCuda()`, `hasMetal()`, `describe.runIf`) built on backend `isAvailable()` (moved from 1.9)                                                                         | `packages/test-kit`         | GPU tests skip with a reason without a GPU; helpers have their own unit tests; W3's inline gate replaced by them                                                                                                                            | S    | -   | core  | todo   |
| 2.9  | Waits can be cancelled and time out: `AbortSignal` and `timeoutMs` (`WaitOptions`) on `synchronize`, `read`, `write` and `compile`                                                                  | contracts + test-kit        | Shared-suite cases: abort rejects with a `DOMException` named `AbortError`, timeout rejects with `TimeoutError`, and the GPU work's resources stay valid until it actually completes                                                        | M    | -   | core  | todo   |
| 2.10 | Device-failure model: a failed device rejects every pending wait with `DeviceLostError`, refuses new work, and recovers only through an explicit `device.reset()`; `device.state` is `ok` or `lost` | contracts + test-kit        | Shared-suite cases with the fake backend injecting a device failure; `dispose()` still never throws on a lost device                                                                                                                        | M    | -   | core  | todo   |
| 2.11 | Deferred release in `NativeResource`: `dispose()` queues the native release until the event recorded after the resource's last use completes (ADR 0009)                                             | `src/lifecycle/` + test-kit | Shared-suite cases: dispose during in-flight work, dispose of a buffer used on two streams, dispose after abort, dispose on a lost device. None blocks or throws, and results of in-flight work stay correct                                | M    | -   | core  | todo   |

## 3.0 CUDA backend: `@cuda-typescript/cuda-bindings`, `@cuda-typescript/cuda` (M2)

| ID   | Task                                                                                                                                                                                                                                                                     | Deliverable                     | Acceptance criteria                                                                                                                                                                                                                                                                                                                                                       | Size | HW  | Owner | Status |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --- | ----- | ------ |
| 3.1  | Pathfinder: locate `libcuda` / `nvcuda.dll`, `libnvrtc`, `libnvJitLink` (CUDA_HOME/CUDA_PATH, LD_LIBRARY_PATH, system dirs, pip/conda layouts)                                                                                                                           | `cuda-bindings/src/pathfinder/` | Candidate generation is pure and tested for Linux, Windows and macOS inputs (property + table tests); error lists every location tried                                                                                                                                                                                                                                    | M    | -   | cuda  | done   |
| 3.2a | Driver API binding interface (no GPU): TypeScript interface, koffi declaration table, a single `check()` that maps `CUresult`; subset: init, version, device, primary context, mem alloc/free, async copies, module load, get function, launch, stream, event, host func | `cuda-bindings/src/driver/`     | Interface and `check()` unit-tested; declaration table matches the interface (test); the real loader is confined to `*.native.ts`; unblocks 10.5b                                                                                                                                                                                                                         | M    | -   | cuda  | done   |
| 3.2b | Verify every 3.2a function on an NVIDIA GPU                                                                                                                                                                                                                              | hardware tests                  | Each function exercised on a GPU, recorded in the PR                                                                                                                                                                                                                                                                                                                      | M    | nv  | cuda  | todo   |
| 3.3  | NVRTC bindings: create, compile, log; emit CUBIN when the device's `sm_XX` is in `nvrtcGetSupportedArchs`, otherwise PTX for the newest supported arch with the JIT load kept off the JS thread (ADR 0009); compile through koffi async (NVRTC needs no context)         | `cuda-bindings/src/nvrtc/`      | Tests: valid program compiles; invalid program's error includes the NVRTC log; options passed through; the event loop stays responsive during a long compile; fault-injection cases with a faked `nvrtcGetSupportedArchs` lacking the device's arch check the PTX fallback (JIT load off the JS thread, or `CompileError` naming the arch when no off-thread path exists) | M    | nv  | cuda  | doing  |
| 3.4  | `CUresult` / `nvrtcResult` name tables (single source of truth, generated from headers when available)                                                                                                                                                                   | `cuda-bindings/src/errors/`     | Completeness test against the header list; no duplicate codes                                                                                                                                                                                                                                                                                                             | S    | -   | cuda  | done   |
| 3.5  | Async completion using the mechanism ADR 0009 accepts after S1                                                                                                                                                                                                           | `cuda/src/`                     | Timer drift under 10 ms while about 1 s of chained GPU work runs (skip with a reason when `CU_DEVICE_ATTRIBUTE_KERNEL_EXEC_TIMEOUT` is set); a context error rejects every pending wait                                                                                                                                                                                   | M    | nv  | cuda  | todo   |
| 3.6  | `CudaBackend` implementing the core contracts, with bindings injected                                                                                                                                                                                                    | `cuda/src/`                     | Fault-injection tests (10.5b) pass on every PR; shared suite, numerical tests and a recorded compute-sanitizer run pass on an NVIDIA GPU                                                                                                                                                                                                                                  | L    | nv  | cuda  | todo   |
| 3.7  | Version and feature gating with `cuDriverGetVersion` (CUDA 12.x and 13.x)                                                                                                                                                                                                | `cuda-bindings/src/version/`    | Table tests with faked driver versions; clear error when the driver is too old                                                                                                                                                                                                                                                                                            | S    | nv  | cuda  | doing  |
| 3.8  | Page-locked (pinned) host staging for `Buffer.write/read` (`cuMemHostAlloc`, `CU_MEMHOSTALLOC_PORTABLE`); copies to and from pageable JS memory can block the host (ADR 0009). **Prerequisite of 3.5.**                                                                  | ADR + `cuda/src/`               | ADR records the API choice; a test shows `read()` of 256 MiB doesn't block the event loop while a kernel runs (host copy chunked at 1 MiB with yields, ADR 0009); pinned bandwidth is at least 1.5× pageable on the S0 host; contract and shared suite updated                                                                                                            | M    | nv  | cuda  | todo   |
| 3.9  | Context-error (sticky error) handling: map to `DeviceLostError` (2.10); `device.reset()` uses `cuDevicePrimaryCtxReset`                                                                                                                                                  | `cuda/src/`                     | Hardware test triggers an illegal-address kernel: every pending wait rejects, new work is refused, `reset()` restores a working device                                                                                                                                                                                                                                    | M    | nv  | cuda  | todo   |
| 3.10 | Make the primary context current at every public entry point (cheap), so `worker_threads` and any calling thread work                                                                                                                                                    | `cuda/src/`                     | Test: the same device ordinal, opened separately in the main thread and in a `worker_thread`, gives correct results from both concurrently                                                                                                                                                                                                                                | S    | nv  | cuda  | todo   |
| 3.11 | CUDA deferred release per ADR 0009: last-use event per stream; `cuStreamWaitEvent` on each, then `cuMemFreeAsync` (fallback `cuMemFree` after all complete, when memory pools are unsupported); modules unloaded after all last-use events                               | `cuda/src/`                     | 2.11 shared-suite cases pass on an NVIDIA GPU; compute-sanitizer reports no use-after-free; no synchronous wait on a JS thread                                                                                                                                                                                                                                            | M    | nv  | cuda  | todo   |

- **3.3 progress:** the no-GPU part is done: `NvrtcApi`, `NVRTC_DECLARATIONS` (compile through koffi async), `checkNvrtc`, `NvrtcCompiler` (failed compile → `CompileError` with the log) and `selectCompileTarget`, with table, property and fault-injection tests. **Remaining (NVIDIA host):** a valid program compiles and loads; an invalid one reports the real NVRTC log; options reach NVRTC; koffi marshals the `const char **` arguments; the event loop stays responsive during a long compile; the PTX-on-worker load path waits for S1/3.5. Also open: same-major CUBIN binary compatibility (CUBIN for a lower `sm_X.z` loads on `sm_X.y` without a JIT, a better fallback than PTX when available); and wiring `requireLoadableImage` (3.7) into the compile path in 3.6.
- **3.7 progress:** the pure part is done in `cuda-bindings/src/version/`: `decodeCudaVersion`, `checkDriverVersion`/`readDriverVersion` (minimum CUDA 12.0; `UnsupportedDriverError` names both versions), `DRIVER_FEATURES` (`memoryPools` 11.2, `hostFunctions` 10.0, `primaryContextV2` 11.0) and the CUBIN/PTX driver requirements across 12.x and 13.x, with table tests on faked versions. **Remaining (NVIDIA host):** `readDriverVersion` on real 12.x and 13.x drivers, and a 13.x NVRTC image on a 12.x driver failing as predicted; what `cuDriverGetVersion` reports with no usable driver (0 is documented only for the Runtime API); whether `cuDriverGetVersion` works before `cuInit` (`readDriverVersion` calls `cuInit` first, per the docs); the backend calls the gate when it opens a device (3.6).

## 4.0 Metal/MPS backend: `@cuda-typescript/metal` (M1b)

4.1 to 4.4 harden the minimal code from W2: full error conversion, edge cases,
and the tests listed below. They extend W2 rather than replacing it.

| ID  | Task                                                                                                                                                                            | Deliverable           | Acceptance criteria                                                                                                                                                                                                                                                                                                                                                                                   | Size | HW  | Owner | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --- | ----- | ------ |
| 4.1 | Native addon hardening: handle table, error conversion, ASan build                                                                                                              | `metal/native/`       | Builds with Command Line Tools and with ASan (10.6); loads lazily; test: on Linux/Windows the package imports and `isAvailable()` is false                                                                                                                                                                                                                                                            | M    | mac | metal | todo   |
| 4.2 | Device, command queue (sized, with back-pressure so the JS thread never blocks in `commandBuffer`), shared-storage buffers (host copies chunked per ADR 0009), `MTLSharedEvent` | native + `metal/src/` | Tests: round-trip at sizes 0, 1, unaligned and 256 MiB; invalid handles throw; events order work; more than `maxCommandBufferCount` submissions don't block the event loop                                                                                                                                                                                                                            | M    | mac | metal | todo   |
| 4.3 | Runtime MSL compile (`newLibraryWithSource`) to compute pipeline state, off the JS thread                                                                                       | native + `metal/src/` | Tests: valid compile; compile error includes the Metal compiler log; missing function name throws; the event loop stays responsive during compile                                                                                                                                                                                                                                                     | M    | mac | metal | todo   |
| 4.4 | Dispatch: argument encoding (`setBuffer` / `setBytes`), threadgroup memory, `dispatchThreadgroups`                                                                              | native + `metal/src/` | vectorAdd correct for 1M elements; every scalar arg type round-trips; oversize threadgroup rejected before dispatch                                                                                                                                                                                                                                                                                   | M    | mac | metal | todo   |
| 4.5 | Async completion per S2: handler before `commit`, non-blocking threadsafe function, ref'd only while waits are pending; `MTLCommandBufferError` codes mapped                    | native                | Responsiveness test (10.8); each `MTLCommandBufferError` code rejects with `MetalError` carrying the code; `accessRevoked`, `pageFault` and system `timeout` reject with `DeviceLostError` (a deliberately conservative choice; S2 records whether the device stays usable), never the user-facing `TimeoutError`; `device.reset()` re-acquires the device; process exits cleanly with work in flight | M    | mac | metal | todo   |
| 4.6 | `MetalBackend` implementing the core contracts, with the native module injected                                                                                                 | `metal/src/`          | Fault-injection tests (10.5a) pass on every PR; shared suite, numerical tests and a recorded `leaks` run pass on Apple Silicon                                                                                                                                                                                                                                                                        | L    | mac | metal | todo   |
| 4.7 | (M3) Prebuilds for darwin-arm64 (prebuildify + node-gyp-build)                                                                                                                  | release workflow      | Tarball-install test (10.11) on a clean Mac without a compiler passes                                                                                                                                                                                                                                                                                                                                 | M    | mac | metal | todo   |

## 5.0 Umbrella package and examples (M1b to M3)

| ID  | Task                                                                       | Deliverable                                          | Acceptance criteria                                                                                                                           | Size | HW     | Owner | Status |
| --- | -------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ | ----- | ------ |
| 5.1 | `cuda-typescript`: re-export core, register CUDA and Metal, `getBackend()` | `packages/cuda-typescript`                           | Tests with fake backends: selection, override, no-backend error; import test on every OS                                                      | S    | -      | core  | todo   |
| 5.2 | `examples/device-query`                                                    | example                                              | Smoke test (10.10) passes on both backends                                                                                                    | S    | mac/nv | core  | todo   |
| 5.3 | `examples/vector-add` extended with the CUDA C++ source                    | example                                              | Smoke test verifies results against the CPU reference on both backends                                                                        | S    | mac/nv | cuda  | todo   |
| 5.4 | `examples/matmul-shared-memory`                                            | example                                              | Smoke test verifies results within tolerance on both backends                                                                                 | M    | mac/nv | core  | todo   |
| 5.5 | Getting-started guide and API reference (typedoc)                          | `docs/guides/getting-started.md`, generated API docs | Every code snippet in the guide is extracted and run as a test; a fresh clone following only the guide reaches a passing vectorAdd (recorded) | M    | -      | core  | todo   |
| 5.6 | 0.1.0 release: changesets publish workflow, provenance                     | release workflow                                     | Release is blocked unless all test levels for M3 pass; packages on npm with provenance                                                        | M    | -      | maint | todo   |

## 6.0 Libraries (M4)

| ID  | Task                                                      | Deliverable         | Acceptance criteria                                                                                               | Size | HW     | Owner | Status |
| --- | --------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------- | ---- | ------ | ----- | ------ |
| 6.1 | `Blas` contract (GEMM f32/f16 first)                      | core                | Contract, type-level tests, and shared-suite cases (shapes, transposes, strides)                                  | M    | -      | core  | todo   |
| 6.2 | cuBLAS bindings + CUDA `Blas`                             | cuda-bindings, cuda | Matches the CPU reference within documented tolerance across shapes; fault-injection tests                        | L    | nv     | cuda  | todo   |
| 6.3 | `MPSMatrixMultiplication` + Metal `Blas`                  | metal               | Matches the CPU reference within documented tolerance across shapes; fault-injection tests                        | L    | mac    | metal | todo   |
| 6.4 | Benchmarks package (GEMM, copy bandwidth, launch latency) | `benchmarks/`       | Results recorded in docs; reproducible = 5 runs with coefficient of variation under 5%; baseline stored for 10.14 | M    | mac/nv | core  | todo   |

## 7.0 Advanced features (after M3, ordered by demand)

Each item is planned in detail when it starts. Its acceptance criteria must
cover the test levels the [testing strategy](#testing-strategy) assigns to it,
including shared-suite cases behind its capability flag.

| ID  | Task                                                                                           | Size | HW     | Owner | Status |
| --- | ---------------------------------------------------------------------------------------------- | ---- | ------ | ----- | ------ |
| 7.1 | Memory pools / async allocation (`cuMemAllocAsync`, `MTLHeap`)                                 | L    | mac/nv | core  | todo   |
| 7.2 | Graphs (CUDA graphs; Metal indirect command buffers), behind a capability                      | XL   | mac/nv | core  | todo   |
| 7.3 | nvJitLink / LTO linking (CUDA only)                                                            | L    | nv     | cuda  | todo   |
| 7.4 | **Research:** portable kernel language (WGSL or a TypeScript DSL compiled to CUDA C++ and MSL) | XL   | -      | core  | todo   |
| 7.5 | Zero-copy interop (DLPack-style descriptors, external `ArrayBuffer` on unified memory)         | L    | mac/nv | core  | todo   |
| 7.6 | Multi-GPU and peer access (CUDA)                                                               | L    | nv     | cuda  | todo   |
| 7.7 | Device management/telemetry (NVML)                                                             | M    | nv     | cuda  | todo   |

## 8.0 Generated CUDA bindings (M5)

| ID  | Task                                                                                 | Acceptance criteria                                                                          | Size | HW  | Owner | Status |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ---- | --- | ----- | ------ |
| 8.1 | Header parser (libclang JSON AST or a tree-sitter C grammar) for `cuda.h`, `nvrtc.h` | Unit tests on header fixtures (structs, enums, function pointers, macros, versioned symbols) | L    | -   | cuda  | todo   |
| 8.2 | Code generator emitting koffi declarations + TS types + enums + result-code tables   | Golden (snapshot) tests for generated output; generated code passes lint and typecheck       | L    | -   | cuda  | todo   |
| 8.3 | Generated-file seal (content hash + "do not edit" header) and a CI check             | Test: a hand edit fails the check                                                            | S    | -   | cuda  | todo   |
| 8.4 | Replace the hand-written subset; full Driver API + NVRTC coverage                    | Existing tests unchanged and green; signature smoke test for every generated function        | L    | nv  | cuda  | todo   |
| 8.5 | Runtime API (`libcudart`) coverage, if users need it                                 | Same bar as 8.4                                                                              | L    | nv  | cuda  | todo   |

## 9.0 Hardening and 1.0 (M3 to M6)

| ID   | Task                                                                   | Acceptance criteria                                                                              | Size | Owner | Status |
| ---- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---- | ----- | ------ |
| 9.1  | Docs site (typedoc + guides) published                                 | Site builds in CI from `main`; every public export has a page; no broken links                   | M    | maint | todo   |
| 9.2  | Support policy: Node, CUDA driver, macOS versions; deprecation process | Policy page published; CI matrix matches the policy                                              | S    | maint | todo   |
| 9.3a | (M3) Self-hosted Apple Silicon CI runner                               | A hardware workflow runs the Metal-gated suites on it and posts results                          | M    | maint | todo   |
| 9.3b | (M6) Self-hosted NVIDIA runner                                         | A hardware workflow runs the CUDA-gated suites on it and posts results                           | M    | maint | todo   |
| 9.4  | Security review (native memory safety, FFI bounds checks)              | Findings recorded; every high-severity finding fixed with a regression test                      | M    | maint | todo   |
| 9.5  | API freeze review and 1.0 release                                      | Every public API reviewed and recorded; no `@experimental` left in public exports; 1.0 published | M    | maint | todo   |

## 10.0 Test infrastructure and quality gates (cross-cutting)

| ID    | Task                                                                                                                              | Deliverable               | Acceptance criteria                                                                                                                                                                                     | Size | HW     | Owner       | Status |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ | ----------- | ------ |
| 10.1  | Coverage: `@vitest/coverage-v8`, per-scope thresholds, `pnpm check` runs with coverage                                            | `vitest.config.ts`        | Thresholds from [coverage targets](#coverage-targets) enforced; dropping below fails `pnpm check`                                                                                                       | S    | -      | maint       | done   |
| 10.2  | Type-level tests for the public API, starting with W1 (`*.test-d.ts`, Vitest typecheck)                                           | Vitest config, test files | Invalid usage (wrong arg types, missing dialects, disposed handles typed `never`) fails the type test                                                                                                   | S    | -      | core        | todo   |
| 10.3  | Property-based testing with fast-check, with shared arbitraries in test-kit (dims, sizes, dtypes, paths)                          | `packages/test-kit`       | Used by 2.4 and 3.1; failing seeds are logged and reproducible                                                                                                                                          | S    | -      | core        | todo   |
| 10.4  | Test-kit utilities: CPU reference kernels, tolerance comparison (ulp/relative), deterministic data generators                     | `packages/test-kit`       | Utilities have their own unit tests                                                                                                                                                                     | M    | -      | core        | todo   |
| 10.5a | Fault-injection harness for Metal: a fake native module that can fail any call with any code (after W2)                           | `packages/test-kit`       | Every Metal backend method has a test for each failure it handles, including backfilled tests for W2 code; no half-created objects, no leaks                                                            | M    | -      | metal       | todo   |
| 10.5b | Fault-injection harness for CUDA: fake bindings from the 3.2a interface that fail any call with any `CUresult`                    | `packages/test-kit`       | Every CUDA backend method has a test for each failure it handles; runs on the Mac in every PR                                                                                                           | M    | -      | cuda        | todo   |
| 10.6  | Native memory safety: Metal addon ASan build + `leaks --atExit`; CUDA `compute-sanitizer --tool memcheck` over the shared suite   | scripts + docs            | Recorded clean runs for M1b (Metal) and M2 (CUDA); nightly once 10.12 exists                                                                                                                            | M    | mac/nv | metal, cuda | todo   |
| 10.7  | Stress and soak: 100k alloc/launch/dispose cycles; GC-only cleanup path; measure RSS and device memory                            | `stress` test tag         | Growth under 1% after warm-up; recorded runs for M3; nightly once 10.12 exists                                                                                                                          | M    | mac/nv | core        | todo   |
| 10.8  | Concurrency and responsiveness: concurrent streams, many pending promises, timer-drift check during about 1 s of chained GPU work | test-kit helper + tests   | Drift under 10 ms; results correct under concurrency; CUDA skips with a reason when `CU_DEVICE_ATTRIBUTE_KERNEL_EXEC_TIMEOUT` is set; Metal (no such query) chains command buffers of under 100 ms each | S    | mac/nv | core        | todo   |
| 10.9  | Numerical correctness suite with documented tolerances per dtype and operation                                                    | test-kit + docs           | Tolerances documented in `docs/guides/testing.md`; both backends compared against the same references                                                                                                   | M    | mac/nv | core        | todo   |
| 10.10 | Example smoke tests: every example is a Vitest project that exports `main()` and verifies its own output                          | `examples/*/test`         | Every example covered; skips with a reason without its GPU                                                                                                                                              | S    | mac/nv | core        | todo   |
| 10.11 | Packaging tests: publint, arethetypeswrong, `pnpm pack` + clean install + import on Linux/macOS/Windows                           | CI job                    | Runs on every PR; import works without a GPU on every OS                                                                                                                                                | M    | -      | maint       | todo   |
| 10.12 | Hardware test runs in CI: nightly and pre-release on self-hosted runners (Metal after 9.3a, CUDA after 9.3b)                      | workflow                  | Hardware-gated suites, sanitizers and soak tests run with results posted to the PR/release                                                                                                              | M    | mac/nv | maint       | todo   |
| 10.13 | Mutation testing (StrykerJS) on `packages/core`                                                                                   | config + weekly job       | Score of at least 80% before 1.0; surviving mutants triaged                                                                                                                                             | M    | -      | core        | todo   |
| 10.14 | Performance regression gate using 6.4 baselines                                                                                   | workflow                  | More than 10% regression on a tracked benchmark blocks a release                                                                                                                                        | M    | mac/nv | maint       | todo   |
| 10.15 | Hardware adapter coverage convention: `*.native.ts` excluded from the PR gate; `pnpm test:hw:metal` / `test:hw:cuda` include them | `vitest.config.ts`, docs  | Implemented and documented; verified with the first real `*.native.ts` (W2) in both modes                                                                                                               | S    | -      | maint       | doing  |
| 10.16 | Check whether GitHub-hosted macOS runners can run Metal compute                                                                   | `docs/research/` note     | Probe job result recorded; testing guide's hardware matrix updated                                                                                                                                      | S    | -      | metal       | todo   |

## Critical path

Three tracks run in parallel after M0:

```
Metal track:  M0 → S2 → W2 → W3 (M1a) → 4.x + 10.5a + 10.6 (M1b) ─┐
Core track:   M0 → 1.12 → W1 (M1a) → 2.1 → 2.2–2.11 + 10.2–10.4 (M1b) ─┼→ 3.5–3.11 (M2) → 4.7, 5.x, 9.3a, 10.7, 10.10, 10.11 (M3)
CUDA track:   S0 → S1 ──────────────→ (feeds 2.1)                 ─┘
              3.1, 3.2a, 3.4, 10.5b need no GPU: start any time after M0 on this Mac
```

- Edges between tracks that the diagram leaves out:
  - W1 → W2 and W3: they implement W1's draft contracts;
  - 2.1 → 4.6 and 3.6: both implement the final contracts;
  - 1.12 → 10.3, 10.4, 10.5a, 10.5b, 2.6 to 2.8: these all live in test-kit;
  - 3.2a → 10.5b;
  - W2 → 10.5a.
- S1 feeds 2.1. If S0 is still blocked when 2.1 starts, 2.1 proceeds, and any
  later CUDA-driven change goes through the normal contract-change rule.
- 3.2b, 3.3 and 3.5 to 3.11 need the NVIDIA host. 3.8 precedes 3.5.

## Risks

| Risk                                                                                         | Impact  | Mitigation                                                                                                                      |
| -------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| No NVIDIA hardware available for development                                                 | High    | S0 provisions a cloud GPU early; CUDA fault injection (3.2a, 10.5b) needs no GPU                                                |
| CUDA host-function callbacks never run after a context error, so a wait hangs                | High    | ADR 0009 requires an error-detection path; S1 tests it; 3.5/3.9 acceptance                                                      |
| Async copies to and from pageable JS memory block the host                                   | High    | Pinned staging (3.8) before 3.5; S1 measures it                                                                                 |
| Deadlock or stream stalls from host callbacks waiting on the JS thread                       | High    | ADR 0009: callbacks only post non-blocking notifications; no synchronous GPU waits on any thread that runs user JS; S1 tests it |
| Metal: blocking in `commandBuffer` when the queue is full; callback lifetimes vs. ARC/GC     | High    | S2 before W2; back-pressure in 4.2; ASan + `leaks` (10.6)                                                                       |
| Contract designed before real GPU code exists                                                | Medium  | Walking skeleton (M1a) and S1 before finalizing 2.1                                                                             |
| GPU watchdogs (Windows TDR about 2 s, display-attached GPUs, Metal timeouts) fail long tests | Medium  | Long-running tests use about 1 s of chained work and skip with a reason when a time limit is enforced                           |
| GitHub macOS runners lack full Metal support                                                 | Medium  | 10.16 checks; local or self-hosted runs (9.3a) until then                                                                       |
| Hardware tests silently skipped make a release look green                                    | High    | Release gate (5.6) requires hardware-run reports; a skip is not a pass (Definition of Done item 4)                              |
| Native memory bugs (use-after-free, leaks)                                                   | High    | ASan, `leaks`, compute-sanitizer (10.6); soak tests (10.7); lifecycle rules                                                     |
| FFI overhead in hot paths                                                                    | Medium  | Batch at the API level; benchmark (6.4); move hot paths to a native addon only if measured                                      |
| CUDA and Metal semantics diverge (memory, sync, args, failure)                               | Medium  | Capabilities; shared test suite; device-failure model (2.10); keep the contract minimal                                         |
| Floating-point differences between backends                                                  | Medium  | Documented tolerances per dtype and operation (10.9); never require bit-exact results across backends                           |
| "CUDA" trademark in a name that also covers Metal                                            | Low/Med | Q4: decide before the first publish                                                                                             |
| Tooling churn (TypeScript 7, ESLint majors)                                                  | Low     | Pin exact versions; upgrade through an ADR                                                                                      |

## Open questions

| ID  | Question                                                                                             | Needed by |
| --- | ---------------------------------------------------------------------------------------------------- | --------- |
| Q1  | Which NVIDIA GPU host do we use (local Linux/Windows box, cloud GPU, CI runner)? Tracked as S0.      | S0 (M0.5) |
| Q2  | License (Apache-2.0, like cuda-python, or MIT)? Packages are `UNLICENSED` until decided.             | M3        |
| Q3  | Is the npm org `@cuda-typescript` available, and who owns it?                                        | M3        |
| Q4  | Keep the `cuda-typescript` name although it also targets Metal (trademark and clarity)?              | M3        |
| Q5  | Intel Macs (x86_64 Metal) in scope, or Apple Silicon only?                                           | 4.7       |
| Q6  | Platform scope beyond Linux/Windows x64 and macOS arm64: Linux arm64 (Jetson, Grace), Windows arm64? | M3        |
| Q7  | Runtimes other than Node (Bun, Deno)? koffi and N-API support differ.                                | M3        |
| Q8  | A higher-level array API (a `GpuArray` like CuPy) on top of the low-level API: before or after 1.0?  | M4        |
