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
  abstract readonly name: 'cuda' | 'metal';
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
| `Buffer.write/read`   | Async copy through pinned staging (`cuMemHostAlloc`), never pageable JS memory ([ADR 0009](../adr/0009-cuda-completion-via-host-callbacks.md), WBS 3.8) | `memcpy` to/from `contents` after queue completion                                                                                                                                                                       |
| `Program` to `Kernel` | NVRTC to PTX/CUBIN, `cuModuleLoadData`, `cuModuleGetFunction(entryPoint)` (kernel declared `extern "C"`)                                                | `newLibraryWithSource`, `newFunctionWithName(entryPoint)`, `newComputePipelineState`                                                                                                                                     |
| `launch(grid, block)` | `cuLaunchKernel(grid, block, smem, stream, args)`                                                                                                       | `dispatchThreadgroups(grid, block)`, `setThreadgroupMemoryLength`                                                                                                                                                        |
| Kernel args           | `void*[]` of pointers to the values                                                                                                                     | `setBuffer(i)` / `setBytes(i)` in order                                                                                                                                                                                  |
| `synchronize()`       | Event + host-function notification with an event-query error path, or a per-device worker (ADR 0009, decided by S1)                                     | commit + `addCompletedHandler` to a threadsafe function                                                                                                                                                                  |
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
  map one shape; device limits are checked by WBS 2.4.
- **Methods that return a Promise never throw synchronously**: every error,
  including `DisposedError` and argument errors, is a rejection.
- **Resource contracts pass their contract name to `NativeResource`**
  (`Buffer`, `Stream`, ...), so `DisposedError.resource` names the contract,
  not the backend class.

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
- launch-config validation;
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
