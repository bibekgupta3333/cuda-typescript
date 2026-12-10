---
'@cuda-typescript/core': minor
---

Add `BackendRegistry` (WBS 2.5): register backends with a priority, force one with the `CUDA_TS_BACKEND` environment variable (read from an injected `EnvironmentSource`, `process.env` by default), probe `isAvailable()` lazily and once, and reject with a `BackendUnavailableError` whose `reasons` explain each backend when nothing is usable. A throwing `isAvailable()` is recorded as a reason. The experimental `Backend.name` is now a `string` (the registry key), so fakes and third-party backends can use their own names; `BackendName` still lists the shipped ones.
