# @cuda-typescript/test-kit

Test utilities shared by every package. The package is private (`"private": true`) and never published, so changes to it need no changeset.

Status: the shared backend suite (WBS 2.6) and the fake in-memory backend (WBS 2.7), fast-check arbitraries and `assertProperty` (WBS 10.3), and numerical utilities (WBS 10.4). It is a Vitest project like every other package and resolves workspace packages from `src/`. See [the WBS](../../docs/plan/wbs.md) for the plan and [the testing guide](../../docs/guides/testing.md) for how tests are written.

## Contents

| WBS  | Content                                                                                                                     | Source           |
| ---- | --------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 2.6  | Shared backend suite: `describeBackendSuite`, `SUITE_PROGRAMS`, `SUITE_FEATURES`                                            | `src/suite/`     |
| 2.7  | Fake in-memory backend: `FakeBackend`, `BUILTIN_KERNELS`, `FakeGpuError`, `FakeNativeError`                                 | `src/fake/`      |
| 2.6  | CPU references of the suite kernels: `affineU32`, `spinU32`                                                                 | `src/reference/` |
| 10.4 | CPU references: `vectorAdd`, `matmul`                                                                                       | `src/reference/` |
| 10.4 | Tolerance comparison: `ulpDistance`, `UlpTolerance`, `RelAbsTolerance`, `assertClose`, `compareClose`, `DEFAULT_TOLERANCES` | `src/numeric/`   |
| 10.4 | Deterministic data: `SeededRandom` (xoshiro128\*\*), `randomFloats`, `specialFloats`                                        | `src/data/`      |

The [testing guide](../../docs/guides/testing.md#numerical-correctness) documents how to use them and the default tolerances.

## Planned contents

| WBS          | Content                                      |
| ------------ | -------------------------------------------- |
| 2.8          | Hardware gating: `hasCuda()`, `hasMetal()`   |
| 10.5a, 10.5b | Fault-injection harnesses for Metal and CUDA |

## Shared backend suite (WBS 2.6) and fake backend (WBS 2.7)

Every backend package runs the one suite from its own tests, so the test-kit never imports a backend:

```ts
import { describeBackendSuite } from '@cuda-typescript/test-kit';

await describeBackendSuite({
  label: 'metal',
  createBackend: () => new MetalBackend(),
  gaps: { waitOptions: 'WBS 2.9' }, // run as expected failures until implemented
});
```

| Harness field    | Meaning                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| `createBackend`  | A fresh backend; called once for the suite and again by cases that dispose a device                    |
| `faults`         | `failNextRelease(backend)` for the failed-release cases; skipped with a reason without it              |
| `gaps`           | Features of `SUITE_FEATURES` the backend lacks, each with its follow-up; their cases run as `it.fails` |
| `spinIterations` | Length of the `spin` kernel that keeps a stream busy (default 10,000,000, about 130 ms on an M4 Pro)   |
| `testTimeoutMs`  | Per-case timeout (default 30 s)                                                                        |

The suite skips with the backend's reason where `isAvailable()` says no. What it covers, and the contract gaps it exposed, are in the [backend contract](../../docs/architecture/backend-contract.md#how-the-suite-runs).

`FakeBackend` implements every contract on the CPU: simulated device memory with an out-of-memory error, in-order streams whose launches finish in a later turn of the event loop, `WaitOptions` (abort and timeout), and deferred release (a buffer used by queued work is freed, and overwritten with `0xde`, only once that work completes). It "compiles" a `Program` by looking its entry point up in `BUILTIN_KERNELS` (the suite's kernels), so other kernels fail with `CompileError`. `failNextRelease(code)` injects a native release failure; `liveHandleCount` and `allocatedBytes` expose leaks. Options: `name`, `kernelLanguage`, `deviceCount`, `unavailableReason`, `memoryBytes`, `spinIterationsPerMs`, `honorWaitOptions`.

## Property-based testing (WBS 10.3)

| Export                                                 | What it is                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------- |
| `arbSafeInteger`, `arbByteSize`                        | Integers beyond 32 bits; sizes in bytes                       |
| `arbDimension`, `arbDim3`, `arbNormalizedDim3`         | Launch dimensions in every `Dim3` form                        |
| `arbLaunchLimits`, `arbLaunchConfigWithin`             | Device and kernel limits, and launch configs that fit them    |
| `arbScalarType`, `arbScalarArg`                        | Scalar dtypes and valid scalar kernel arguments               |
| `assertProperty`, `propertyParameters`, `PROPERTY_ENV` | `fc.assert` that replays a failure from `FC_SEED` / `FC_PATH` |

How to replay a failing seed: [testing guide](../../docs/guides/testing.md#reproducing-a-failure).

Packages use it only from their tests (as a `devDependency`), never from `src/`, so it never ships inside a published package.
