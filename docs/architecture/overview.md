# Architecture overview

Status: proposed (WBS 1.0). Update this file whenever a package boundary or
dependency changes.

## Packages and dependencies

```
                    cuda-typescript            umbrella: re-exports core, registers available backends
                   /       |        \
                  v        v         v
  @cuda-typescript/cuda   @cuda-typescript/metal      backends: implement the core contracts
          |         \          |      \
          v          v         v       v
@cuda-typescript/ -> @cuda-typescript/core            contracts, registry, lifecycle, errors (no native code)
  cuda-bindings       (errors only)
          |                    |
          v                    v
 koffi FFI -> libcuda,   native/ Objective-C++ N-API addon -> Metal.framework, MetalPerformanceShaders
 libnvrtc, libnvJitLink
```

| Package                                        | Layer    | Native code                            | Runs on                                                  |
| ---------------------------------------------- | -------- | -------------------------------------- | -------------------------------------------------------- |
| `@cuda-typescript/core`                        | API      | none                                   | everywhere                                               |
| `@cuda-typescript/cuda-bindings`               | bindings | none at install; koffi FFI at run time | Linux x64/arm64, Windows x64 (NVIDIA driver)             |
| `@cuda-typescript/cuda`                        | backend  | via cuda-bindings                      | same as above                                            |
| `@cuda-typescript/metal`                       | backend  | prebuilt `.node` addon                 | macOS arm64 (Apple Silicon)                              |
| `cuda-typescript`                              | umbrella | none                                   | everywhere (backends report availability)                |
| `@cuda-typescript/test-kit` (private, planned) | test     | none                                   | everywhere: shared backend suite, fakes, hardware gating |

**Rule:** the core package never imports a backend. Backends import core.
`cuda-bindings` also imports core, only for the `GpuError` hierarchy (its
`LibraryNotFoundError` and `CudaError` extend core errors); core never imports it.
User code imports `cuda-typescript`, or core plus one backend for a smaller
install.

## Layers inside a backend (mirrors cuda-python)

1. **Discovery:** find the native library (CUDA: `libcuda.so.1` / `nvcuda.dll`,
   `libnvrtc`; Metal: system framework, always present on macOS).
2. **Bindings:** thin, 1:1, typed wrappers. Every call checks its status and
   raises a typed error. No convenience logic.
3. **Backend:** classes that implement the core contracts using the bindings.

## Runtime flow

```
import { getBackend } from 'cuda-typescript'
        |
BackendRegistry.select()  -- CUDA_TS_BACKEND env | explicit name | priority (cuda > metal)
        |                   each backend's isAvailable() probes lazily; failures are recorded, not thrown
        v
Backend.devices() -> Device -> createStream() / allocate() / compile(Program) -> Kernel
        v
stream.launch(kernel, config, ...args)  ->  await stream.synchronize()
```

## Cross-cutting design rules

| Concern            | Rule                                                                                                                                                                                                                                                                                                                                                             | ADR / doc                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Resource lifecycle | Every native handle is owned by a `NativeResource` subclass: `dispose()` / `[Symbol.dispose]`, so `using` works; a `FinalizationRegistry` safety net warns about leaks. A leak is preferred to a use-after-free.                                                                                                                                                 | [backend contract](backend-contract.md)              |
| Errors             | `GpuError` hierarchy carries the backend's real code, unchanged: for CUDA, `code` is the numeric `CUresult` and `resultName` its name (`CudaError`); for Metal, the `NSError` domain/code. Never swallowed. `dispose` never throws.                                                                                                                              | [backend contract](backend-contract.md)              |
| Async              | Anything that waits on the GPU returns a `Promise` and never blocks the event loop (CUDA: pinned staging + event-based completion, mechanism decided by spike S1, [ADR 0009](../adr/0009-cuda-completion-via-host-callbacks.md), proposed; Metal: completion handlers). Waits take `AbortSignal`/timeout; a failed device rejects all waits (`DeviceLostError`). | [ADR 0008](../adr/0008-async-gpu-synchronization.md) |
| Kernels            | One source per backend dialect in the MVP; a portable kernel language is a later research item.                                                                                                                                                                                                                                                                  | [ADR 0006](../adr/0006-kernel-source-per-backend.md) |
| Capabilities       | Backend-specific features are checked with `device.capabilities`, never by sniffing the backend name.                                                                                                                                                                                                                                                            | [backend contract](backend-contract.md)              |
