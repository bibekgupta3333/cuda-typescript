# Work Breakdown Structure (WBS)

Owner: project maintainers. Last updated: 2026-12-09.

This is the plan of record. When a task's status changes, update its row in the
same PR. A task is `done` only when it meets the [Definition of Done](#definition-of-done)
and its own acceptance criteria.

**Status:** `todo` · `doing` · `done` · `blocked` · `moved → ID` (IDs are never reused or renumbered).
**Size:** S (under half a day), M (1 to 2 days), L (3 to 5 days), XL (needs splitting before starting).
**HW:** hardware needed to verify. `-` none, `mac` Apple Silicon, `nv` NVIDIA GPU on Linux/Windows.

## Goal

A typed TypeScript library for GPU compute in Node.js with one API and two
backends:

- **CUDA** (NVIDIA)
- **Metal/MPS** (Apple Silicon)

It follows the layers of NVIDIA's `cuda-python` (discovery, bindings, core);
see the [architecture overview](../architecture/overview.md). Every layer is
tested at the levels in the [testing strategy](#testing-strategy).

## Definition of Done

Every task, with no exceptions:

1. **Tests ship with the code.** New or changed behavior has tests at every
   level the [testing strategy](#testing-strategy) assigns to that layer. A bug
   fix starts with a failing test that reproduces it.
2. **Error paths are tested, not just the happy path.** Each thrown error type and
   each native failure code the code handles has a test (fault injection, 10.5,
   once the native interface it fakes exists).
3. **Coverage gates pass** ([targets](#coverage-targets)); coverage never drops below the
   current threshold.
4. **Hardware tasks are verified on hardware.** Tasks marked `mac`/`nv` pass their
   hardware-gated tests on a real GPU; the PR records GPU, OS, driver and Node.
   A skipped test does not count as passing.
5. `pnpm check` is green (format, lint, build, tests with coverage).
6. Docs, this WBS row, `MEMORY.md` (gotchas) and a changeset are updated
   ([documentation rules](../README.md#maintenance-rules)).
7. The `reviewer` role found no blockers, including the test-quality checks.

## Testing strategy

| Level                      | What it proves                                                                       | Tooling                                          | Runs                                      | WBS   |
| -------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------ | ----------------------------------------- | ----- |
| Unit                       | Classes and pure functions behave correctly, including errors                        | Vitest                                           | every PR, every OS                        | all   |
| Type-level                 | Public API types accept valid usage and reject invalid usage                         | Vitest `expectTypeOf` (`*.test-d.ts`)            | every PR                                  | 10.2  |
| Property-based             | Pure helpers hold their invariants for all inputs                                    | fast-check                                       | every PR                                  | 10.3  |
| Fault injection            | Each native error code maps correctly; rollback leaves no leak or half-created state | Fake bindings / fake native layer                | every PR (no GPU needed)                  | 10.5  |
| Shared backend suite       | Every backend behaves the same through the core API                                  | `packages/test-kit`                              | per backend: fake (every PR), Metal, CUDA | 2.6   |
| Numerical correctness      | GPU results match CPU references within stated tolerances                            | test-kit references + tolerance helpers          | GPU hosts                                 | 10.9  |
| Native memory safety       | No leaks, overflows or use-after-free in native code                                 | ASan + `leaks` (macOS), compute-sanitizer (CUDA) | GPU hosts, nightly                        | 10.6  |
| Stress and soak            | No growth in host or GPU memory over long alloc/launch/dispose loops                 | Vitest (tagged `stress`)                         | nightly on GPU hosts                      | 10.7  |
| Concurrency/responsiveness | Concurrent streams/promises are correct; the event loop stays responsive             | Timer-drift checks                               | GPU hosts                                 | 10.8  |
| Examples                   | Every example runs and checks its own output                                         | Vitest smoke tests                               | GPU hosts                                 | 10.10 |
| Packaging                  | Packed tarballs install and import on every OS, with or without a GPU                | publint, arethetypeswrong, tarball install       | every PR (Linux/macOS/Windows)            | 10.11 |
| Mutation                   | Tests actually catch regressions in core logic                                       | StrykerJS                                        | weekly; gate before 1.0                   | 10.13 |
| Performance                | No regressions in launch latency, copy bandwidth or GEMM                             | benchmarks (6.4)                                 | GPU hosts, release candidates             | 10.14 |

**Design for testability:** backends receive their bindings (CUDA) or native
module (Metal) through an injected interface. Fake implementations can then
exercise all TypeScript backend logic, including every error path, on any
machine. This is how CUDA backend logic gets tested on this Mac before an NVIDIA
host exists.

### Coverage targets

Enforced by `vitest.config.ts` thresholds (10.1).

**Hardware adapter convention (10.15):** the only code that calls a real native
library (koffi declarations that open `libcuda`, the loader for the Metal `.node`
addon) lives in files named `*.native.ts`. They stay thin, with no logic, and
every other file talks to them through an injected interface. The PR gate
excludes `*.native.ts`. Hardware runs include them by setting
`CUDA_TS_HARDWARE_COVERAGE=1`. Logic must never move into a `*.native.ts` file
to escape the gate; the reviewer checks this.

| Scope                                 | Lines | Branches | Functions |
| ------------------------------------- | ----- | -------- | --------- |
| `packages/core`                       | 95%   | 90%      | 95%       |
| All other packages (PR gate)          | 90%   | 85%      | 90%       |
| CUDA / Metal backends (hardware run)  | 90%   | 85%      | 90%       |
| Mutation score, `packages/core` (1.0) | 80%   | -        | -         |

## Milestones

| ID       | Milestone                 | Exit criteria                                                                                                                                          | Depends on           |
| -------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| **M0**   | Foundation                | `pnpm check` (with coverage gates) passes on Node 24 and 26 in CI; docs and agent framework in place.                                                  | -                    |
| **M0.5** | De-risking spikes         | S2 (Metal) done before W2; S1 (CUDA) done before 3.2. Results in `docs/research/`; ADR 0009 accepted or revised.                                       | M0 (S1: NVIDIA host) |
| **M1a**  | Metal walking skeleton    | vectorAdd runs on Apple Silicon through a **draft** core API (W1 to W3), with a test. The lessons are recorded and feed into 2.1.                      | M0, S2               |
| **M1b**  | Core API + Metal hardened | Final contracts (2.x); shared suite, fault-injection and type-level tests pass on Metal; ASan/`leaks` run clean.                                       | M1a                  |
| **M2**   | CUDA vectorAdd            | Same example, shared suite and compute-sanitizer run clean on an NVIDIA GPU (Linux; Windows best effort). CUDA fault-injection tests pass on every PR. | M1b, S1, NVIDIA host |
| **M3**   | 0.1.0 preview release     | Umbrella package, backend auto-selection, prebuilds, published to npm. Packaging tests pass on all OSes; soak tests run clean.                         | M2                   |
| **M4**   | Libraries                 | BLAS GEMM through cuBLAS and MPS behind one API, matching CPU references within tolerance.                                                             | M3                   |
| **M5**   | Generated CUDA bindings   | Driver/Runtime/NVRTC bindings generated from headers, with golden tests for the generator; hand-written ones retired.                                  | M2                   |
| **M6**   | 1.0                       | API frozen, docs site, benchmarks with regression gates, mutation score met, support policy.                                                           | M4, M5               |

**Why Metal first:** this development machine (Apple M4 Pro) can verify Metal
right away. CUDA needs an NVIDIA host (open question Q1).

**Why a walking skeleton (M1a) before the full core (M1b):** a contract designed
before any GPU code exists encodes guesses. W1 to W3 push the thinnest possible
vectorAdd through a draft API on real hardware. 2.1 then finalizes the
contract from what that taught us, before the shared suite and the fakes are
built on top of it.

## 1.0 Foundation (M0)

| ID   | Task                                                                                    | Deliverable                                       | Acceptance criteria                                                          | Size | HW  | Status      |
| ---- | --------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------- | ---- | --- | ----------- |
| 1.1  | Workspace: pnpm workspaces, `.node-version` 26, engines, git                            | root `package.json`, `pnpm-workspace.yaml`        | `pnpm install` works on Node 26                                              | S    | -   | done        |
| 1.2  | TypeScript: strict base config, project references, `@cuda-typescript/source` condition | `tsconfig.base.json`, per-package `tsconfig.json` | `pnpm build` emits `dist/` for every package                                 | S    | -   | done        |
| 1.3  | Lint and format: ESLint flat + typescript-eslint, Prettier, standards encoded as rules  | `eslint.config.js`, `.prettierrc.json`            | `pnpm lint` and `pnpm format:check` pass                                     | S    | -   | done        |
| 1.4  | Tests: Vitest projects, workspace smoke test                                            | `vitest.config.ts`                                | `pnpm test` passes; smoke test resolves every package from source            | S    | -   | done        |
| 1.5  | Release tooling: changesets                                                             | `.changeset/`                                     | `pnpm changeset status` passes (needs a first commit on `main`)              | S    | -   | done        |
| 1.6  | CI: lint/build/test with coverage on Linux, macOS, Windows × Node 24, 26                | `.github/workflows/ci.yml`                        | Green on first push to a GitHub remote; coverage report uploaded as artifact | S    | -   | done        |
| 1.7  | Docs framework: index, research, architecture, ADRs, WBS, guides, standards             | `docs/`                                           | Every doc linked from `docs/README.md`; link check passes                    | M    | -   | done        |
| 1.8  | Agent framework: `AGENTS.md`, `agents/roles`, `agents/workflows`, `.claude/agents` link | `AGENTS.md`, `agents/`                            | Claude Code lists the project subagents                                      | S    | -   | done        |
| 1.9  | Hardware-gated test helpers                                                             | -                                                 | Needs backend `isAvailable()`; moved to 2.8                                  | S    | -   | moved → 2.8 |
| 1.10 | Resolve open questions Q2 to Q4 (license, npm scope, name)                              | ADRs                                              | Decisions recorded                                                           | S    | -   | todo        |
| 1.11 | Docs link check in CI (relative links resolve)                                          | `scripts/check-links`                             | Broken link fails `pnpm check`; the script has a unit test                   | S    | -   | todo        |

## M0.5 De-risking spikes

Each spike is time-boxed, produces a dated note in `docs/research/`, and either
confirms or revises an ADR. Spike code is thrown away; only the findings and
any reproduction tests are kept.

| ID  | Spike                                                                                                                                                            | Deliverable                               | Acceptance criteria                                                                                                                         | Size | HW  | Status |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --- | ------ |
| S1  | CUDA completion and thread/context model with koffi: `cuLaunchHostFunc` + koffi registered callback vs. a context-correct worker; error propagation after launch | `docs/research/spike-cuda-completion.md`  | Answers the four questions in [ADR 0009](../adr/0009-cuda-completion-via-host-callbacks.md) with measurements; ADR 0009 accepted or revised | M    | nv  | todo   |
| S2  | Metal completion to Promise: `addCompletedHandler` + `Napi::ThreadSafeFunction`; object lifetimes under ARC and JS GC; command-buffer errors                     | `docs/research/spike-metal-completion.md` | Promise resolves and rejects correctly under 10k concurrent command buffers with no crash or leak (`leaks`); ADR 0004/0008 confirmed        | M    | mac | todo   |

## M1a Metal walking skeleton

| ID  | Task                                                                                                                        | Deliverable                    | Acceptance criteria                                                                                        | Size | HW  | Status |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------- | ---- | --- | ------ |
| W1  | Draft contracts, only what vectorAdd needs: `Backend`, `Device`, `Buffer`, `Program`, `Kernel`, `Stream.launch/synchronize` | `packages/core` (marked draft) | Compiles; unit tests for the pure parts; marked draft in TSDoc                                             | S    | -   | todo   |
| W2  | Minimal Metal addon + `MetalBackend` implementing the draft; the native module behind an injected interface (`*.native.ts`) | `packages/metal`               | Builds with Command Line Tools; native interface defined, which unblocks 10.5 for Metal                    | M    | mac | todo   |
| W3  | `examples/vector-add` on Metal through the draft API                                                                        | example + smoke test           | 1M elements match the CPU reference; contract lessons written into `docs/architecture/backend-contract.md` | S    | mac | todo   |

## 2.0 Core API: `@cuda-typescript/core` (M1b)

| ID  | Task                                                                                                                                                                                    | Deliverable         | Acceptance criteria                                                                                                                        | Size | HW  | Status |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---- | --- | ------ |
| 2.1 | Contracts: finalize from W1 to W3 lessons. `Backend`, `Device`, `Stream`, `Buffer`, `Program`, `Kernel`, `GpuEvent`, value types (`Dim3`, `LaunchConfig`, `DeviceInfo`, `Capabilities`) | `src/contracts/`    | Matches [backend contract](../architecture/backend-contract.md); TSDoc on all exports; type-level tests for valid and invalid usage (10.2) | M    | -   | todo   |
| 2.2 | `NativeResource` base: dispose / `Symbol.dispose`, idempotent, use-after-dispose error, `FinalizationRegistry` leak warning                                                             | `src/lifecycle/`    | Tests: double dispose, `using`, use-after-dispose throws, release failure becomes a warning (never throws), leak warning under forced GC   | M    | -   | todo   |
| 2.3 | Error model: `GpuError` → `BackendUnavailableError`, `CompileError` (with log), `LaunchError`, `DisposedError`, `UnsupportedKernelLanguageError`                                        | `src/errors/`       | One test per error class: code, API name, message, `cause` chain, `instanceof` across the hierarchy                                        | S    | -   | todo   |
| 2.4 | Pure helpers: `Dim3` normalization, launch-config validation, kernel-arg typing (`i32`/`u32`/`f32`/`f64`/`u64`/buffer)                                                                  | `src/launch/`       | Property-based tests (10.3) for invariants and bounds; example tests for every rejected input                                              | M    | -   | todo   |
| 2.5 | `BackendRegistry`: register, priority, `CUDA_TS_BACKEND` override, lazy `isAvailable()` with reasons                                                                                    | `src/registry/`     | Tests with fake backends: priority, override, invalid override, all unavailable, `isAvailable()` throwing is recorded as a reason          | M    | -   | todo   |
| 2.6 | Shared backend test suite (runs against every available backend)                                                                                                                        | `packages/test-kit` | Covers every behavior in the backend contract; runs on the fake backend in every PR                                                        | L    | -   | todo   |
| 2.7 | Fake in-memory backend (CPU) for unit tests of core and the umbrella package                                                                                                            | `packages/test-kit` | Passes the shared suite (kernels limited to built-ins)                                                                                     | M    | -   | todo   |
| 2.8 | Hardware-gated test helpers (`hasCuda()`, `hasMetal()`, `describe.runIf`) built on backend `isAvailable()` (moved from 1.9)                                                             | `packages/test-kit` | GPU tests skip cleanly without a GPU; helpers have their own unit tests                                                                    | S    | -   | todo   |

## 3.0 CUDA backend: `@cuda-typescript/cuda-bindings`, `@cuda-typescript/cuda` (M2)

| ID  | Task                                                                                                                                                                                | Deliverable                     | Acceptance criteria                                                                                                                                    | Size | HW  | Status |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | --- | ------ |
| 3.1 | Pathfinder: locate `libcuda` / `nvcuda.dll`, `libnvrtc`, `libnvJitLink` (CUDA_HOME/CUDA_PATH, LD_LIBRARY_PATH, system dirs, pip/conda layouts)                                      | `cuda-bindings/src/pathfinder/` | Candidate generation is pure and tested for Linux, Windows and macOS inputs (property + table tests); error lists every location tried                 | M    | -   | todo   |
| 3.2 | Driver API bindings (koffi), hand-written subset: init, version, device, primary context, mem alloc/free, memcpy (sync and async), module load, get function, launch, stream, event | `cuda-bindings/src/driver/`     | Every call goes through one `check()` that maps `CUresult`; `check()` and the declaration table are unit-tested; each function tested on an NVIDIA GPU | L    | nv  | todo   |
| 3.3 | NVRTC bindings: create, compile, log, PTX/CUBIN                                                                                                                                     | `cuda-bindings/src/nvrtc/`      | Tests: valid program compiles; invalid program's error includes the NVRTC log; options passed through                                                  | M    | nv  | todo   |
| 3.4 | `CUresult` / `nvrtcResult` name tables (single source of truth, generated from headers when available)                                                                              | `cuda-bindings/src/errors/`     | Completeness test against the header list; no duplicate codes                                                                                          | S    | -   | todo   |
| 3.5 | Async completion using the mechanism chosen in S1 / ADR 0009 (synchronize, copies)                                                                                                  | bindings                        | Responsiveness test: timer drift under 10 ms during a 2 s kernel (10.8)                                                                                | M    | nv  | todo   |
| 3.6 | `CudaBackend` implementing the core contracts, with bindings injected                                                                                                               | `cuda/src/`                     | Fault-injection tests (10.5) pass on every PR; shared suite, numerical tests and compute-sanitizer pass on an NVIDIA GPU                               | L    | nv  | todo   |
| 3.7 | Version and feature gating with `cuDriverGetVersion` (CUDA 12.x and 13.x)                                                                                                           | `cuda/src/`                     | Table tests with faked driver versions; clear error when the driver is too old                                                                         | S    | nv  | todo   |
| 3.8 | Page-locked (pinned) host memory: decide the API (`device.allocateHost()` or staging buffers inside `Buffer.write/read`) and implement it with `cuMemHostAlloc`                     | ADR + `cuda/src/`               | ADR recorded; copy-bandwidth test shows the pinned path is faster; Metal maps it to shared storage or reports the capability as absent                 | M    | nv  | todo   |

## 4.0 Metal/MPS backend: `@cuda-typescript/metal` (M1b)

4.1 to 4.4 harden the minimal code from W2: full error conversion, edge cases,
and the tests listed below. They extend W2 rather than replacing it.

| ID  | Task                                                                                                    | Deliverable           | Acceptance criteria                                                                                                                        | Size | HW  | Status |
| --- | ------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---- | --- | ------ |
| 4.1 | Native addon scaffold: node-gyp, Objective-C++ with ARC, node-addon-api, handle table, error conversion | `metal/native/`       | Builds with Command Line Tools and with ASan (10.6); loads lazily; test: on Linux/Windows the package imports and `isAvailable()` is false | M    | mac | todo   |
| 4.2 | Device, command queue, shared-storage buffers, `MTLSharedEvent`                                         | native + `metal/src/` | Tests: round-trip at sizes 0, 1, unaligned and 256 MiB; invalid handles throw; events order work                                           | M    | mac | todo   |
| 4.3 | Runtime MSL compile (`newLibraryWithSource`) to compute pipeline state                                  | native + `metal/src/` | Tests: valid compile; compile error includes the Metal compiler log; missing function name throws                                          | M    | mac | todo   |
| 4.4 | Dispatch: argument encoding (`setBuffer` / `setBytes`), threadgroup memory, `dispatchThreadgroups`      | native + `metal/src/` | vectorAdd correct for 1M elements; every scalar arg type round-trips; oversize threadgroup rejected before dispatch                        | M    | mac | todo   |
| 4.5 | Async completion: `addCompletedHandler` resolves a Promise through a threadsafe function                | native                | Responsiveness test (10.8); command-buffer error status rejects the promise with `MetalError`                                              | M    | mac | todo   |
| 4.6 | `MetalBackend` implementing the core contracts, with the native module injected                         | `metal/src/`          | Fault-injection tests pass on every PR; shared suite, numerical tests and `leaks` pass on Apple Silicon                                    | L    | mac | todo   |
| 4.7 | Prebuilds for darwin-arm64 (prebuildify + node-gyp-build)                                               | release workflow      | Tarball-install test (10.11) on a clean Mac without a compiler passes                                                                      | M    | mac | todo   |

## 5.0 Umbrella package and examples (M1b to M3)

| ID  | Task                                                                       | Deliverable                                          | Acceptance criteria                                                                                      | Size | HW     | Status |
| --- | -------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---- | ------ | ------ |
| 5.1 | `cuda-typescript`: re-export core, register CUDA and Metal, `getBackend()` | `packages/cuda-typescript`                           | Tests with fake backends: selection, override, no-backend error; import test on every OS                 | S    | -      | todo   |
| 5.2 | `examples/device-query`                                                    | example                                              | Smoke test (10.10) passes on both backends                                                               | S    | mac/nv | todo   |
| 5.3 | `examples/vector-add` (CUDA C++ and MSL sources)                           | example                                              | Smoke test verifies results against the CPU reference on both backends                                   | S    | mac/nv | todo   |
| 5.4 | `examples/matmul-shared-memory`                                            | example                                              | Smoke test verifies results within tolerance on both backends                                            | M    | mac/nv | todo   |
| 5.5 | Getting-started guide and API reference (typedoc)                          | `docs/guides/getting-started.md`, generated API docs | Code snippets in the guide are extracted and run as tests; a new user runs vectorAdd in under 10 minutes | M    | -      | todo   |
| 5.6 | 0.1.0 release: changesets publish workflow, provenance                     | release workflow                                     | Release is blocked unless all test levels for M3 pass; packages on npm with provenance                   | M    | -      | todo   |

## 6.0 Libraries (M4)

| ID  | Task                                                      | Deliverable         | Acceptance criteria                                                                        | Size | HW     | Status |
| --- | --------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------ | ---- | ------ | ------ |
| 6.1 | `Blas` contract (GEMM f32/f16 first)                      | core                | Contract, type-level tests, and shared-suite cases (shapes, transposes, strides)           | M    | -      | todo   |
| 6.2 | cuBLAS bindings + CUDA `Blas`                             | cuda-bindings, cuda | Matches the CPU reference within documented tolerance across shapes; fault-injection tests | L    | nv     | todo   |
| 6.3 | `MPSMatrixMultiplication` + Metal `Blas`                  | metal               | Matches the CPU reference within documented tolerance across shapes; fault-injection tests | L    | mac    | todo   |
| 6.4 | Benchmarks package (GEMM, copy bandwidth, launch latency) | `benchmarks/`       | Reproducible results recorded in docs; baseline stored for 10.14                           | M    | mac/nv | todo   |

## 7.0 Advanced features (after M3, ordered by demand)

Each item is planned in detail when it starts. Its acceptance criteria must
cover the test levels the [testing strategy](#testing-strategy) assigns to it,
including shared-suite cases behind its capability flag.

| ID  | Task                                                                                           | Size | HW     | Status |
| --- | ---------------------------------------------------------------------------------------------- | ---- | ------ | ------ |
| 7.1 | Memory pools / async allocation (`cuMemAllocAsync`, `MTLHeap`)                                 | L    | mac/nv | todo   |
| 7.2 | Graphs (CUDA graphs; Metal indirect command buffers), behind a capability                      | XL   | mac/nv | todo   |
| 7.3 | nvJitLink / LTO linking (CUDA only)                                                            | L    | nv     | todo   |
| 7.4 | **Research:** portable kernel language (WGSL or a TypeScript DSL compiled to CUDA C++ and MSL) | XL   | -      | todo   |
| 7.5 | Zero-copy interop (DLPack-style descriptors, external `ArrayBuffer` on unified memory)         | L    | mac/nv | todo   |
| 7.6 | Multi-GPU and peer access (CUDA)                                                               | L    | nv     | todo   |
| 7.7 | Device management/telemetry (NVML)                                                             | M    | nv     | todo   |

## 8.0 Generated CUDA bindings (M5)

| ID  | Task                                                                                 | Acceptance criteria                                                                          | Size | HW  | Status |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ---- | --- | ------ |
| 8.1 | Header parser (libclang JSON AST or a tree-sitter C grammar) for `cuda.h`, `nvrtc.h` | Unit tests on header fixtures (structs, enums, function pointers, macros, versioned symbols) | L    | -   | todo   |
| 8.2 | Code generator emitting koffi declarations + TS types + enums + result-code tables   | Golden (snapshot) tests for generated output; generated code passes lint and typecheck       | L    | -   | todo   |
| 8.3 | Generated-file seal (content hash + "do not edit" header) and a CI check             | Test: a hand edit fails the check                                                            | S    | -   | todo   |
| 8.4 | Replace the hand-written subset; full Driver API + NVRTC coverage                    | Existing tests unchanged and green; signature smoke test for every generated function        | L    | nv  | todo   |
| 8.5 | Runtime API (`libcudart`) coverage, if users need it                                 | Same bar as 8.4                                                                              | L    | nv  | todo   |

## 9.0 Hardening and 1.0 (M6)

| ID  | Task                                                                   | Size | Status |
| --- | ---------------------------------------------------------------------- | ---- | ------ |
| 9.1 | Docs site (typedoc + guides) published                                 | M    | todo   |
| 9.2 | Support policy: Node, CUDA driver, macOS versions; deprecation process | S    | todo   |
| 9.3 | Self-hosted GPU CI runners (NVIDIA Linux, Apple Silicon)               | M    | todo   |
| 9.4 | Security review (native memory safety, FFI bounds checks)              | M    | todo   |
| 9.5 | API freeze review and 1.0 release                                      | M    | todo   |

## 10.0 Test infrastructure and quality gates (cross-cutting)

| ID    | Task                                                                                                                                                                             | Deliverable               | Acceptance criteria                                                                                       | Size | HW     | Status |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------- | ---- | ------ | ------ |
| 10.1  | Coverage: `@vitest/coverage-v8`, per-scope thresholds, `pnpm check` runs with coverage                                                                                           | `vitest.config.ts`        | Thresholds from [coverage targets](#coverage-targets) enforced; dropping below fails `pnpm check`         | S    | -      | done   |
| 10.2  | Type-level tests for the public API, starting with W1 (`*.test-d.ts`, Vitest typecheck)                                                                                          | Vitest config, test files | Invalid usage (wrong arg types, missing dialects, disposed handles typed `never`) fails the type test     | S    | -      | todo   |
| 10.3  | Property-based testing with fast-check, with shared arbitraries in test-kit (dims, sizes, dtypes, paths)                                                                         | `packages/test-kit`       | Used by 2.4 and 3.1; failing seeds are logged and reproducible                                            | S    | -      | todo   |
| 10.4  | Test-kit utilities: CPU reference kernels, tolerance comparison (ulp/relative), deterministic data generators                                                                    | `packages/test-kit`       | Utilities have their own unit tests                                                                       | M    | -      | todo   |
| 10.5  | Fault-injection harness: (after W2 for Metal and 3.2 for CUDA, which define the interfaces) fake CUDA bindings and fake Metal native module that can fail any call with any code | `packages/test-kit`       | Every backend method has a test for each failure it handles; asserts no half-created objects and no leaks | M    | -      | todo   |
| 10.6  | Native memory safety: Metal addon ASan build + `leaks --atExit`; CUDA `compute-sanitizer --tool memcheck` over the shared suite                                                  | scripts + docs            | Clean runs required for M1b (Metal) and M2 (CUDA); nightly afterwards                                     | M    | mac/nv | todo   |
| 10.7  | Stress and soak: 100k alloc/launch/dispose cycles; GC-only cleanup path; measure RSS and device memory                                                                           | `stress` test tag         | No growth beyond a documented bound; runs nightly on GPU hosts                                            | M    | mac/nv | todo   |
| 10.8  | Concurrency and responsiveness: concurrent streams, many pending promises, timer-drift check during long kernels                                                                 | test-kit helper + tests   | Drift under 10 ms; results correct under concurrency                                                      | S    | mac/nv | todo   |
| 10.9  | Numerical correctness suite with documented tolerances per dtype and operation                                                                                                   | test-kit + docs           | Tolerances documented in `docs/guides/testing.md`; both backends compared against the same references     | M    | mac/nv | todo   |
| 10.10 | Example smoke tests: each example exports `main()` and verifies its own output                                                                                                   | `examples/*/test`         | Every example covered; runs on GPU hosts                                                                  | S    | mac/nv | todo   |
| 10.11 | Packaging tests: publint, arethetypeswrong, `pnpm pack` + clean install + import on Linux/macOS/Windows                                                                          | CI job                    | Runs on every PR; import works without a GPU on every OS                                                  | M    | -      | todo   |
| 10.12 | Hardware test runs in CI: nightly and pre-release on self-hosted Metal and NVIDIA runners (depends on 9.3)                                                                       | workflow                  | Hardware-gated suites, sanitizers and soak tests run with results posted to the PR/release                | M    | mac/nv | todo   |
| 10.13 | Mutation testing (StrykerJS) on `packages/core`                                                                                                                                  | config + weekly job       | Score of at least 80% before 1.0; surviving mutants triaged                                               | M    | -      | todo   |
| 10.14 | Performance regression gate using 6.4 baselines                                                                                                                                  | workflow                  | More than 10% regression on a tracked benchmark blocks a release                                          | M    | mac/nv | todo   |
| 10.15 | Hardware adapter coverage convention: `*.native.ts` excluded from the PR gate, included when `CUDA_TS_HARDWARE_COVERAGE=1`                                                       | `vitest.config.ts`, docs  | Convention documented here and in the testing guide; config implements it                                 | S    | -      | done   |

## Critical path

`M0 → S2 → W1–W3 (M1a) → 2.x + 10.2–10.5 + 4.x + 10.6, 10.8 (M1b) → S1 → 3.x (M2) → 4.7, 5.x, 10.7, 10.10, 10.11 (M3)`

S1 needs an NVIDIA host but only blocks 3.2 onward, so M1a and M1b don't wait for Q1.
The fault-injection harness (10.5) lets 3.x TypeScript logic be built and tested
on this Mac before an NVIDIA host exists. Only the `nv` acceptance criteria wait
for Q1. On a machine with both an NVIDIA host and a Mac available, 3.x and 4.x
can run in parallel once 2.1 to 2.3 are done.

## Risks

| Risk                                                                      | Impact  | Mitigation                                                                                            |
| ------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------- |
| No NVIDIA hardware available for development                              | High    | Q1; fault injection (10.5) covers TypeScript logic meanwhile; rent a cloud GPU for M2; runner (9.3)   |
| CUDA contexts are per thread; koffi async workers have no current context | High    | Spike S1 before 3.2; ADR 0009 (host callbacks, no driver calls off the main thread)                   |
| Metal completion callbacks vs. ARC and JS GC lifetimes (crashes, leaks)   | High    | Spike S2 before W2; ASan + `leaks` (10.6)                                                             |
| Contract designed before real GPU code exists                             | Medium  | Walking skeleton M1a before finalizing 2.1                                                            |
| GitHub macOS runners lack full Metal support                              | Medium  | Run Metal GPU tests locally or on a self-hosted Mac until verified                                    |
| Hardware tests silently skipped make a release look green                 | High    | Release gate (5.6) requires hardware-run reports; a skip is not a pass (Definition of Done item 4)    |
| Native memory bugs (use-after-free, leaks)                                | High    | ASan, `leaks`, compute-sanitizer (10.6); soak tests (10.7); lifecycle rules                           |
| FFI overhead in hot paths                                                 | Medium  | Batch at the API level; benchmark (6.4); move hot paths to a native addon only if measured            |
| CUDA and Metal semantics diverge (memory, sync, args)                     | Medium  | Capabilities; shared test suite; keep the contract minimal                                            |
| Floating-point differences between backends                               | Medium  | Documented tolerances per dtype and operation (10.9); never require bit-exact results across backends |
| "CUDA" trademark in a name that also covers Metal                         | Low/Med | Q4: decide before the first publish                                                                   |
| Tooling churn (TypeScript 7, ESLint majors)                               | Low     | Pin exact versions; upgrade through an ADR                                                            |

## Open questions

| ID  | Question                                                                                             | Needed by |
| --- | ---------------------------------------------------------------------------------------------------- | --------- |
| Q1  | Which NVIDIA GPU host do we use (local Linux/Windows box, cloud GPU, CI runner)?                     | M2        |
| Q2  | License (Apache-2.0, like cuda-python, or MIT)? Packages are `UNLICENSED` until decided.             | M3        |
| Q3  | Is the npm org `@cuda-typescript` available, and who owns it?                                        | M3        |
| Q4  | Keep the `cuda-typescript` name although it also targets Metal (trademark and clarity)?              | M3        |
| Q5  | Intel Macs (x86_64 Metal) in scope, or Apple Silicon only?                                           | 4.7       |
| Q6  | Platform scope beyond Linux/Windows x64 and macOS arm64: Linux arm64 (Jetson, Grace), Windows arm64? | M3        |
| Q7  | Runtimes other than Node (Bun, Deno)? koffi and N-API support differ.                                | M3        |
| Q8  | A higher-level array API (a `GpuArray` like CuPy) on top of the low-level API: before or after 1.0?  | M4        |
