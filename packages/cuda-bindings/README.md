# @cuda-typescript/cuda-bindings

Low-level, close-to-C bindings for the CUDA Driver API and NVRTC, and runtime discovery of the NVIDIA libraries (the equivalent of `cuda.pathfinder` + `cuda.bindings`).

Status: pathfinder (WBS 3.1), result-code tables (WBS 3.4) and the Driver API binding interface (WBS 3.2a) done; hardware verification of the Driver API (WBS 3.2b) is pending. The NVRTC bindings (WBS 3.3) are in progress: the interface, compiler and architecture selection are unit-tested, and nothing has run against a real `libnvrtc` yet. Version and feature gating (WBS 3.7) is in progress: the pure functions are table-tested with faked driver versions, not yet run against a real driver. The CUDA fault-injection fake (WBS 10.5b) is in place; `CudaBackend` fault tests follow with WBS 3.5+. See [the WBS](../../docs/plan/wbs.md) for the plan and [the docs index](../../docs/README.md).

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
  (through `FakeCudaDriver`, the no-GPU driver used for fault injection), and that
  koffi parses every signature. Nothing here has run against a real driver yet (WBS 3.2b).
- koffi is pinned at 3.5.0. pnpm skips its install script (`allowBuilds: koffi: false` in
  `pnpm-workspace.yaml`), because the prebuilt binaries come from its optional dependencies.

## NVRTC bindings (WBS 3.3, in progress)

```ts
import { loadNvrtc, NvrtcCompiler } from '@cuda-typescript/cuda-bindings';

const compiler = new NvrtcCompiler(loadNvrtc().handle); // throws LibraryNotFoundError without NVRTC
const { target, image, log } = await compiler.compile(source, {
  capability: { major: 8, minor: 6 }, // from cuDeviceGetAttribute
  offThreadJit: false, // true only if PTX can be loaded off the JS thread (ADR 0009 option B)
  options: ['-std=c++17'],
});
```

- `NvrtcApi` is the subset the backend needs, 1:1 with `nvrtc.h`: version, supported
  architectures, create/destroy program, compile, PTX, CUBIN and the program log.
  `NVRTC_DECLARATIONS` is its koffi table and `checkNvrtc(result, api)` its single status
  check (throws `NvrtcError` with the code unchanged).
- `nvrtcCompileProgram` is the only `async` declaration: `bindNvrtc` calls it through koffi's
  async call, so the compile runs on a libuv worker thread and the method returns a
  `Promise<nvrtcResult>`. NVRTC needs no CUDA context, so no context juggling is needed
  ([ADR 0009](../../docs/adr/0009-cuda-completion-via-host-callbacks.md), "Compile").
- `src/nvrtc/nvrtc.native.ts` (`loadNvrtc`) is the only code that loads `libnvrtc`, found
  through the pathfinder. It is excluded from the PR coverage gate (WBS 10.15).

### Architecture selection

`selectCompileTarget(capability, supportedArchs)` is pure. Architectures use the
`nvrtcGetSupportedArchs` encoding, `major * 10 + minor`.

| Case                                                         | Result                                                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| The device's `sm_XX` is supported                            | CUBIN, `-arch=sm_XX`; `cuModuleLoadData` does no JIT                                                   |
| Not supported, but an older architecture is                  | PTX for the newest supported one at or below the device, `-arch=compute_YY`, `needsOffThreadJit: true` |
| Every supported architecture is newer (or the list is empty) | `CompileError` naming `sm_XX` and listing what NVRTC supports                                          |

PTX for `compute_YY` runs only on devices of capability YY or newer, so the fallback picks
the newest architecture **at or below** the device's, not the newest overall.
`NvrtcCompiler.compile` with `offThreadJit: false` turns the PTX case into a `CompileError`
naming the device's architecture, before creating a program: under ADR 0009 option A there
is no thread on which to run the JIT, so a GPU newer than the installed NVRTC needs a
newer NVRTC.

### Error mapping

| Failure                                                                                                                                           | Error                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nvrtcCompileProgram` returns `NVRTC_ERROR_COMPILATION` or `NVRTC_ERROR_INVALID_OPTION`                                                           | core `CompileError`: `log` = the program log, `code` = the unchanged `nvrtcResult`, `api` = `nvrtcCompileProgram`, `cause` = the `NvrtcError`; the message ends with the log |
| The log can't be read after such a failure                                                                                                        | the same `CompileError` with `log: ''`; the message names the log-read failure                                                                                               |
| `nvrtcCompileProgram` returns any other code (`OUT_OF_MEMORY`, `INVALID_INPUT`, `INVALID_PROGRAM`, `BUILTIN_OPERATION_FAILURE`, `CANCELLED`, ...) | `NvrtcError` from `checkNvrtc`, with `log` set (and appended to the message) when the log was readable and non-empty                                                         |
| Any other NVRTC call fails                                                                                                                        | `NvrtcError` from `checkNvrtc`                                                                                                                                               |
| No usable architecture, or PTX without an off-thread JIT                                                                                          | `CompileError` naming the architecture (no native code)                                                                                                                      |
| `options` contain `-arch` / `--gpu-architecture`                                                                                                  | `RangeError`: the target comes from the capability                                                                                                                           |
| `nvrtcDestroyProgram` fails                                                                                                                       | `process.emitWarning` with the `NvrtcError`; the program leaks rather than hiding the result or the original error                                                           |

Only the two codes caused by the user's source or options become `CompileError`; the
others are NVRTC or system failures and keep their own type, so callers can tell "fix your
kernel" from "NVRTC failed". The program is destroyed on every path once created.

Tests: the declaration table matches the interface (`test/fake-nvrtc.ts`, the no-GPU fake
used for fault injection), koffi parses every signature, the async binding wraps koffi's
callback, table and property tests cover `selectCompileTarget`, and every error path above
is fault-injected. Not yet verified on an NVIDIA host (WBS 3.3): a real compile and log,
options reaching NVRTC, koffi marshalling `const char **`, the event loop staying responsive
during a long compile, and concurrent compiles on the libuv pool.

## Version and feature gating (WBS 3.7, in progress)

```ts
import {
  readDriverVersion,
  requireDriverFeature,
  requireLoadableImage,
} from '@cuda-typescript/cuda-bindings';

