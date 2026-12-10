---
'@cuda-typescript/cuda-bindings': minor
---

Add the Driver API binding interface (WBS 3.2a): `CudaDriverApi` (init, version, device, primary context, memory including `cuMemFreeAsync` and pinned host memory, async copies, modules, launch, streams, events, host functions), the koffi declaration table `DRIVER_DECLARATIONS`, `DRIVER_FLAGS`, the single `check()` that throws `CudaError`, and `loadCudaDriver()`, which loads `libcuda` with koffi 3.5.0 at run time. Not yet verified on an NVIDIA GPU (WBS 3.2b).
