# Backend contract

Status: proposed. This is the design target. The Metal walking skeleton (WBS
W1 to W3) tests it first, and the revised contract is finalized in WBS 2.1.
Once `packages/core` exists, its TypeScript is the source of truth; keep this
page in sync with it.

The draft subset that vectorAdd needs (WBS W1) is in `packages/core/src`
(`contracts/`, `launch/`, `lifecycle/`), marked `@experimental`. It leaves out
`Device.info`, `state`, `capabilities`, `reset()`, `Stream.record()` and
`GpuEvent` until 2.1 and 2.10. [Draft decisions](#draft-decisions-wbs-w1) lists
where it refines the sketch below.

## Contract types (sketch)

```ts
abstract class Backend {
  abstract readonly name: string; // unique registry key; shipped backends use BackendName ('cuda' | 'metal')
  abstract readonly kernelLanguage: 'cuda-cpp' | 'msl';
  abstract isAvailable(): Promise<Availability>; // never throws; explains why not
  abstract devices(): readonly Device[];
  device(ordinal: number): Device; // implemented once in core; throws RangeError if out of range
}
type Availability = { available: true } | { available: false; reason: string };

abstract class Device extends NativeResource {
  abstract readonly info: DeviceInfo; // frozen value object
  abstract readonly state: 'ok' | 'lost'; // lost after a device failure (WBS 2.10)
  abstract readonly capabilities: Capabilities; // e.g. unifiedMemory, ipc, graphs
  abstract createStream(): Stream;
  abstract allocate(bytes: number): Buffer;
  abstract compile(program: Program, options?: WaitOptions): Promise<Kernel>;
  abstract reset(options?: WaitOptions): Promise<void>; // recover a lost device; pending waits already rejected
}

abstract class Stream extends NativeResource {
  abstract launch(kernel: Kernel, config: LaunchConfig, ...args: KernelArg[]): void;
  abstract synchronize(options?: WaitOptions): Promise<void>;
  abstract record(): GpuEvent;
}

abstract class Buffer extends NativeResource {
  abstract readonly byteLength: number;
  abstract write(src: ArrayBufferView, options?: CopyOptions): Promise<void>;
  abstract read<T extends ArrayBufferView>(dst: T, options?: CopyOptions): Promise<T>;
}

abstract class Kernel extends NativeResource {
  abstract readonly entryPoint: string;
}

class Program {
  // value object
  constructor(source: KernelSource, options: ProgramOptions);
  readonly entryPoint: string;
  readonly languages: readonly ('cuda-cpp' | 'msl')[];
  sourceFor(language: 'cuda-cpp' | 'msl'): string; // throws UnsupportedKernelLanguageError
}
type KernelSource = { readonly cuda?: string; readonly metal?: string }; // at least one required
interface ProgramOptions {
  readonly entryPoint: string; // kernel function name; CUDA C++ kernels are declared extern "C"
}
type KernelArg = Buffer | ScalarArg;
type ScalarArg =
  { type: 'i32' | 'u32' | 'f32' | 'f64'; value: number } | { type: 'u64'; value: bigint };
interface WaitOptions {
  readonly signal?: AbortSignal; // abort rejects with a DOMException named AbortError (WBS 2.9)
  readonly timeoutMs?: number; // rejects with TimeoutError
}
interface CopyOptions extends WaitOptions {
  readonly stream?: Stream;
}
interface LaunchConfig {
  readonly grid: Dim3;
  readonly block: Dim3;
  readonly sharedMemoryBytes?: number;
}
type Dim3 = number | readonly [x: number, y?: number, z?: number]; // missing dimensions are 1
```

Users get objects from factories (`backend.device(0)`, `backend.devices()`,
`device.createStream()`); they don't construct backend classes themselves.

## Mapping to each backend

| Contract              | CUDA backend                                                                                                                                            | Metal backend                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Device`              | `CUdevice` + primary context (`cuDevicePrimaryCtxRetain`)                                                                                               | `id<MTLDevice>`                                                                                                                                                                                                          |
| `Stream`              | `CUstream` (non-blocking)                                                                                                                               | `id<MTLCommandQueue>` + current `MTLCommandBuffer`                                                                                                                                                                       |
| `Buffer`              | `CUdeviceptr` (`cuMemAlloc`)                                                                                                                            | `id<MTLBuffer>` (`MTLResourceStorageModeShared`)                                                                                                                                                                         |
| `Buffer.write/read`   | Async copy through pinned staging (`cuMemHostAlloc`), never pageable JS memory ([ADR 0009](../adr/0009-cuda-completion-via-host-callbacks.md), WBS 3.8) | `memcpy` to/from `contents` once every launch using the buffer (and the `stream` option's work) has completed; 1 MiB chunks with a yield between (W2)                                                                    |
| `Program` to `Kernel` | NVRTC to PTX/CUBIN, `cuModuleLoadData`, `cuModuleGetFunction(entryPoint)` (kernel declared `extern "C"`)                                                | `newLibraryWithSource`, `newFunctionWithName(entryPoint)`, `newComputePipelineState`                                                                                                                                     |
| `launch(grid, block)` | `cuLaunchKernel(grid, block, smem, stream, args)`                                                                                                       | `dispatchThreadgroups(grid, block)`, `setThreadgroupMemoryLength`                                                                                                                                                        |
| Kernel args           | `void*[]` of pointers to the values                                                                                                                     | `setBuffer(i)` / `setBytes(i)` in order                                                                                                                                                                                  |
| `synchronize()`       | Event + host-function notification with an event-query error path, or a per-device worker (ADR 0009, decided by S1)                                     | commit + `addCompletedHandler` to a guarded threadsafe function; waits settle in a deferred drain (verified by [S2](../research/spike-metal-completion.md))                                                              |
| `GpuEvent`            | `CUevent`                                                                                                                                               | `MTLSharedEvent` + signal value                                                                                                                                                                                          |
| Errors                | `CUresult` / `nvrtcResult` to `CudaError`                                                                                                               | `NSError` / nil returns to `MetalError`                                                                                                                                                                                  |
| Device failure        | Sticky context error → `DeviceLostError`; `reset()` = `cuDevicePrimaryCtxReset` (WBS 3.9)                                                               | `MTLCommandBufferError` codes mapped (WBS 4.5); lost device → `DeviceLostError`                                                                                                                                          |
| `dispose()`           | Deferred release: last-use event per stream; `cuStreamWaitEvent` on each, then `cuMemFreeAsync` (or `cuMemFree` after all complete) (WBS 3.11)          | Command buffers created with `commandBuffer` (retained references; not unretained or Metal 4 buffers) retain encoded resources until completion; handles released after the last command buffer that used them completes |

## Resource lifecycle (`NativeResource`, WBS 2.2)

Every resource contract extends `NativeResource`. Backends implement
`releaseNative()` only and call `assertNotDisposed()` first in every public
method; they never repeat dispose logic.

- `dispose()` and `[Symbol.dispose]()` are idempotent and never throw, so
  `using` releases the resource. `releaseNative()` runs at most once.
- After `dispose()`, every public method throws (or, if it returns a Promise,
  rejects with) `DisposedError`, whose `resource` names the contract.
- A failed release is emitted with `process.emitWarning` as a
  `GpuResourceWarning` with code `GPU_RESOURCE_RELEASE_FAILED`. The native
  error is its `cause`, unchanged. The release is not retried: a leak is
  preferred to a double free.
- A resource that is garbage-collected without `dispose()` is reported by a
  shared `FinalizationRegistry` as a `GpuResourceWarning` with code
  `GPU_RESOURCE_LEAKED`. The finalizer **only warns; it never frees native
  memory**: GPU work may still be using the handle, and a leak is preferred to
  a use-after-free. Backends must not register their own finalizers that free
  handles, and the registry's held value is only the contract name, never the
  resource or its handle. Watching starts in the `NativeResource` constructor,
  so a backend validates arguments and creates the native handle before it
  constructs the resource; a constructor that throws after `super()` produces a
  spurious leak warning.
- Disposed handles are not typed `never` (WBS 10.2): an
  `asserts this is never` signature on `dispose()` would reject valid code
  (TS2775 on inferred locals, a second `dispose()`, a `disposed` check) and
  still miss aliases. `DisposedError` is the guard.
- Deferred release (WBS 2.11, ADR 0009) will change what `releaseNative()`
  does, queueing the native release behind the resource's last-use events;
  `dispose()` stays synchronous and the rules above are unchanged.

## Draft decisions (WBS W1)

Where the draft in `packages/core` refines the sketch. Each applies to both
backends; 2.1 confirms or revises them with the W2/W3 and S1 lessons.

- **`Backend` is an abstract class**, not an interface, so `device(ordinal)`
  and its `RangeError` live once in core instead of in each backend.
- **`Program` needs an entry point.** Both backends look the kernel up by name
  (`cuModuleGetFunction`, `newFunctionWithName`), so `ProgramOptions.entryPoint`
  is required and is the same in every dialect. CUDA C++ sources declare the
  kernel `extern "C"`; NVRTC name expressions for mangled names are deferred.
- **`Program.sourceFor(language)`** picks the backend's dialect and throws
  `UnsupportedKernelLanguageError` (ADR 0006), so backends don't repeat the lookup.
- **Scalar arguments are typed by width:** `u64` takes a `bigint` (a `number`
  can't hold every 64-bit value); the other scalar types take a `number`.
- **`Dim3` is a count or a tuple of one to three counts.**
  `normalizeLaunchConfig()` checks it and fills in defaults, so both backends
  map one shape.
- **Methods that return a Promise never throw synchronously**: every error,
  including `DisposedError` and argument errors, is a rejection.
- **Resource contracts pass their contract name to `NativeResource`**
  (`Buffer`, `Stream`, ...), so `DisposedError.resource` names the contract,
  not the backend class.
- **`Backend.name` is a `string`, not `BackendName`** (WBS 2.5). The registry
  keys backends by `name`, so fakes and third-party backends need their own names
  (`'fake'`) without posing as `'metal'`. `BackendName` (`'cuda' | 'metal'`)
  stays as the documented names of the shipped backends. A separate registry key
  was rejected: one backend would then have two names that can disagree with
  `CUDA_TS_BACKEND`.

## Backend selection (WBS 2.5)

`BackendRegistry` (`packages/core/src/registry/`) holds the registered backends
and picks one. The umbrella package (WBS 5.1) owns the default instance.

- `register(backend, { priority })` keys the backend by `backend.name` (non-empty,
  no whitespace, unique) and does not probe it. Higher `priority` is tried first;
  ties keep registration order. Bad input throws `RangeError`.
- `select({ name? })` resolves the backend, in this order:
  1. `CUDA_TS_BACKEND` (trimmed; blank means unset), read on every call from an
     injected `EnvironmentSource` (default `process.env`). It wins over an
     explicit name, and a failure message names an explicit name it ignored. An
     unregistered value rejects with `BackendUnavailableError`.
  2. An explicit `name`. An unregistered name is an argument error (`RangeError`).
  3. Otherwise the highest-priority backend whose `isAvailable()` resolves
     `{ available: true }`.

  A forced or named backend never falls back: if it is unavailable, `select()`
  rejects with `BackendUnavailableError` and its reason. If no backend is usable,
  the error's `reasons` holds one reason per backend.

- Probes are lazy and cached: `isAvailable()` runs the first time a backend is
  considered, once per backend (shared by concurrent calls), and backends below
  the first available one are never probed. `availability(name)` exposes the
  cached result.
- `isAvailable()` must not throw, but the registry doesn't trust it: a throw or
  rejection counts as unavailable with the reason `isAvailable() threw: <message>`,
  and the error is kept as the `cause` of the `BackendUnavailableError` (an
  `AggregateError` when selecting by priority). A resolved value that isn't a
  well-formed `Availability` (not an object, no boolean `available`, or
  `available: false` without a string `reason`) counts as unavailable with the
  reason `isAvailable() returned an invalid result: <problem>`.

## Launch helpers (WBS 2.4)

Pure functions in `packages/core/src/launch/` that every backend calls in
`Stream.launch`, so launch validation and argument encoding are written once and
behave the same on every backend. Invalid input throws a standard `TypeError` or
`RangeError` (argument errors are not `GpuError`s), and a disposed buffer argument
throws `DisposedError`, before anything is enqueued.

- **`normalizeLaunchConfig(config, limits?)`** checks the shape, then the 32-bit
  bounds every backend shares (`MAX_LAUNCH_DIMENSION` and
  `MAX_SHARED_MEMORY_BYTES`, both `2^32 - 1` because `cuLaunchKernel` takes
  `unsigned int`), then the `LaunchLimits` the backend passes. The backend
  passes the tighter of the device and kernel limits:

  | `LaunchLimits` field   | CUDA                                                                  | Metal                                                        |
  | ---------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------ |
  | `maxThreadsPerBlock`   | `MAX_THREADS_PER_BLOCK` and `CU_FUNC_ATTRIBUTE_MAX_THREADS_PER_BLOCK` | pipeline `maxTotalThreadsPerThreadgroup`                     |
  | `maxBlockDim`          | `MAX_BLOCK_DIM_X/Y/Z`                                                 | device `maxThreadsPerThreadgroup`                            |
  | `maxGridDim`           | `MAX_GRID_DIM_X/Y/Z`                                                  | `MAX_LAUNCH_DIMENSION` per axis (to confirm on hardware)     |
  | `maxSharedMemoryBytes` | per-block shared memory minus the kernel's static shared memory       | `maxThreadgroupMemoryLength` minus static threadgroup memory |

  An oversized launch fails with a message that names the limit, for example
  `block has 2048 threads (64 x 32 x 1), above the limit of 1024 (maxThreadsPerBlock)`,
  instead of an opaque native error. `Device.info` (WBS 2.1) will expose the device part.

- **`packKernelArgs(args)`** turns the `KernelArg` list into frozen descriptors:
  `{ kind: 'buffer', index, buffer }` or `{ kind: 'scalar', index, type, bytes }`,
  where `bytes` is the value encoded little-endian at its exact width (4 bytes for
  `i32`, `u32`, `f32`; 8 for `f64`, `u64`). CUDA passes a pointer to each `bytes`
  (or the buffer's device pointer) in `kernelParams`; Metal calls `setBytes` /
  `setBuffer` at `index`. It rejects:

  | Input                                                       | Error           |
  | ----------------------------------------------------------- | --------------- |
  | Not a `Buffer` and not an object with a `type`              | `TypeError`     |
  | `type` not one of `SCALAR_TYPES` (`i32 u32 f32 f64 u64`)    | `TypeError`     |
  | `value` of the wrong JavaScript type (`u64` needs `bigint`) | `TypeError`     |
  | `i32`/`u32`/`u64` value not an integer in range             | `RangeError`    |
  | `f32` finite value that overflows to infinity               | `RangeError`    |
  | Disposed buffer                                             | `DisposedError` |

  `f32` values round to the nearest `f32`, like `Float32Array`; `NaN` and
  infinities pass through.

`MetalStream.launch` (W2) calls these helpers; the CUDA backend will (WBS 3.x).
The shared suite (2.6) covers them through its launch-validation item below.

## Capabilities (initial list)

| Capability      | CUDA                   | Metal       |
| --------------- | ---------------------- | ----------- |
| `unifiedMemory` | managed memory (later) | yes         |
| `zeroCopyMap`   | no (MVP)               | yes         |
| `ipc`           | later                  | no          |
| `graphs`        | later                  | later (ICB) |
| `blas`          | later (cuBLAS)         | later (MPS) |

## Shared tests every backend must pass (WBS 2.6)

One suite, run against each backend that is available on the host:

- allocation and round-trip copies;
- compile errors surface the compiler log;
- vectorAdd correctness;
- launch-config and kernel-argument validation, including device limits (WBS 2.4);
- `device(n)` out of range throws `RangeError`;
- dispose idempotence; use-after-dispose throws `DisposedError`; a failed
  native release (fault injection) becomes a `GpuResourceWarning` whose `cause`
  keeps the native error code;
- events and stream ordering;
- abort and timeout of every wait (WBS 2.9);
- a device failure rejects every pending wait with `DeviceLostError`, refuses new
  work, sets `device.state` to `lost`, and `reset()` restores it (WBS 2.10);
- dispose during in-flight work, after an abort, and on a lost device neither
  blocks nor throws, and in-flight results stay correct (WBS 2.11).

### How the suite runs

The suite is `describeBackendSuite(harness)` in `packages/test-kit`
(`src/suite/`). The test-kit never imports a backend: each backend package
calls it from its own tests with a harness that creates the backend, so there
is no dependency cycle. The fake in-memory backend (`FakeBackend`, WBS 2.7)
passes it in every PR (`packages/test-kit/test/fake-backend.suite.test.ts`);
Metal runs it from `packages/metal/test/shared-suite.test.ts`, on real hardware
where Metal is available and skipped with the reason elsewhere.

The suite compiles its own programs (`SUITE_PROGRAMS`: `vectorAdd`, `affine`,
`spin`, `echoScalars`, with CUDA C++ and MSL source); the fake runs the same
kernels as CPU built-ins. `spin` runs a 32-bit LCG long enough to keep a
stream busy (about 130 ms on an Apple M4 Pro), so ordering, abort, timeout and
dispose-during-work cases have real work in flight, and its CPU reference
(`spinU32`) checks that abandoned work still completed correctly.

| Shared-suite item                       | Cases                                                                                                                                                                                                                                              |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Allocation and round-trip copies        | `allocate` argument errors; a failed allocation is a `GpuError` with the native code; typed arrays, offset views, `DataView` and 3 MiB round-trips; partial writes; oversized copies reject (never throw) with `RangeError`                        |
| Compile errors surface the compiler log | `CompileError` with a non-empty log for invalid source and for a missing entry point; `UnsupportedKernelLanguageError` for a program without the backend's dialect                                                                                 |
| vectorAdd correctness                   | 1 to 100,003 elements bit-exact against the CPU reference; every `Dim3` form; `i32`/`u32`/`f32`/`u64` scalars reach the kernel bit-exactly                                                                                                         |
| Launch-config and kernel-arg validation | Each invalid config and argument class; limits named in the message (`maxBlockDim`, `maxThreadsPerBlock`, `maxSharedMemoryBytes`); a buffer or kernel of another backend is a `TypeError`; a rejected launch enqueues nothing                      |
| `device(n)` out of range                | `RangeError` for negative, fractional, non-finite and too-large ordinals                                                                                                                                                                           |
| Dispose and use-after-dispose           | Idempotent `dispose()` and `using` for every resource; `DisposedError` naming the contract (thrown by sync methods, a rejection from async ones); a failed native release (harness fault injection) warns once with the native code on the `cause` |
| Events and stream ordering              | 200 launches in submission order; copies with `{ stream }` wait for the stream's work; copies without a stream wait for launches using the buffer; two streams run independently. Events: `it.todo` until `GpuEvent` exists (WBS 2.1)              |
| Abort and timeout of every wait (2.9)   | Already-aborted `synchronize`/`read`/`write`/`compile`; abort and timeout during work, after which the work still completes; disposing after an abort                                                                                              |
| Device failure (2.10)                   | `it.todo` until `device.state` and `reset()` exist                                                                                                                                                                                                 |
| Dispose during in-flight work (2.11)    | Disposing a queued launch's kernel and inputs, and a stream with work in flight, takes under half the time to completion and the results stay correct. Lost device: `it.todo` (2.10)                                                               |

A backend that doesn't implement a feature yet lists it in the harness's `gaps`
with its follow-up (only `waitOptions` so far). Those cases still run, as
expected failures (`it.fails`), so the run turns red when the feature starts
working and the stale gap must be removed. A suite run against a fake that
ignores `WaitOptions` proves the cases catch the gap.

### Contract gaps the suite exposed (WBS 2.6, 2026-12-10)

Run on an Apple M4 Pro (macOS 26.4), `MetalBackend` passes every case except
the known gap below. Follow-ups:

- **`WaitOptions` are ignored by Metal** (`synchronize`, `read`, `write`,
  `compile`): listed as a gap; WBS 2.9 implements them and removes the entry.
- **Default ordering of a copy without `stream`** is unspecified in the TSDoc
  ("the backend's default ordering"). The suite assumes what the Metal mapping
  documents: the copy waits for every launch that uses the buffer. WBS 2.1 must
  write this into `Buffer.write/read`, and CUDA (3.8) must honor it or declare it.
- **A buffer or kernel from another backend** is rejected with `TypeError` by
  Metal and the fake; the TSDoc of `Stream.launch` doesn't say so yet (WBS 2.1).
- **Events (`GpuEvent`, `Stream.record`) and device failure** (`state`,
  `reset()`, `DeviceLostError`) have no contract API yet, so their cases are
  `it.todo` naming WBS 2.1 and 2.10.
