---
'@cuda-typescript/cuda-bindings': minor
---

Add the `CUresult` and `nvrtcResult` tables (WBS 3.4), generated from NVIDIA cuda-python c38bf5e (CUDA 13.5), and `CudaError` / `NvrtcError`, which keep the numeric result, its enumerator name, the failing API and the `cause`.
