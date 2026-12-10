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

## Hardware matrix

| Backend | Verified on                                                 | CI                                                                                                                                                                                                                                                                                                                     |
| ------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metal   | Apple M4 Pro, macOS, Node 26 (feasibility probe 2026-12-09) | Every GitHub-hosted macOS runner (arm64 and Intel) exposes an `Apple Paravirtual device` that compiles MSL at runtime and runs compute correctly, but lacks `apple6`+/`metal3` and is not real hardware ([probe, 2026-12-09](../research/github-macos-metal.md)). Hardware sign-off needs a self-hosted Mac (WBS 9.3a) |
| CUDA    | not yet (open question Q1)                                  | needs a self-hosted NVIDIA runner (WBS 9.3)                                                                                                                                                                                                                                                                            |

Before marking a hardware task `done` in the WBS, record the GPU, OS, driver
and Node version in the PR description.

## Rules

- Write the test before or with the fix; reproduce bugs in a test first.
- No sleeps in tests; wait on events or promises.
- Compare floating-point results within an explicit tolerance against a CPU reference
  (tolerances per dtype/operation are documented here once WBS 10.9 lands).
- A skipped hardware test is not a pass. Hardware tasks need a recorded hardware run.
- Test behavior through public APIs; don't assert on private fields.
- Every error path the code handles has a test, not only the happy path.
