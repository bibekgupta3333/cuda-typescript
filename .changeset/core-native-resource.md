---
'@cuda-typescript/core': minor
---

Harden `NativeResource` (WBS 2.2): a resource garbage-collected without `dispose()` now emits a `GpuResourceWarning` (`GPU_RESOURCE_LEAKED`) and is never freed by the finalizer. A failed release is emitted as a `GpuResourceWarning` (`GPU_RESOURCE_RELEASE_FAILED`) that keeps the native error as `cause`, instead of a plain string warning. New export: `GpuResourceWarning` and `GpuResourceWarningCode`. `dispose()` no longer throws when the release fails with a value that can't be converted to a string (a null-prototype object, or one whose `toString` throws).
