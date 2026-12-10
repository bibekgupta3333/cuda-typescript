# Testing

The plan of record for testing (Definition of Done, test levels, coverage
targets, test tasks 10.x) is in the [WBS](../plan/wbs.md#testing-strategy).
This guide covers how to run and write tests.

The test levels, what each proves and when each runs are defined once in the
[WBS testing strategy](../plan/wbs.md#testing-strategy).

## Running tests

| Command                                           | What it does                                    |
| ------------------------------------------------- | ----------------------------------------------- |
| `pnpm test`                                       | All packages                                    |
| `pnpm test:coverage`                              | All packages with coverage gates (CI runs this) |
| `pnpm vitest run --project @cuda-typescript/core` | One package                                     |
| `pnpm vitest run path/to/file.test.ts -t "name"`  | One file / one test                             |
| `pnpm test:packaging`                             | Packaging tests (see below)                     |

The HTML coverage report is written to `coverage/index.html`.

## Packaging tests

`pnpm test:packaging` (WBS 10.11, [`scripts/test-packaging`](../../scripts/test-packaging/README.md)) checks
what `pnpm publish` would upload. It builds, then for every package in
`packages/` that is not `private`:

1. `pnpm pack`s it. pnpm rewrites `workspace:*` dependencies to real versions
   here; the test fails if a `workspace:` specifier survives or an internal
   dependency doesn't match the version that was packed.
2. Lints the tarball with [publint](https://publint.dev) (`--strict`) and
   [arethetypeswrong](https://arethetypeswrong.github.io) with the `esm-only`
   profile (the packages are ESM-only and need Node 24+, so `node10` and
   `require` resolution are out of scope). A package without types fails.
3. Installs the tarball with npm into its own fresh project outside the
   repository. `overrides` point internal dependencies at their tarballs, and the
   lockfile is checked so none of them came from the registry. One project per
   package means an undeclared dependency can't be satisfied by a hoisted sibling.
4. Imports every `exports` entry point in plain Node (ESM, default conditions).
   The dev-only `@cuda-typescript/source` condition points at `src/`, which isn't
   in the tarball, so a package that only works through it fails here.
   Stripping that condition from published manifests is tracked as WBS 10.17.

Install scripts are skipped (`--ignore-scripts`): importing a package must never
need a native addon or a GPU, so backends load native code lazily (`isAvailable()`),
not at import time. Building and loading the Metal addon from a tarball is
covered by its prebuild task (WBS 4.7).

CI runs this in the `packaging` job on Linux, macOS and Windows with Node 24 and
26, on every PR. Set `CUDA_TS_KEEP_PACKAGING_DIR=1` to keep the temporary
directory for debugging.

## Type-level tests

`*.test-d.ts` files hold type-level tests (`expectTypeOf`, `@ts-expect-error`). Vitest
type-checks them with `tsc` in every package whose `test/` folder has a `tsconfig.json`; the
same run type-checks the other test files there too. See WBS 10.2.

## Coverage gates

Thresholds live in `vitest.config.ts` and match the
[coverage targets](../plan/wbs.md#coverage-targets). `pnpm check` fails if
coverage drops below them. Don't lower a threshold to get a change through; add tests.
Code that can only run on a GPU lives in thin `*.native.ts` adapter files. The
PR gate excludes them, and hardware runs include them:

```sh
pnpm test:hw:metal   # on Apple Silicon: covers packages/metal adapters
pnpm test:hw:cuda    # on an NVIDIA host: covers packages/cuda and cuda-bindings adapters
```

The scripts use Vitest's `--mode`, so they work the same in bash, cmd and
PowerShell. `test:hw:metal` first builds the Metal addon (`pnpm build:native`). In
a hardware run, a backend that isn't available fails the run instead of skipping
its tests, because a skipped hardware test is not a pass.

Keep logic out of `*.native.ts`. Everything else talks to the adapters through an
injected interface, so fakes can test it in every PR. See the
[WBS hardware adapter convention](../plan/wbs.md#coverage-targets).

## Type-level tests

Files named `*.test-d.ts` (WBS 10.2) are type-checked by Vitest, never run. They
use `expectTypeOf` for valid usage and `// @ts-expect-error` for invalid usage;
an unused `@ts-expect-error` fails the test, so a type that becomes too loose is
caught. `pnpm test` runs them with the rest. Vitest type-checks them with each
package's `test/tsconfig.json` (set in the root `vitest.config.ts`), so a package
that adds type tests needs that file, which typed linting needs anyway.

## Property-based tests

Pure helpers (launch config, kernel-argument packing, path candidates) are
tested with [fast-check](https://fast-check.dev/) properties next to example
tests: the properties check invariants and bounds over generated inputs, and the
example tests pin each rejected input and its message. Property files are named
`*.property.test.ts`.

Shared arbitraries live in `@cuda-typescript/test-kit` (WBS 10.3), so every
package generates the same domain values:

| Arbitrary                                            | Generates                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------- |
| `arbSafeInteger(min, max)`                           | Safe integers in a range, beyond `fc.integer`'s 32-bit limit        |
| `arbByteSize({ min, max })`                          | Sizes in bytes (default 0 to 1 GiB)                                 |
| `arbDimension(max)`, `arbDim3(max)`                  | Valid launch dimensions; `Dim3` in every accepted form              |
| `arbNormalizedDim3(max)`                             | Three-axis extents within per-axis bounds                           |
| `arbLaunchLimits()`, `arbLaunchConfigWithin(limits)` | Device and kernel limits, and launch configs that fit them          |
| `arbScalarType()`, `arbScalarArg(type?)`             | Scalar dtypes, and valid scalar kernel arguments of one or any type |

Run properties with `assertProperty` from the test-kit instead of `fc.assert`,
so that every property can be replayed from the environment:

```ts
import { arbDim3, assertProperty } from '@cuda-typescript/test-kit';
import fc from 'fast-check';

assertProperty(fc.property(arbDim3(), (dim) => normalizeDim3(dim).length === 3));
```

### Reproducing a failure

A failing property throws, and Vitest prints fast-check's report with the seed,
the replay path and the shrunk counterexample:

```text
Property failed after 2 tests
{ seed: -538203562, path: "1:1:0", endOnFailure: true }
Counterexample: [1000]
```

Replay exactly that case by passing the seed and path back, and run only that
test with `-t` (a path belongs to one property; other properties given the same
path may fail with a bad path):

```sh
FC_SEED=-538203562 FC_PATH="1:1:0" pnpm vitest run packages/core/test/launch.property.test.ts -t "is idempotent"
```

| Variable      | Effect                                                             |
| ------------- | ------------------------------------------------------------------ |
| `FC_SEED`     | Seed of the random generator (a 32-bit integer)                    |
| `FC_PATH`     | Replay path to the failing case; needs `FC_SEED`                   |
| `FC_NUM_RUNS` | Number of generated cases, for example `10000` for a longer search |

The environment wins over parameters given in code. A malformed variable fails
the test instead of silently running with a random seed. Turn every failure you
fix into an example test, so it is checked on every run regardless of the seed.

## Fault injection

Backends receive their native layer (CUDA bindings, Metal addon) through an
interface. Tests replace it with a fake that can make any call fail with any native
code, then assert:

- the right `GpuError` subclass, code, domain and API name are thrown, and the
  injected native error is in the cause chain (`causeChain(error)` from the test-kit);
- nothing half-created is returned and nothing created earlier leaks (rollback):
  the fake's live-handle count returns to where it was;
- `dispose()` still never throws; a failed release is a `GpuResourceWarning` and
  is never retried.

This is how CUDA backend logic is tested on machines without an NVIDIA GPU. The
harness is split by what it knows
([ADR 0010](../adr/0010-fault-injection-harness-placement.md)):

| Piece                             | Where                                    | What it does                                                                                                                               |
| --------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `FaultPlan<Api>`                  | `@cuda-typescript/test-kit`              | `failCall(api, n, code)`, `failEveryCall(api, code)`; logs every call; `pending()` lists planned faults that never fired                   |
| `HandleLedger`, `HandleLeakError` | `@cuda-typescript/test-kit`              | Handles a fake handed out, with reference counts; `assertClean()` throws on a leak or a release of a handle that wasn't live               |
| `faultCases`, `faultPoints`       | `@cuda-typescript/test-kit`              | "Each call × each code" tables; one fault point per call of a recorded run, to fail every step in turn                                     |
| `FakeCudaDriver` (WBS 10.5b)      | `@cuda-typescript/cuda-bindings/testing` | The full `CudaDriverApi`: `faults` (a `FaultPlan`), `handles` (a `HandleLedger`), init/context/handle checks like a single-threaded driver |

`@cuda-typescript/cuda-bindings/testing` is a workspace-only export (it has only the
`@cuda-typescript/source` condition), so packages such as `packages/cuda` can use the
fake in tests without a dependency cycle through the test-kit.

```ts
import { CU_RESULT, CudaError } from '@cuda-typescript/cuda-bindings';
import { FakeCudaDriver } from '@cuda-typescript/cuda-bindings/testing';
import { faultPoints } from '@cuda-typescript/test-kit';

// Record one clean run, then fail each of its calls in turn.
const recorded = new FakeCudaDriver();
createThings(recorded).dispose();
for (const { api, nth } of faultPoints(recorded.faults.calls)) {
  const driver = new FakeCudaDriver();
  driver.faults.failCall(api, nth, CU_RESULT.codeOf('CUDA_ERROR_OUT_OF_MEMORY'));
  expect(() => createThings(driver)).toThrow(CudaError);
  expect(driver.faults.pending()).toEqual([]); // the planned failure was reached
  driver.handles.assertClean(); // everything acquired before it was released
}
```

An injected failure skips the fake's behavior, so a failed create writes no output
and creates nothing, and a failed destroy releases nothing (prefer a leak). The NVRTC
fake (WBS 3.3) can adopt the same `FaultPlan` with its own API names; Metal (10.5a)
follows the same split.

`FakeMetalNative` (WBS 10.5a) lives in `packages/metal/test/support/fake-metal-native.ts`.
Its calls go through a `FaultPlan` and its handles through a `HandleLedger`. Metal
failures are addon-shaped errors (`api`, `code`, maybe `domain`), not integer
statuses, so the fake registers each injected error under a fault id that the plan
returns as the call's status:

```ts
const native = new FakeMetalNative();
native.failNext('newBuffer', injected); // the next call
native.fail('openDevice', { error }, 2); // the second call over the fake's lifetime
native.fail('bufferWrite', { error }, 'every'); // every later call
native.fail('compilePipeline', { error, settle: 'throw' }); // sync throw instead of reject
native.assertFaultsFired(); // a fault that never fired tests nothing
native.handles.assertClean(); // no leak, no double release
```

Command-buffer failures go through the same callback as real completions:
`native.complete({ status: 5, errorCode, errorDomain })` posts any
`MTLCommandBufferError` code, and `native.drop()` loses a completion.

`packages/metal/test/fault-injection.test.ts` runs a whole vectorAdd round trip
once, takes every native call it made (`faultPoints(native.faults.calls)`), and
reruns it failing each call in turn with two codes. For every call it checks the
invariants above, and that the injected error is in the thrown error's
`causeChain` (or in a warning's, for a failed release or keep-alive unref). A new
native call on that path gets fault coverage automatically.

## Hardware gating

Tests that need a GPU **skip** when the hardware is missing. They never fail
for that reason and never get mocked into passing:

```ts
import { hasMetal } from '@cuda-typescript/test-kit';
describe.runIf(hasMetal())('metal buffers', () => {
  /* ... */
});
```

`hasCuda()` / `hasMetal()` call the backend's `isAvailable()`, so they use
the same discovery code users run.

To force a backend locally, set `CUDA_TS_BACKEND=cuda|metal`.

## Numerical correctness

GPU results are compared with CPU references from `@cuda-typescript/test-kit`
(WBS 10.4), never with hand-typed literals:

```ts
import {
  assertClose,
  DEFAULT_TOLERANCES,
  randomFloats,
  vectorAdd,
} from '@cuda-typescript/test-kit';

const a = randomFloats({ dtype: 'f32', length: 1024, seed: 1 });
const b = randomFloats({ dtype: 'f32', length: 1024, seed: 2 });
const actual = await runVectorAddOnGpu(a, b); // Float32Array read back from the device
assertClose(actual, vectorAdd(a, b), DEFAULT_TOLERANCES.vectorAdd.f32);
```

| Utility                                      | What it does                                                                                                                                                |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vectorAdd(a, b)`                            | Element-wise sum, correctly rounded to the element dtype                                                                                                    |
| `matmul(a, b, { m, n, k })`                  | Naive row-major `C = A × B`; each dot product accumulated in f64 in order and rounded once                                                                  |
| `randomFloats({ dtype, length, seed, ... })` | Deterministic uniform values in `[min, max]` (default `[-1, 1]`) from `SeededRandom` (xoshiro128\*\*); the same seed gives the same array on every platform |
| `specialFloats(dtype)`                       | NaN, ±0, ±Infinity, subnormals, the smallest normal, 1 + epsilon and the largest finite value                                                               |
| `UlpTolerance(maxUlps)`                      | Accepts values at most `maxUlps` representable values apart (`ulpDistance`)                                                                                 |
| `RelAbsTolerance({ rtol, atol })`            | Accepts `\|actual - expected\| <= atol + rtol * \|expected\|` (NumPy `isclose`; `expected` is the reference)                                                |
| `assertClose(actual, expected, tolerance)`   | Throws `ToleranceError` naming the mismatch count and the first mismatching index with both values and their ulp, absolute and relative errors              |
| `compareClose(...)`                          | The same comparison, returned as a report instead of thrown                                                                                                 |

Rules every tolerance applies before its own bound:

- NaN matches only NaN, so NaNs must appear at the same indices.
- `+0` matches `-0`.
- An infinity matches only the same infinity, never the largest finite value.
- Ulp distance counts representable values on both sides of zero: the smallest
  positive and smallest negative subnormal are 2 ulps apart.

### Default tolerances

`DEFAULT_TOLERANCES` holds the starting points below. WBS 10.9 tunes them
against both backends and records the final values here; change this table and
`packages/test-kit/src/numeric/default-tolerances.ts` together.

| Operation   | f32                      | f64 (CUDA only; Metal has no f64) | Why                                                                                                                                                                                                                   |
| ----------- | ------------------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vectorAdd` | 0 ulps                   | 0 ulps                            | IEEE 754 addition is correctly rounded on both GPUs and in the reference                                                                                                                                              |
| `matmul`    | `rtol 1e-4`, `atol 1e-4` | `rtol 1e-12`, `atol 1e-12`        | The GPU accumulates in the element dtype in its own order; the reference accumulates in f64. Stated for inputs in `[-1, 1]` and `k <= 1024` (a unit test checks f32 accumulation in both orders passes at `k = 1024`) |

Keep inputs free of subnormals unless the test is about them: Metal may flush
subnormals to zero, which is millions of ulps from the reference. The default
`randomFloats` range produces none in practice. Use fixed seeds so a failure
reproduces; if a test derives seeds at run time, put the seed in the assertion
message.

## Hardware matrix

| Backend | Verified on                                                    | CI                                                                                                                                                                                                                                                                                                                                                                                          |
| ------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metal   | Apple M4 Pro, macOS 26.4, Node 26 (W2 hardware run 2026-12-09) | CI builds the addon on macOS runners and runs the Metal tests there. Every GitHub-hosted macOS runner (arm64 and Intel) exposes an `Apple Paravirtual device` that compiles MSL at runtime and runs compute correctly, but lacks `apple6`+/`metal3` and is not real hardware ([probe, 2026-12-09](../research/github-macos-metal.md)). Hardware sign-off needs a self-hosted Mac (WBS 9.3a) |
| CUDA    | not yet (open question Q1)                                     | needs a self-hosted NVIDIA runner (WBS 9.3)                                                                                                                                                                                                                                                                                                                                                 |

Before marking a hardware task `done` in the WBS, record the GPU, OS, driver
and Node version in the PR description.

## Rules

- Write the test before or with the fix; reproduce bugs in a test first.
- No sleeps in tests; wait on events or promises.
- Compare floating-point results within an explicit tolerance against a CPU reference
  (see [default tolerances](#default-tolerances); WBS 10.9 finalizes them).
- A skipped hardware test is not a pass. Hardware tasks need a recorded hardware run.
- Test behavior through public APIs; don't assert on private fields.
- Every error path the code handles has a test, not only the happy path.
