# Landscape: GPU compute from JavaScript/TypeScript

Researched: 2026-12-09. Sources: npm registry, GitHub API, web search.

## Summary

NVIDIA ships no official JavaScript/TypeScript equivalent of `cuda-python`.
Community projects exist, but each covers only part of what cuda-python
does. None offers a single typed API across NVIDIA and Apple GPUs.

## CUDA from Node.js

| Project                                                              | Approach                              | State (2026-12)                                                       | Notes                                                                      |
| -------------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `@rapidsai/cuda` ([rapidsai/node](https://github.com/rapidsai/node)) | C++ N-API addon, Driver + Runtime API | Last npm release 22.12.1 (2023); repo gets small fixes (last 2026-09) | Linux/WSL2 only. Exists mainly to support cuDF/cuGraph in Node.            |
| [`@node-3d/cuda`](https://github.com/node-3d/cuda)                   | C++ N-API addon, prebuilt binaries    | Active, v1.1.1 (2026-10), 2 stars                                     | Covers only the Driver API pieces Node3D's examples need. Throws on macOS. |
| [`cuda.js`](https://github.com/sammwyy/cuda.js)                      | Modeled on PyCUDA, NVRTC, `GpuArray`  | v0.1.0 (2025-08), 8 stars                                             | Small hobby project; needs nvcc and node-gyp to install.                   |
| [`cuda`](https://github.com/kashif/node-cuda)                        | Original Node CUDA addon              | Dead (last commit 2015)                                               | Historical only.                                                           |
| `cuda-node-js`, `cuda-ts`, `node-cuda-raub`                          | Small wrappers                        | Stale since 2022-2023                                                 |                                                                            |
| [grCUDA](https://github.com/NVIDIA/grcuda)                           | NVIDIA Labs, GraalVM polyglot         | Inactive since 2023                                                   | Runs on GraalVM, not Node.                                                 |

## Related, but not CUDA

| Project                                                 | Notes                                                                                   |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [gpu.js](https://github.com/gpujs/gpu.js) (15.5k stars) | Turns JS functions into WebGL/GLSL shaders. No CUDA C++ kernels, streams or toolchain.  |
| [`webgpu`](https://www.npmjs.com/package/webgpu) (Dawn) | WebGPU compute shaders (WGSL) in Node, on any vendor. Possible future portable backend. |
| TensorFlow.js `tfjs-node-gpu`                           | CUDA only, through libtensorflow; a tensor library, not a CUDA SDK.                     |

## What's missing (what this project fills)

1. **Runtime library discovery**: finding `libcuda`, NVRTC and nvJitLink at
   runtime instead of build time, like `cuda.pathfinder`.
2. **Complete, generated bindings** instead of hand-written subsets, like
   `cuda.bindings`.
3. **A typed, idiomatic high-level API** like `cuda.core`, with explicit
   resource lifecycle.
4. **One API for NVIDIA (CUDA) and Apple (Metal/MPS)**: no existing project
   offers this.

## npm names (checked 2026-12-09)

Unclaimed: `cuda-typescript`, `cuda-javascript`, `cuda-core`, `cuda-bindings`.
Taken: `cuda`, `cuda.js`, `cuda-ts`. Whether the `@cuda-typescript` npm org
is free has not been checked (see open questions in the [WBS](../plan/wbs.md)).
