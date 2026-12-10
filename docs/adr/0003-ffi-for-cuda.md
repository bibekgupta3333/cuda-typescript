# 0003. CUDA through koffi FFI with runtime library loading

- Status: Accepted
- See also: [ADR 0009](0009-cuda-completion-via-host-callbacks.md) (proposed) would partially supersede this ADR (the CUDA blocking-call mechanism).
- Date: 2026-12-09

## Context

The CUDA Driver API and NVRTC are plain C ABIs. cuda-python loads them at
runtime and resolves symbols by name, so nothing is linked at build time. A C++
addon would need the CUDA toolkit and a compiler at build time, and prebuilds
for every OS/arch/CUDA combination.

## Decision

`@cuda-typescript/cuda-bindings` uses [koffi](https://koffi.dev) (3.x) to load
`libcuda.so.1` / `nvcuda.dll` and `libnvrtc` at runtime and declare typed
functions. Blocking calls (synchronize, large copies) use koffi's async calls
so they run on a worker thread ([ADR 0008](0008-async-gpu-synchronization.md)).

Probe: koffi 3.5.0 loads and calls into a system library on Node 26
(see `docs/research/apple-metal-mps.md`, feasibility probes).

## Consequences

- Installing needs only the NVIDIA driver (plus NVRTC to compile kernels at runtime);
  no CUDA toolkit or compiler.
- Each call costs some FFI overhead. That's fine at the granularity of launches and
  copies, but we must not do per-element FFI calls.
- Bindings start hand-written (WBS 3.2) and move to generated (WBS 8.0).
