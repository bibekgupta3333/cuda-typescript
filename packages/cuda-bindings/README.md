# @cuda-typescript/cuda-bindings

Low-level, close-to-C bindings for the CUDA Driver API and NVRTC, and runtime discovery of the NVIDIA libraries (the equivalent of `cuda.pathfinder` + `cuda.bindings`).

Status: pathfinder (WBS 3.1), result-code tables (WBS 3.4) and the Driver API binding interface (WBS 3.2a) done; hardware verification of the Driver API (WBS 3.2b) is pending. See [the WBS](../../docs/plan/wbs.md) for the plan and [the docs index](../../docs/README.md).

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

## Result codes and errors (WBS 3.4)

- `CU_RESULT` and `NVRTC_RESULT` are frozen `ResultCodeTable`s: `byCode(code)`,
  `codeOf(name)`, `describe(code)`. They are the single source for code-to-name lookups.
- The lists live in `src/errors/*.generated.ts`. Don't edit them; regenerate with
  `node scripts/generate-cuda-result-tables.ts <cuda-python clone>` and `pnpm format`.
  The source is NVIDIA cuda-python commit `c38bf5e` (CUDA 13.5):
  `cuda_bindings_13/cuda/bindings/_v2/driver.pyx` and `_v2/nvrtc.pyx` (the error factories
  give the numeric codes, the `Result` enums give names and descriptions). The generator
  fails unless the result equals the public `CUresult` / `nvrtcResult` enums in
  `driver.pyx` / `nvrtc.pyx`. WBS 8.1/8.2 replace this with generation from `cuda.h` and
  `nvrtc.h`.
- `test/__snapshots__/result-tables.test.ts.snap` pins the full code-to-name list in CI. Regenerating with a different source fails that test until the snapshot is reviewed and updated (`pnpm vitest run -u`).
- cuda-python carries no NVRTC descriptions, so NVRTC entries have an empty `description`.
- `CudaError` and `NvrtcError` extend core's `GpuError`, built from their table by `ResultCodeTable.errorArgs`. `code` is the numeric result,
  unchanged; `resultName` is the enumerator name (`undefined` for a code newer than the table,
  which the message calls "unrecognized"); `api` is the failing function; `cause` is kept.
  Mapping codes to other error types (`DeviceLostError`, `CompileError`) belongs to the backend.

## Driver API bindings (WBS 3.2a)

```ts
import { check, DRIVER_FLAGS, loadCudaDriver, type Out } from '@cuda-typescript/cuda-bindings';

const { handle: cu } = loadCudaDriver(); // throws LibraryNotFoundError without a driver
check(cu.cuInit(0), 'cuInit');
const version: Out<number> = [null]; // koffi writes into index 0
check(cu.cuDriverGetVersion(version), 'cuDriverGetVersion');
```

- `CudaDriverApi` is the subset the backend needs, 1:1 with the C functions: init, version,
  device queries, primary context, `cuCtxSetCurrent`/`cuCtxGetCurrent`, memory (including
  `cuMemAllocAsync`/`cuMemFreeAsync` and pinned `cuMemHostAlloc`), async copies, modules,
  `cuLaunchKernel`, streams (`cuStreamWaitEvent`), events (record, query, synchronize) and
  `cuLaunchHostFunc`. Methods return the raw `CUresult`; output parameters are one-element
  arrays (`Out<T>`): pass `[null]`, because koffi writes only into an existing slot (`[]` stays
  empty). Handles are `bigint` addresses at run time (koffi 3.5), branded by kind in the types,
  and NULL is `null`.
- `check(result, api)` is the only status check: it returns on `CUDA_SUCCESS` and otherwise
  throws `CudaError` with the code unchanged. Query calls branch on `CUDA_ERROR_NOT_READY`
  first.
- `DRIVER_DECLARATIONS` is the koffi declaration table (method → C signature with the exported
  symbol, such as `cuMemAlloc_v2`, plus a `mayBlock` flag). `mayBlock` marks calls that can
  wait for GPU work or run long host work: `cuEventSynchronize` (always waits; worker only),
  `cuMemFree`, `cuMemFreeHost`, `cuModuleLoadData` (PTX JIT) and `cuDevicePrimaryCtxReset`. On a
  JS thread they are allowed only when the wait is known to be bounded
  ([ADR 0009](../../docs/adr/0009-cuda-completion-via-host-callbacks.md)).
  `DRIVER_TYPES` declares the handle and alias types; `DRIVER_FLAGS` holds the event, stream
  and host-allocation flags.
- Async copies accept only `HostPointer` (memory from `cuMemHostAlloc`), so pageable JS memory
  can't reach them (ADR 0009).
- `src/driver/driver.native.ts` (`loadCudaDriver`) is the only code that loads `libcuda`. It is
  excluded from the PR coverage gate (WBS 10.15) and requires koffi lazily, so importing the
  package never loads native code.
- Tests check that the table has exactly one entry per interface method with matching arity
  (through `test/fake-cuda-driver.ts`, the no-GPU driver used for fault injection), and that
  koffi parses every signature. Nothing here has run against a real driver yet (WBS 3.2b).
- koffi is pinned at 3.5.0. pnpm skips its install script (`allowBuilds: koffi: false` in
  `pnpm-workspace.yaml`), because the prebuilt binaries come from its optional dependencies.