const driver = readDriverVersion(cu); // { major: 12, minor: 8 }; throws UnsupportedDriverError below 12.0
requireDriverFeature(driver, 'memoryPools'); // cuMemAllocAsync / cuMemFreeAsync need CUDA 11.2
requireLoadableImage(driver, compiler.version(), target.kind); // before compiling
```

- `decodeCudaVersion` decodes `cuDriverGetVersion` / `CUDA_VERSION` integers,
  `major * 1000 + minor * 10` (12080 → 12.8, 13000 → 13.0); `encodeCudaVersion`,
  `formatCudaVersion`, `compareCudaVersions` and `isCudaVersionAtLeast` go with it. All pure.
- `MINIMUM_DRIVER_VERSION` is CUDA 12.0. This is project policy, not an ABI limit: we
  support and test the CUDA 12 and 13 series, as cuda-python does. Newer drivers (14.x and
  up) are accepted, because the Driver API is backward compatible.
- `checkDriverVersion(encoded)` / `readDriverVersion(driver)` throw `UnsupportedDriverError`
  (a `BackendUnavailableError`, `api: 'cuDriverGetVersion'`) when the driver is older,
  naming the driver's CUDA version, the raw integer and the minimum. A reported 0 is
  handled defensively as "no usable driver" (the Runtime API documents 0 as "no driver
  installed"; unverified for the Driver API). `readDriverVersion` calls `cuInit(0)` first,
  as the Driver API docs require; a failing `cuInit` or `cuDriverGetVersion` throws
  `CudaError` from `check()`.
- `DRIVER_FEATURES` lists the version each feature the backend uses needs:
  `memoryPools` (`cuMemAllocAsync`, `cuMemFreeAsync`) 11.2, `hostFunctions`
  (`cuLaunchHostFunc`) 10.0, `primaryContextV2` (`cuDevicePrimaryCtxRelease_v2`,
  `cuDevicePrimaryCtxReset_v2`) 11.0. All are below the 12.0 minimum (a test keeps it that
  way, since the loader binds every symbol up front). The version is necessary, not
  sufficient: memory pools also need `CU_DEVICE_ATTRIBUTE_MEMORY_POOLS_SUPPORTED`.
- CUDA 12.x and 13.x images: `minimumDriverForImage(nvrtc, kind)` and
  `requireLoadableImage(driver, nvrtc, kind)`.

| Image from NVRTC X.Y | Oldest driver | Why                                                                                         |
| -------------------- | ------------- | ------------------------------------------------------------------------------------------- |
| CUBIN                | X.0           | CUDA minor version compatibility within a major (13.x CUBIN needs a 13.x driver)            |
| PTX                  | X.Y           | The driver JIT must know the PTX ISA; older fails with `CUDA_ERROR_UNSUPPORTED_PTX_VERSION` |

Not yet verified on an NVIDIA host: `readDriverVersion` against real 12.x and 13.x drivers,
and the image rules above on real driver/NVRTC pairs.

## Fault injection (WBS 10.5b)

`FakeCudaDriver` (`test/support/`) implements the whole `CudaDriverApi` without a GPU. Other
workspace packages import it from `@cuda-typescript/cuda-bindings/testing`, an export with only
the `@cuda-typescript/source` condition; `publishConfig.exports` leaves it out of the published
manifest ([ADR 0010](../../docs/adr/0010-fault-injection-harness-placement.md)).

```ts
import { CU_RESULT } from '@cuda-typescript/cuda-bindings';
import { FakeCudaDriver } from '@cuda-typescript/cuda-bindings/testing';

const driver = new FakeCudaDriver();
driver.faults.failCall('cuMemAlloc', 2, CU_RESULT.codeOf('CUDA_ERROR_OUT_OF_MEMORY'));
driver.faults.failEveryCall('cuStreamCreate', CU_RESULT.codeOf('CUDA_ERROR_INVALID_CONTEXT'));
// ... run the code under test ...
driver.handles.assertClean(); // no leaked handle, no double free
```

- `faults` is the test-kit's `FaultPlan`: fail call N of any API, or every call, with any
  `CUresult` (including codes newer than `CU_RESULT`), and read the call log. An injected
  failure skips the call, so nothing is written or created.
- `handles` is a `HandleLedger`: creates mint unique `bigint` handles, destroys release them,
  and the primary context is reference-counted.
- Without faults it behaves like a single-threaded driver: `CUDA_ERROR_NOT_INITIALIZED` before
  `cuInit`, `CUDA_ERROR_INVALID_CONTEXT` without a current context (and on the NULL stream),
  `CUDA_ERROR_INVALID_HANDLE` for destroyed handles. It doesn't check device pointers passed to
  copies, doesn't destroy resources in `cuDevicePrimaryCtxReset`, and never calls host functions.
- `test/driver-fault-injection.test.ts` fails every Driver API call with every `CUresult`
  through `check()`: each gives a `CudaError` with the code and API unchanged, and nothing
  is created or released. `CudaBackend` methods get their fault tests with WBS 3.5 to 3.11.
