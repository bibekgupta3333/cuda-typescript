# Apple Metal and Metal Performance Shaders (MPS)

Researched: 2026-12-09 on an Apple M4 Pro (16 GPU cores, Metal 4), macOS with
Command Line Tools only (no full Xcode).

## Concept mapping

| Need                      | CUDA                          | Metal / MPS                                                 |
| ------------------------- | ----------------------------- | ----------------------------------------------------------- |
| Device                    | `CUdevice` + context          | `id<MTLDevice>` (`MTLCreateSystemDefaultDevice`)            |
| Work queue                | `CUstream`                    | `id<MTLCommandQueue>` + command buffers                     |
| Memory                    | `cuMemAlloc` (device memory)  | `id<MTLBuffer>`, `storageModeShared` (unified memory)       |
| Runtime kernel compile    | NVRTC (CUDA C++ to PTX/CUBIN) | `newLibraryWithSource` (Metal Shading Language)             |
| Kernel handle             | `CUfunction`                  | `id<MTLComputePipelineState>`                               |
| Launch                    | `cuLaunchKernel(grid, block)` | `dispatchThreadgroups(threadgroups, threadsPerThreadgroup)` |
| Kernel arguments          | `void**` array                | `setBuffer` / `setBytes` by index                           |
| Shared memory             | dynamic shared bytes          | `setThreadgroupMemoryLength`                                |
| Synchronization           | `cuStreamSynchronize`         | `waitUntilCompleted` / `addCompletedHandler`                |
| Events                    | `CUevent`                     | `MTLSharedEvent` + signal value                             |
| BLAS, convolution, graphs | cuBLAS, cuDNN, CUDA graphs    | MPS kernels, MPSGraph, indirect command buffers             |

## Semantic differences the API must handle

1. **Memory model:** Apple Silicon has unified memory, so a shared `MTLBuffer` can be
   read and written from the CPU with no copy. CUDA device memory needs explicit
   copies. The core API exposes `Buffer.write`/`read` (copies on CUDA, `memcpy`
   into shared storage on Metal) and an optional zero-copy `map()` only where
   the backend supports it.
2. **Kernel language:** MSL and CUDA C++ look alike (C++14-based), but kernels can't
   be shared as-is. MVP: one source per backend ([ADR 0006](../adr/0006-kernel-source-per-backend.md)).
3. **Argument binding:** Metal binds by `[[buffer(n)]]` index; CUDA passes a
   pointer array. Both map to "positional arguments", so `launch(..., a, b, c, n)`
   works for both.
4. **Missing in Metal:** CUDA IPC, NVML-style management, nvJitLink LTO,
   cooperative launch semantics. These stay CUDA-only ([backend contract, capabilities](../architecture/backend-contract.md)).

## Feasibility probes (run 2026-12-09)

| Probe                                                                       | Result                                                  |
| --------------------------------------------------------------------------- | ------------------------------------------------------- |
| Swift: `MTLCreateSystemDefaultDevice`, `MPSSupportsMTLDevice`               | `Apple M4 Pro`, unified memory true, MPS supported true |
| Swift: runtime MSL compile + vectorAdd 1M floats, shared buffers            | Correct results; `maxTotalThreadsPerThreadgroup` = 1024 |
| `xcrun metal` (offline compiler)                                            | **Not available** with Command Line Tools only          |
| Node 26 + node-gyp 13 + node-addon-api 8: Objective-C++ addon calling Metal | Builds and returns `Apple M4 Pro`                       |
| Node 26 + koffi 3.5: FFI call into a system dylib                           | Works (stands in for `libcuda`)                         |

**Result:** compile MSL at runtime (`newLibraryWithSource`), like NVRTC. Don't
require full Xcode or offline `.metallib` builds for the MVP.

## Calling Metal from Node

Metal is an Objective-C API, so an FFI over a flat C ABI (the CUDA approach) doesn't
fit well. Options considered in [ADR 0004](../adr/0004-native-addon-for-metal.md):

- **Objective-C++ N-API addon (chosen):** standard, safe with ARC, N-API is
  ABI-stable across Node versions, so one prebuilt per arch works for all of them.
- koffi + `objc_msgSend`: no compile step, but fragile and unsafe.
- WebGPU (Dawn) over Metal: portable, but it's not MPS and has no MPS kernels.
  Kept as a possible future backend.

## CI caveat

GitHub-hosted macOS runners are VMs with limited Metal support. Treat Metal GPU
tests as needing a real Apple Silicon host until verified otherwise ([testing guide](../guides/testing.md)).
