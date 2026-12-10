# Reference analysis: NVIDIA/cuda-python

Analyzed: 2026-12-09, commit `c38bf5e`, local clone at `../cuda-python`
(shallow). Start reading at `AGENTS.md` and `cuda_core/AGENTS.md`.

## Layers

```
cuda.core        Pythonic API: Device, Stream, Program, Linker, launch, memory resources, graphs
   |
cuda.bindings    1:1 wrappers for the C APIs (Driver, Runtime, NVRTC, nvJitLink, NVVM, nvFatbin, cuFile, NVML)
   |
cuda.pathfinder  locates and dlopens NVIDIA shared libraries at runtime
```

`cuda_python/` is a metapackage. All subpackages are versioned separately
(setuptools-scm tags per package).

## How the bindings work

- Nearly all of the code is Cython **generated** in another NVIDIA repo and synced
  in. Files carry a "do not modify" seal with a content hash.
- Each library has three layers:
  - `_internal/<lib>_linux.pyx` / `_windows.pyx` loads the library through
    pathfinder (`load_nvidia_dynamic_lib("nvJitLink")`) and resolves every
    function with `dlsym` / `GetProcAddress` into a slot table. Nothing is
    linked at build time.
  - `cy<lib>.pyx` holds C-level functions that forward to the slots.
  - `<lib>.pyx` is the Python layer: it converts arguments and returns
    `(err, result)` tuples.
- Two source trees, `cuda_bindings_13/` (current) and `cuda_bindings_12/` (12.9
  maintenance), are kept in sync by policy.

**What we take from it:** load the libraries at runtime and resolve functions
by name. In Node, [koffi](https://koffi.dev) does this with no compile step
([ADR 0003](../adr/0003-ffi-for-cuda.md)). Eventually generate the bindings
from the headers ([WBS 8.0](../plan/wbs.md)).

## How `cuda.core` is used

From `samples/cuda_core/vectorAdd`:

```python
dev = Device(0); dev.set_current(); stream = dev.create_stream()
prog = Program(src, code_type="c++", options=ProgramOptions(std="c++17", arch=f"sm_{dev.arch}"))
mod = prog.compile("cubin", name_expressions=("vectorAdd<float>",))
kernel = mod.get_kernel("vectorAdd<float>")
buf = dev.allocate(nbytes, stream=stream)
launch(stream, LaunchConfig(grid=blocks, block=256), kernel, a_ptr, b_ptr, buf, n)
stream.sync()
```

Our `core` API keeps this shape: the device is the factory for streams and
buffers, and a `Program` compiles to a `Kernel` ([backend contract](../architecture/backend-contract.md)).

## Rules worth adopting (from `cuda_core/AGENTS.md`)

- Raise every driver error with its real code; never replace it with a
  generic error.
- A failed create call creates nothing. Restore the current context after
  every call.
- After a successful mutation, record what keeps memory safe before raising a
  later error. **A leak is preferred to a use-after-free.**
- Destructors and callbacks never raise; they report through warnings.
- Do not block the interpreter during driver calls (the GIL there; the event
  loop for us).
- Tests that need hardware skip when it isn't present.
- Public behavior changes come with matching updates to tests, docs and samples.

## Not adopting (for now)

- Cython/C++ build complexity: koffi plus a small Objective-C++ addon is enough.
- Two bindings trees for two CUDA majors: we target CUDA 12.x/13.x through
  runtime feature checks (`cuDriverGetVersion`) in one tree, until that stops
  working.
