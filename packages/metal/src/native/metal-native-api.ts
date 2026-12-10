/**
 * A handle into the addon's per-environment handle table: a positive integer that
 * stands for a strong reference to a Metal object. Released with `release(handle)`.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export type NativeHandle = number;

/**
 * One completed command buffer, as the addon's completed handler reports it. Field for
 * field the same as `struct CompletionRecord` in `native/src/completion_channel.h`, so
 * fault injection (WBS 10.5a) can feed any `MTLCommandBufferError` code through the
 * same path as real completions.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export interface CompletionRecord {
  /** The submission id passed to {@link MetalNative.dispatch}. */
  readonly id: number;
  /** `MTLCommandBufferStatus`; see {@link COMMAND_BUFFER_STATUS}. */
  readonly status: number;
  /** `NSError.code` (an `MTLCommandBufferError`); 0 when Metal reported no error. */
  readonly errorCode: number;
  /** `NSError.domain`; empty when Metal reported no error. */
  readonly errorDomain: string;
  /** `NSError.localizedDescription`; empty when Metal reported no error. */
  readonly errorMessage: string;
  /** `MTLCommandBuffer.GPUStartTime`, in seconds. */
  readonly gpuStartTime: number;
  /** `MTLCommandBuffer.GPUEndTime`, in seconds. */
  readonly gpuEndTime: number;
}

/**
 * Result of {@link MetalNative.compilePipeline}.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export interface CompiledPipeline {
  readonly handle: NativeHandle;
  /** `MTLComputePipelineState.maxTotalThreadsPerThreadgroup`. */
  readonly maxTotalThreadsPerThreadgroup: number;
  /** `MTLComputePipelineState.threadExecutionWidth` (the SIMD-group width). */
  readonly threadExecutionWidth: number;
  /** `MTLComputePipelineState.staticThreadgroupMemoryLength`, in bytes. */
  readonly staticThreadgroupMemoryLength: number;
}

/**
 * Result of {@link MetalNative.deviceLimits}.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export interface DeviceLimits {
  /** `MTLDevice.maxThreadsPerThreadgroup` as `[width, height, depth]`. */
  readonly maxThreadsPerThreadgroup: NativeSize;
  /** `MTLDevice.maxThreadgroupMemoryLength`, in bytes. */
  readonly maxThreadgroupMemoryLength: number;
}

/**
 * A kernel argument for {@link MetalNative.dispatch}: a buffer handle (`setBuffer`) or
 * inline bytes (`setBytes`, 1 to 4096 bytes).
 *
 * @experimental Walking skeleton (WBS W2).
 */
export type NativeKernelArg = NativeHandle | Uint8Array;

/**
 * An `MTLSize` as `[width, height, depth]`, each a positive 32-bit integer.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export type NativeSize = readonly [x: number, y: number, z: number];

/**
 * The flat, handle-based surface of the Objective-C++ addon (ADR 0004). The real
 * module is loaded only by `metal.native.ts`; everything else receives it through this
 * interface, so tests can inject a fake (WBS 10.5a).
 *
 * Every method throws a plain `Error` carrying `api` (the Metal call), `code` (the
 * `NSError` code, or one of {@link NATIVE_ERROR_CODES}) and, for `NSError`s and
 * Objective-C exceptions, `domain`. `compilePipeline` rejects with the same shape.
 *
 * @experimental Walking skeleton (WBS W2); extended by WBS 4.1 to 4.5.
 */
export interface MetalNative {
  /**
   * Pins the addon image (`RTLD_NODELETE`) and starts the completion channel, which
   * calls `onComplete` on the JS thread once per completed command buffer. Once per
   * environment. The channel starts unref'd.
   */
  init(onComplete: (record: CompletionRecord) => void): void;
  /** Refs (`true`) or unrefs (`false`) the completion channel. */
  setKeepAlive(keepAlive: boolean): void;

  /** Number of Metal devices (`MTLCopyAllDevices().count`). */
  deviceCount(): number;
  /** Opens the device with the given ordinal. */
  openDevice(ordinal: number): NativeHandle;
  /** `MTLDevice.name`. */
  deviceName(device: NativeHandle): string;
  /** The device's threadgroup limits. */
  deviceLimits(device: NativeHandle): DeviceLimits;
  /** A command queue that admits at most `maxCommandBufferCount` command buffers in flight. */
  newCommandQueue(device: NativeHandle, maxCommandBufferCount: number): NativeHandle;

  /** A shared-storage buffer of `byteLength` bytes. */
  newBuffer(device: NativeHandle, byteLength: number): NativeHandle;
  /** Copies `src` into the buffer's contents at `byteOffset`. */
  bufferWrite(buffer: NativeHandle, byteOffset: number, src: Uint8Array): void;
  /** Copies the buffer's contents at `byteOffset` into `dst`. */
  bufferRead(buffer: NativeHandle, byteOffset: number, dst: Uint8Array): void;

  /**
   * Compiles MSL at runtime (`newLibraryWithSource`) and builds the compute pipeline for
   * `entryPoint`, on a worker thread.
   */
  compilePipeline(
    device: NativeHandle,
    source: string,
    entryPoint: string,
  ): Promise<CompiledPipeline>;

  /**
   * Encodes one `dispatchThreadgroups` in a new command buffer on `queue` and commits
   * it. Its completion reaches `init`'s callback with `id`. `grid` counts threadgroups,
   * `block` threads per threadgroup.
   */
  dispatch(
    queue: NativeHandle,
    pipeline: NativeHandle,
    args: readonly NativeKernelArg[],
    grid: NativeSize,
    block: NativeSize,
    sharedMemoryBytes: number,
    id: number,
  ): void;

  /** Drops the handle table's reference. Throws for an unknown handle. */
  release(handle: NativeHandle): void;
  /** Handles not yet released in this environment (for leak checks). */
  liveHandleCount(): number;
}

/**
 * The `MTLCommandBufferStatus` values a completion record can carry.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export const COMMAND_BUFFER_STATUS = Object.freeze({ completed: 4, error: 5 } as const);

/**
 * `MTLCommandBufferError` codes, from `Metal/MTLCommandBuffer.h` (macOS 26 SDK).
 *
 * @experimental Walking skeleton (WBS W2); the full mapping is WBS 4.5.
 */
export const COMMAND_BUFFER_ERROR = Object.freeze({
  none: 0,
  internal: 1,
  timeout: 2,
  pageFault: 3,
  accessRevoked: 4,
  notPermitted: 7,
  outOfMemory: 8,
  invalidResource: 9,
  memoryless: 10,
  deviceRemoved: 11,
  stackOverflow: 12,
} as const);

/**
 * Codes the addon uses for failures that have no `NSError`. Kept in sync with
 * `native/src/native_error.h`.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export const NATIVE_ERROR_CODES = Object.freeze({
  nilResult: 'ERR_METAL_NIL_RESULT',
  invalidHandle: 'ERR_METAL_INVALID_HANDLE',
  invalidArgument: 'ERR_METAL_INVALID_ARGUMENT',
  outOfRange: 'ERR_METAL_OUT_OF_RANGE',
  objcException: 'ERR_METAL_OBJC_EXCEPTION',
  notInitialized: 'ERR_METAL_NOT_INITIALIZED',
} as const);
