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
  abstract readonly capabilities: Capabilities; // e.g. unifiedMemory, ipc, graphs
  abstract createStream(): Stream;
  abstract allocate(bytes: number): Buffer;
  abstract compile(program: Program): Promise<Kernel>;
}

abstract class Stream extends NativeResource {
  abstract launch(kernel: Kernel, config: LaunchConfig, ...args: KernelArg[]): void;
  abstract synchronize(): Promise<void>;
  abstract record(): GpuEvent;
}

abstract class Buffer extends NativeResource {
  abstract readonly byteLength: number;
  abstract write(src: ArrayBufferView, stream?: Stream): Promise<void>;
  abstract read<T extends ArrayBufferView>(dst: T, stream?: Stream): Promise<T>;
}

class Program {
  // value object
  constructor(source: KernelSource, options?: ProgramOptions);
}
type KernelSource = { readonly cuda?: string; readonly metal?: string };
type KernelArg = Buffer | ScalarArg; // ScalarArg = { type: 'i32' | 'u32' | 'f32' | 'f64' | 'u64'; value: number | bigint }
interface LaunchConfig {
  readonly grid: Dim3;
  readonly block: Dim3;
  readonly sharedMemoryBytes?: number;
}
```

Users get objects from factories (`backend.device(0)`, `backend.devices()`,
`device.createStream()`); they don't construct backend classes themselves.

## Mapping to each backend

| Contract              | CUDA backend                                                                                                               | Metal backend                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `Device`              | `CUdevice` + primary context (`cuDevicePrimaryCtxRetain`)                                                                  | `id<MTLDevice>`                                                   |
| `Stream`              | `CUstream` (non-blocking)                                                                                                  | `id<MTLCommandQueue>` + current `MTLCommandBuffer`                |
| `Buffer`              | `CUdeviceptr` (`cuMemAlloc`)                                                                                               | `id<MTLBuffer>` (`MTLResourceStorageModeShared`)                  |
| `Buffer.write/read`   | `cuMemcpyHtoDAsync` / `DtoHAsync` + sync                                                                                   | `memcpy` to/from `contents` after queue completion                |
| `Program` to `Kernel` | NVRTC to PTX/CUBIN, `cuModuleLoadData`, `cuModuleGetFunction`                                                              | `newLibraryWithSource`, `newComputePipelineState`                 |
| `launch(grid, block)` | `cuLaunchKernel(grid, block, smem, stream, args)`                                                                          | `dispatchThreadgroups(grid, block)`, `setThreadgroupMemoryLength` |
| Kernel args           | `void*[]` of pointers to the values                                                                                        | `setBuffer(i)` / `setBytes(i)` in order                           |
| `synchronize()`       | Proposed: `cuLaunchHostFunc` completion callback ([ADR 0009](../adr/0009-cuda-completion-via-host-callbacks.md), spike S1) | commit + `addCompletedHandler` to a threadsafe function           |
| `GpuEvent`            | `CUevent`                                                                                                                  | `MTLSharedEvent` + signal value                                   |
| Errors                | `CUresult` / `nvrtcResult` to `CudaError`                                                                                  | `NSError` / nil returns to `MetalError`                           |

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
allocation, round-trip copies, compile errors surface the compiler log,
vectorAdd correctness, launch-config validation, dispose idempotence,
use-after-dispose throws, events and stream ordering.
