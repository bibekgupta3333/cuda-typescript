import type {
  CUcontext,
  CUdevice,
  CUdeviceptr,
  CUevent,
  CUfunction,
  CUmodule,
  CUresult,
  CUstream,
  HostFunctionPointer,
  HostPointer,
  NativePointer,
  Out,
} from './driver-types.js';

/**
 * The CUDA Driver API subset this library uses (WBS 3.2a), 1:1 with the C functions.
 *
 * Every method returns the raw `CUresult`; pass it to `check()` (or branch on
 * `CUDA_ERROR_NOT_READY` first for the query calls). Method names are the API names
 * from `cuda.h`; the exported symbol each one binds (for example `cuMemAlloc_v2`) is in
 * `DRIVER_DECLARATIONS`.
 *
 * Threading rules (ADR 0009):
 *
 * - Calls on an explicit stream, event, module or function take their context from it.
 *   Every other call needs the right context current on the calling thread
 *   (`cuCtxSetCurrent`).
 * - Methods marked **may block** can wait for GPU work or run long host work (PTX JIT).
 *   On a thread that runs user JS, call one only when the wait is known to be bounded
 *   (for example `cuMemFree` after every last-use event has completed, ADR 0009);
 *   otherwise use a dedicated worker (ADR 0009 option B). `cuEventSynchronize` always
 *   waits and is worker-only.
 */
export interface CudaDriverApi {
  /** Initializes the driver. `flags` must be 0. */
  cuInit(flags: number): CUresult;
  /** Writes the driver's CUDA version (for example 12040 for 12.4). */
  cuDriverGetVersion(version: Out<number>): CUresult;

  /** Writes the number of CUDA devices. */
  cuDeviceGetCount(count: Out<number>): CUresult;
  /** Writes the device handle for an ordinal. */
  cuDeviceGet(device: Out<CUdevice>, ordinal: number): CUresult;
  /** Writes the NUL-terminated device name into `name` (at most `length` bytes). */
  cuDeviceGetName(name: Uint8Array, length: number, device: CUdevice): CUresult;
  /** Writes a `CUdevice_attribute` value. */
  cuDeviceGetAttribute(value: Out<number>, attribute: number, device: CUdevice): CUresult;
  /** Writes the device memory size in bytes. */
  cuDeviceTotalMem(bytes: Out<number>, device: CUdevice): CUresult;

  /** Retains the device's primary context and writes it. Pair with `cuDevicePrimaryCtxRelease`. */
  cuDevicePrimaryCtxRetain(context: Out<CUcontext>, device: CUdevice): CUresult;
  /** Releases one retain of the primary context. */
  cuDevicePrimaryCtxRelease(device: CUdevice): CUresult;
  /**
   * **May block:** destroys the primary context's resources, waiting for its work; used
   * for `device.reset()` (WBS 3.9).
   */
  cuDevicePrimaryCtxReset(device: CUdevice): CUresult;
  /** Makes `context` current on the calling thread (`null` unsets it). */
  cuCtxSetCurrent(context: CUcontext | null): CUresult;
  /** Writes the calling thread's current context (`null` if none; `Out` allows it). */
  cuCtxGetCurrent(context: Out<CUcontext>): CUresult;

  /** Allocates `bytes` of device memory. Needs a current context. */
  cuMemAlloc(pointer: Out<CUdeviceptr>, bytes: number): CUresult;
  /** **May block:** frees device memory; may synchronize the context (ADR 0009, S1 question 4). */
  cuMemFree(pointer: CUdeviceptr): CUresult;
  /** Allocates device memory in stream order (memory pools). */
  cuMemAllocAsync(pointer: Out<CUdeviceptr>, bytes: number, stream: CUstream | null): CUresult;
  /** Frees device memory in stream order; `CUDA_ERROR_NOT_SUPPORTED` without memory pools. */
  cuMemFreeAsync(pointer: CUdeviceptr, stream: CUstream | null): CUresult;
  /** Allocates page-locked host memory (`CU_MEMHOSTALLOC_*` flags). Needs a current context. */
  cuMemHostAlloc(pointer: Out<HostPointer>, bytes: number, flags: number): CUresult;
  /** **May block:** frees memory from `cuMemHostAlloc`; may synchronize the context. */
  cuMemFreeHost(pointer: HostPointer): CUresult;

