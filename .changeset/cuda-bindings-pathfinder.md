---
'@cuda-typescript/cuda-bindings': minor
---

Add the pathfinder (WBS 3.1): `Pathfinder` locates and loads `libcuda` / `nvcuda.dll`, `libnvrtc` and `libnvJitLink` in the cuda-python search order (pip wheels, conda, `LD_LIBRARY_PATH`, the OS loader, `CUDA_PATH`/`CUDA_HOME`, system directories). Candidate generation is pure (`libraryCandidates`), file-system access is injected (`FileSystemProbe`), and `LibraryNotFoundError` lists every location tried.
