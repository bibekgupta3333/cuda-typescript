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

The HTML coverage report is written to `coverage/index.html`.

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
PowerShell.

Keep logic out of `*.native.ts`. Everything else talks to the adapters through an
injected interface, so fakes can test it in every PR. See the
[WBS hardware adapter convention](../plan/wbs.md#coverage-targets).

## Fault injection

Backends receive their native layer (CUDA bindings, Metal addon) through an
interface. Tests replace it with the fakes from `packages/test-kit` (WBS 10.5)
to make any call fail with any native code, then assert:

- the right `GpuError` subclass, code and API name are thrown;
- nothing half-created is returned and nothing created earlier leaks (rollback);
- `dispose()` still never throws.

This is how CUDA backend logic is tested on machines without an NVIDIA GPU.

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

| Backend | Verified on                                                 | CI                                                                                                  |
| ------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Metal   | Apple M4 Pro, macOS, Node 26 (feasibility probe 2026-12-09) | GitHub macOS runners are VMs with limited Metal support; verify, or use a self-hosted Mac (WBS 9.3) |
| CUDA    | not yet (open question Q1)                                  | needs a self-hosted NVIDIA runner (WBS 9.3)                                                         |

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