  /** Copies pinned host memory to the device in stream order. */
  cuMemcpyHtoDAsync(
    destination: CUdeviceptr,
    source: HostPointer,
    bytes: number,
    stream: CUstream | null,
  ): CUresult;
  /** Copies device memory to pinned host memory in stream order. */
  cuMemcpyDtoHAsync(
    destination: HostPointer,
    source: CUdeviceptr,
    bytes: number,
    stream: CUstream | null,
  ): CUresult;
  /** Copies device memory to device memory in stream order. */
  cuMemcpyDtoDAsync(
    destination: CUdeviceptr,
    source: CUdeviceptr,
    bytes: number,
    stream: CUstream | null,
  ): CUresult;

  /**
   * **May block:** loads a module from a CUBIN, fatbin or NUL-terminated PTX image. Needs a
   * current context. PTX is JIT-compiled here and can take long (ADR 0009, WBS 3.3).
   */
  cuModuleLoadData(module: Out<CUmodule>, image: Uint8Array): CUresult;
  /** Unloads a module. */
  cuModuleUnload(module: CUmodule): CUresult;
  /** Writes the kernel named `name` (a mangled or `extern "C"` name). */
  cuModuleGetFunction(fn: Out<CUfunction>, module: CUmodule, name: string): CUresult;

  /**
   * Enqueues a kernel. `kernelParams` points to an array of pointers to each argument
   * (packed by the backend, WBS 3.6); `extra` is unused (`null`).
   */
  cuLaunchKernel(
    fn: CUfunction,
    gridDimX: number,
    gridDimY: number,
    gridDimZ: number,
    blockDimX: number,
    blockDimY: number,
    blockDimZ: number,
    sharedMemBytes: number,
    stream: CUstream | null,
    kernelParams: NativePointer | null,
    extra: NativePointer | null,
  ): CUresult;

  /** Creates a stream (`CU_STREAM_*` flags). Needs a current context. */
  cuStreamCreate(stream: Out<CUstream>, flags: number): CUresult;
  /** Destroys a stream; the driver defers the release until its work completes. */
  cuStreamDestroy(stream: CUstream): CUresult;
  /** `CUDA_SUCCESS` if all work is done, `CUDA_ERROR_NOT_READY` if not. Doesn't block. */
  cuStreamQuery(stream: CUstream | null): CUresult;
  /** Makes later work on `stream` wait for `event` (`CU_EVENT_WAIT_*` flags). Doesn't block. */
  cuStreamWaitEvent(stream: CUstream | null, event: CUevent, flags: number): CUresult;

  /** Creates an event (`CU_EVENT_*` flags). Needs a current context. */
  cuEventCreate(event: Out<CUevent>, flags: number): CUresult;
  /** Destroys an event. */
  cuEventDestroy(event: CUevent): CUresult;
  /** Records an event in stream order. */
  cuEventRecord(event: CUevent, stream: CUstream | null): CUresult;
  /**
   * `CUDA_SUCCESS` if the recorded work is done, `CUDA_ERROR_NOT_READY` if not, or the
   * error of the failed work (ADR 0009 checks errors here). Doesn't block.
   */
  cuEventQuery(event: CUevent): CUresult;
  /** **May block (always waits):** waits for the recorded work. Worker threads only (ADR 0009 option B). */
  cuEventSynchronize(event: CUevent): CUresult;

  /**
   * Enqueues a host function. It isn't called after a context error (ADR 0009), and it
   * must not call CUDA or block.
   */
  cuLaunchHostFunc(
    stream: CUstream | null,
    fn: HostFunctionPointer,
    userData: NativePointer | null,
  ): CUresult;
}
