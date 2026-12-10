# @cuda-typescript/core

Backend contracts and the public, backend-agnostic API. Backends implement these contracts.

Status: in progress. Available now: the error model (`GpuError` and its subclasses, WBS 2.3). See [the WBS](../../docs/plan/wbs.md) for the plan and [the docs index](../../docs/README.md).

## Errors

Every GPU or backend failure throws a `GpuError` subclass that keeps the native
status `code`, the failing `api` and the original `cause`. Argument errors stay
standard (`RangeError`, `TypeError`), and aborted waits reject with the standard
`DOMException` named `AbortError`.
