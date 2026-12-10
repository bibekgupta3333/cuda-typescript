# @cuda-typescript/cuda-bindings

Low-level, close-to-C bindings for the CUDA Driver API and NVRTC, and runtime discovery of the NVIDIA libraries (the equivalent of `cuda.pathfinder` + `cuda.bindings`).

Status: pathfinder done (WBS 3.1). See [the WBS](../../docs/plan/wbs.md) for the plan and [the docs index](../../docs/README.md).

## Pathfinder (WBS 3.1)

`Pathfinder` finds and loads `libcuda` / `nvcuda.dll`, `libnvrtc` and `libnvJitLink`
at run time. Nothing is linked at build time and the CUDA Toolkit isn't needed at
install ([ADR 0003](../../docs/adr/0003-ffi-for-cuda.md)).

```ts
import koffi from 'koffi';
import { Pathfinder } from '@cuda-typescript/cuda-bindings';

const { handle, path, via } = new Pathfinder().load('nvrtc', (file) => koffi.load(file));
```

- Candidate generation (`libraryCandidates`) is a pure function of platform, architecture,
  environment variables and `site-packages` directories, so the search order is tested for
  Linux, Windows and macOS on any host.
- File-system access goes through an injected `FileSystemProbe` (`isFile`, `listDirectory`);
  `NodeFileSystemProbe` is the `node:fs` implementation.
- If nothing loads, `load` throws `LibraryNotFoundError` (a `BackendUnavailableError`) whose
  message lists every candidate tried, in order, with why it was rejected (`not found` or
  `load failed: <loader message>`).
- Never unload a returned handle: other code may still call into the library
  (cuda-python issue #1011).

### Search order

The order follows NVIDIA cuda-python at commit `c38bf5e`
(`cuda_pathfinder/cuda/pathfinder/_dynamic_libs/load_nvidia_dynamic_lib.py` and
`descriptor_catalog.py`). An explicit `overrides[library]` option is always tried first
(an absolute path must exist; a bare name goes to the OS loader).

| Step              | Driver (`cuda`)                                                                               | Toolkit (`nvrtc`, `nvJitLink`)                                                     |
| ----------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `site-packages`   | -                                                                                             | pip wheels: `nvidia/cu13/lib`, `nvidia/cuda_nvrtc/lib`, `nvidia/nvjitlink/lib`     |
| `conda`           | -                                                                                             | `$CONDA_PREFIX/{lib64,lib}`; Windows `%CONDA_PREFIX%\Library\bin[\x64]`            |
| `LD_LIBRARY_PATH` | Linux: each absolute entry                                                                    | Linux: each absolute entry                                                         |
| `system-loader`   | `dlopen("libcuda.so.1")` / `LoadLibraryExW("nvcuda.dll")`                                     | the bare sonames / DLL names, newest CUDA major first                              |
| `CUDA_PATH`       | -                                                                                             | `$CUDA_PATH`, or else `$CUDA_HOME`, then `lib64`, `lib` (Windows `bin\x64`, `bin`) |
| `system-dir`      | `/usr/lib/wsl/lib`, `/usr/lib/<multiarch>`, `/usr/lib64`, `/usr/lib`; `%SystemRoot%\System32` | Linux: `/usr/local/cuda/{lib64,lib}`                                               |

- File names, newest first: `libcuda.so.1`, `nvcuda.dll`; `libnvrtc.so.13`, `libnvrtc.so.12`,
  `nvrtc64_130_0.dll`, `nvrtc64_120_0.dll`; `libnvJitLink.so.13`, `libnvJitLink.so.12`,
  `nvJitLink_130_0.dll`, `nvJitLink_120_0.dll`.
- `site-packages` directories come from the `sitePackages` option, then `$VIRTUAL_ENV`,
  `$CONDA_PREFIX` and the user site (`~/.local/lib/python3.*`, `%APPDATA%\Python\Python3*`),
  newest Python first. The user site is skipped when `$VIRTUAL_ENV` is set, as Python does
  by default (`site.ENABLE_USER_SITE`). Wheel layouts are the outer loop: the CUDA 13 layout
  is searched in every `site-packages` before the CUDA 12 layout. Windows on Arm uses the
  `arm64` wheel and toolkit layouts only.
- Supported targets are 64-bit Linux and Windows (`x64`, `arm64`). Elsewhere, including
  macOS, only an override is tried.
- Relative and empty directories are skipped, so no explicit file candidate depends on the
  working directory. The `system-loader` step hands a bare name to the OS loader, which uses
  its own search order; on Windows that can include the application and current
  directories. Windows environment names and paths are compared case-insensitively.

Differences from cuda-python:

- No "already loaded" check and no CTK-root canary subprocess.
- `LD_LIBRARY_PATH` entries and the fixed system directories are listed explicitly, so the
  error shows where we looked even when the OS loader's own search is opaque. `dlopen` reads
  `LD_LIBRARY_PATH` once at process start, so setting `process.env.LD_LIBRARY_PATH` later
  only affects the explicit `LD_LIBRARY_PATH` candidates.
- A file that exists but fails to load is recorded and the search continues; cuda-python
  raises at once. The final error still lists every loader message.
- The opener is a plain `koffi.load`. cuda-python's opener also passes
  `add_dll_directory` / `LOAD_LIBRARY_SEARCH_*` flags on Windows and preloads
  `libnvrtc-builtins` next to `libnvrtc` on Linux; neither is ported yet (WBS 3.3).
