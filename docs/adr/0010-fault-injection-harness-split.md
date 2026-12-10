# 0010. Fault injection: a generic plan in test-kit, each fake beside its backend

- Status: Accepted
- Date: 2026-12-10

## Context

The Definition of Done asks for a test of every native failure each backend method
handles (WBS 10.5a for Metal, 10.5b for CUDA), and the WBS places the harnesses in
`packages/test-kit`. A fake of the Metal addon must implement `MetalNative`, which
lives in `@cuda-typescript/metal`; the CUDA fake must implement the Driver API
interface in `@cuda-typescript/cuda-bindings`. If test-kit imported those packages,
and their tests imported test-kit, the workspace would have a dependency cycle like
the dev-only one core already has (see `MEMORY.md`), once per backend.

What the two harnesses share is not the fake itself but the bookkeeping: which call
fails, with what, how often, and whether the planned fault fired at all.

## Decision

- `packages/test-kit` holds the backend-neutral machinery: `FaultPlan<Api, Fault>`
  (rules by method, skip count, repeat count and argument predicate; a call log;
  `points()` to enumerate every call a scenario makes; `assertAllFired()`), and
  `causeChain()` to check that an injected native error is kept as a cause. It
  depends only on core and imports no backend; `Api` is a type parameter.
- Each backend keeps its fake in its own `test/support/`: `FakeMetalNative` in
  `packages/metal`, the CUDA fake bindings in `packages/cuda` or
  `packages/cuda-bindings` (WBS 10.5b). The fake implements the backend's native
  interface, owns a `FaultPlan`, and decides how a fault surfaces (Metal: a thrown or
  rejected addon-shaped error; CUDA: a returned `CUresult`).
- Backend packages depend on test-kit as a `devDependency` only.

## Consequences

- No new dependency cycle: test-kit never sees a backend package.
- Every backend fault test uses the same plan semantics, and a sweep ("fail each
  call of this scenario in turn, then check for leaks") is a few lines per backend.
- The fakes are not shared through test-kit, so the shared backend suite (WBS 2.6)
  reaches them through each backend's test setup, not through a test-kit import.
