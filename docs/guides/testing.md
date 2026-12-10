# Testing

The plan of record for testing (Definition of Done, test levels, coverage
targets, test tasks 10.x) is in the [WBS](../plan/wbs.md#testing-strategy).
This guide covers how to run and write tests.

## Test levels

| Level                | Where                                          | Needs hardware    | Runs in CI                        |
| -------------------- | ---------------------------------------------- | ----------------- | --------------------------------- |
| Unit                 | `packages/*/test/*.test.ts`                    | no                | yes                               |
| Shared backend suite | `packages/test-kit` (WBS 2.6), run per backend | yes (per backend) | skipped without a GPU             |
| Examples             | `examples/*`                                   | yes               | no (manual / self-hosted runners) |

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
CUDA_TS_HARDWARE_COVERAGE=1 pnpm test:coverage
```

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
  (tolerances per dtype/operation are documented here once WBS 10.9 lands).
- A skipped hardware test is not a pass. Hardware tasks need a recorded hardware run.
- Test behavior through public APIs; don't assert on private fields.
- Every error path the code handles has a test, not only the happy path.
