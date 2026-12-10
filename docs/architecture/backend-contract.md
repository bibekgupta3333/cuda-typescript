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

No backend implements `Stream.launch` yet (W2 for Metal, WBS 3.x for CUDA);
both call these helpers when they do, and the shared suite (2.6) covers them
through its launch-validation item below.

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
- dispose idempotence; use-after-dispose throws `DisposedError`;
- events and stream ordering;
- abort and timeout of every wait (WBS 2.9);
- a device failure rejects every pending wait with `DeviceLostError`, refuses new
  work, sets `device.state` to `lost`, and `reset()` restores it (WBS 2.10);
- dispose during in-flight work, after an abort, and on a lost device neither
  blocks nor throws, and in-flight results stay correct (WBS 2.11).
