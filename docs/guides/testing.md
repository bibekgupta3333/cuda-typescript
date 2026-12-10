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

`pnpm test:packaging` (WBS 10.11, script `scripts/test-packaging.ts`) checks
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

Install scripts are skipped (`--ignore-scripts`): importing a package must never
need a native addon or a GPU, so backends load native code lazily (`isAvailable()`),
not at import time. Building and loading the Metal addon from a tarball is
covered by its prebuild task (WBS 4.7).

CI runs this in the `packaging` job on Linux, macOS and Windows with Node 24 and
26, on every PR. Set `CUDA_TS_KEEP_PACKAGING_DIR=1` to keep the temporary
directory for debugging.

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
