---
'@cuda-typescript/cuda-bindings': minor
---

Add the NVRTC bindings without the hardware part (WBS 3.3): the `NvrtcApi` interface, the koffi table `NVRTC_DECLARATIONS` (with `nvrtcCompileProgram` bound through koffi async so compiles never block the JS thread), the single `checkNvrtc()` that throws `NvrtcError`, `loadNvrtc()`, the pure `selectCompileTarget()` (CUBIN for a supported `sm_XX`, else PTX for the newest supported arch at or below the device flagged for an off-thread JIT, else `CompileError` naming the arch), and `NvrtcCompiler`, which turns `NVRTC_ERROR_COMPILATION` and `NVRTC_ERROR_INVALID_OPTION` into a core `CompileError` carrying the program log; other NVRTC failures stay `NvrtcError` (which now has an optional `log`). Not yet verified against a real `libnvrtc`.
