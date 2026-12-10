---
'@cuda-typescript/core': minor
---

Add the error model (WBS 2.3): `GpuError` keeps the native code, API name and `cause`; subclasses `BackendUnavailableError`, `CompileError`, `LaunchError`, `DisposedError`, `UnsupportedKernelLanguageError`, `DeviceLostError` and `TimeoutError`.
