# Backend contract

Status: proposed. This is the design target. The Metal walking skeleton (WBS
W1 to W3) tests it first, and the revised contract is finalized in WBS 2.1.
Once `packages/core` exists, its TypeScript is the source of truth; keep this
page in sync with it.

## Contract types (sketch)

```ts
interface Backend {
  readonly name: 'cuda' | 'metal';
  readonly kernelLanguage: 'cuda-cpp' | 'msl';
  isAvailable(): Promise<Availability>; // never throws; explains why not
  devices(): readonly Device[];
  device(ordinal: number): Device; // throws RangeError if out of range
}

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

class Program {
  // value object
  constructor(source: KernelSource, options?: ProgramOptions);
}
type KernelSource = { readonly cuda?: string; readonly metal?: string };
type KernelArg = Buffer | ScalarArg; // ScalarArg = { type: 'i32' | 'u32' | 'f32' | 'f64' | 'u64'; value: number | bigint }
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
| `Program` to `Kernel` | NVRTC to PTX/CUBIN, `cuModuleLoadData`, `cuModuleGetFunction`                                                                                           | `newLibraryWithSource`, `newComputePipelineState`                                                                                                                                                                        |
| `launch(grid, block)` | `cuLaunchKernel(grid, block, smem, stream, args)`                                                                                                       | `dispatchThreadgroups(grid, block)`, `setThreadgroupMemoryLength`                                                                                                                                                        |
| Kernel args           | `void*[]` of pointers to the values                                                                                                                     | `setBuffer(i)` / `setBytes(i)` in order                                                                                                                                                                                  |
| `synchronize()`       | Event + host-function notification with an event-query error path, or a per-device worker (ADR 0009, decided by S1)                                     | commit + `addCompletedHandler` to a threadsafe function                                                                                                                                                                  |
| `GpuEvent`            | `CUevent`                                                                                                                                               | `MTLSharedEvent` + signal value                                                                                                                                                                                          |
| Errors                | `CUresult` / `nvrtcResult` to `CudaError`                                                                                                               | `NSError` / nil returns to `MetalError`                                                                                                                                                                                  |
| Device failure        | Sticky context error → `DeviceLostError`; `reset()` = `cuDevicePrimaryCtxReset` (WBS 3.9)                                                               | `MTLCommandBufferError` codes mapped (WBS 4.5); lost device → `DeviceLostError`                                                                                                                                          |
| `dispose()`           | Deferred release: last-use event per stream; `cuStreamWaitEvent` on each, then `cuMemFreeAsync` (or `cuMemFree` after all complete) (WBS 3.11)          | Command buffers created with `commandBuffer` (retained references; not unretained or Metal 4 buffers) retain encoded resources until completion; handles released after the last command buffer that used them completes |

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
- dispose idempotence; use-after-dispose throws `DisposedError`;
- events and stream ordering;
- abort and timeout of every wait (WBS 2.9);
- a device failure rejects every pending wait with `DeviceLostError`, refuses new
  work, sets `device.state` to `lost`, and `reset()` restores it (WBS 2.10);
- dispose during in-flight work, after an abort, and on a lost device neither
  blocks nor throws, and in-flight results stay correct (WBS 2.11).
