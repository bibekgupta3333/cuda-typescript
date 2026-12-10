# 0010. Fault-injection harness: generic plan in test-kit, backend fakes with their bindings

- Status: Accepted
- Date: 2026-12-10

## Context

WBS 10.5a and 10.5b need fakes of each backend's native layer that can fail any
call with any native status code, so error paths and rollback are tested in every
PR without a GPU. The WBS places both harnesses in `packages/test-kit`.

A CUDA fake must implement `CudaDriverApi` and use `CU_RESULT`, `check()` and the
handle types from `@cuda-typescript/cuda-bindings`; a Metal fake needs the Metal
native interface from `@cuda-typescript/metal`. If the test-kit imported them:

- `cuda-bindings` and `metal` tests use the test-kit (as a `devDependency`), so the
  test-kit depending on them is a workspace cycle;
- the test-kit (later the shared backend suite, WBS 2.6) would depend on the very
  backends it tests, and on Linux CI it would pull in the Metal package.

Core already has one dev-only cycle with the test-kit (MEMORY.md); we don't want more.

## Decision

Split the harness by what it knows:

1. **Generic machinery lives in `packages/test-kit/src/fault/`** and knows no
   backend: `FaultPlan<Api>` (fail call N of an API, or every call, with a code;
   records the call log; reports planned faults that never fired), `HandleLedger`
   (handles handed out, reference counts, double releases, `assertClean()`),
   `HandleLeakError`, and the helpers `faultCases` and `faultPoints`. Codes are plain
   integers; the success code is a constructor option (0 by default, which is
   `CUDA_SUCCESS` and `NVRTC_SUCCESS`).
2. **Backend fakes live with the interface they implement**, in that package's
   `test/support/`: `FakeCudaDriver` in `packages/cuda-bindings/test/support/`,
   the Metal fake (10.5a) in `packages/metal/test/support/`. They use the test-kit
   through a `devDependency`, as every test does.
3. **Other packages reach a fake through a workspace-only test export**:
   `@cuda-typescript/cuda-bindings/testing` maps only the `@cuda-typescript/source`
   condition to `./test/support/index.ts`. `publishConfig.exports` repeats `exports`
   without that subpath, so pnpm packs a manifest that doesn't list it (the packaging
   tests, WBS 10.11, would otherwise fail on an entry point that can't resolve), and
   `test/` isn't in `files`. A unit test keeps the two maps in step. `CudaBackend`
   tests (WBS 3.5+) import the fake from there.

The dependency graph stays acyclic: test-kit → core; cuda-bindings (dev) → test-kit;
cuda (dev, through the test export) → cuda-bindings → test-kit.

## Consequences

- A new Driver API binding must be added to `FakeCudaDriver` (the compiler enforces
  `implements CudaDriverApi`) and to the per-call fault matrix (a `satisfies Record`
  table), so it can't skip fault injection.
- NVRTC (WBS 3.3) adopts the same plan with `FaultPlan<keyof NvrtcApi>` in its fake;
  nothing in the test-kit changes. Async NVRTC calls route their status through
  `FaultPlan.call` before settling.
- 10.5a follows the same split for Metal.
- The WBS rows 10.5a/10.5b keep `packages/test-kit` as their home for the generic
  part and name the backend package for the fake.
- The published `@cuda-typescript/cuda-bindings` has no `./testing` subpath; importing
  it from npm fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`, which is intended.
- `exports` is written twice in `cuda-bindings/package.json`. WBS 10.17 (strip the
  source condition from published manifests) should fold this into whatever mechanism
  it picks.
