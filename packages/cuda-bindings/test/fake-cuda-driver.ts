import type {
  CUcontext,
  CudaDriverApi,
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
} from '../src/index.js';

/**
 * A no-GPU {@link CudaDriverApi} for tests: every call is recorded and returns
 * `results[method]` (default `CUDA_SUCCESS`). Because it `implements` the interface,
 * the compiler keeps its methods in step with the interface; the declaration-table
 * test compares it against `DRIVER_DECLARATIONS`.
 */
export class FakeCudaDriver implements CudaDriverApi {
  public readonly calls: { readonly method: string; readonly args: readonly unknown[] }[] = [];
  public readonly results: Partial<Record<keyof CudaDriverApi, CUresult>> = {};

  public cuInit(flags: number): CUresult {
    return this.#record('cuInit', [flags]);
  }
  public cuDriverGetVersion(version: Out<number>): CUresult {
    return this.#record('cuDriverGetVersion', [version]);
  }
  public cuDeviceGetCount(count: Out<number>): CUresult {
    return this.#record('cuDeviceGetCount', [count]);
  }
  public cuDeviceGet(device: Out<CUdevice>, ordinal: number): CUresult {
    return this.#record('cuDeviceGet', [device, ordinal]);
  }
  public cuDeviceGetName(name: Uint8Array, length: number, device: CUdevice): CUresult {
    return this.#record('cuDeviceGetName', [name, length, device]);
  }
  public cuDeviceGetAttribute(value: Out<number>, attribute: number, device: CUdevice): CUresult {
    return this.#record('cuDeviceGetAttribute', [value, attribute, device]);
  }
  public cuDeviceTotalMem(bytes: Out<number>, device: CUdevice): CUresult {
    return this.#record('cuDeviceTotalMem', [bytes, device]);
  }
  public cuDevicePrimaryCtxRetain(context: Out<CUcontext>, device: CUdevice): CUresult {
    return this.#record('cuDevicePrimaryCtxRetain', [context, device]);
  }
  public cuDevicePrimaryCtxRelease(device: CUdevice): CUresult {
    return this.#record('cuDevicePrimaryCtxRelease', [device]);
  }
  public cuDevicePrimaryCtxReset(device: CUdevice): CUresult {
    return this.#record('cuDevicePrimaryCtxReset', [device]);
  }
  public cuCtxSetCurrent(context: CUcontext | null): CUresult {
    return this.#record('cuCtxSetCurrent', [context]);
  }
  public cuCtxGetCurrent(context: Out<CUcontext | null>): CUresult {
    return this.#record('cuCtxGetCurrent', [context]);
  }
  public cuMemAlloc(pointer: Out<CUdeviceptr>, bytes: number): CUresult {
    return this.#record('cuMemAlloc', [pointer, bytes]);
  }
  public cuMemFree(pointer: CUdeviceptr): CUresult {
    return this.#record('cuMemFree', [pointer]);
  }
  public cuMemAllocAsync(
    pointer: Out<CUdeviceptr>,
    bytes: number,
    stream: CUstream | null,
  ): CUresult {
    return this.#record('cuMemAllocAsync', [pointer, bytes, stream]);
  }
  public cuMemFreeAsync(pointer: CUdeviceptr, stream: CUstream | null): CUresult {
    return this.#record('cuMemFreeAsync', [pointer, stream]);
  }
  public cuMemHostAlloc(pointer: Out<HostPointer>, bytes: number, flags: number): CUresult {
    return this.#record('cuMemHostAlloc', [pointer, bytes, flags]);
  }
  public cuMemFreeHost(pointer: HostPointer): CUresult {
    return this.#record('cuMemFreeHost', [pointer]);
  }
  public cuMemcpyHtoDAsync(
    destination: CUdeviceptr,
    source: HostPointer,
    bytes: number,
    stream: CUstream | null,
  ): CUresult {
    return this.#record('cuMemcpyHtoDAsync', [destination, source, bytes, stream]);
  }
  public cuMemcpyDtoHAsync(
    destination: HostPointer,
    source: CUdeviceptr,
    bytes: number,
    stream: CUstream | null,
  ): CUresult {
    return this.#record('cuMemcpyDtoHAsync', [destination, source, bytes, stream]);
  }
  public cuMemcpyDtoDAsync(
    destination: CUdeviceptr,
    source: CUdeviceptr,
    bytes: number,
    stream: CUstream | null,
  ): CUresult {
    return this.#record('cuMemcpyDtoDAsync', [destination, source, bytes, stream]);
  }
  public cuModuleLoadData(module: Out<CUmodule>, image: Uint8Array): CUresult {
    return this.#record('cuModuleLoadData', [module, image]);
  }
  public cuModuleUnload(module: CUmodule): CUresult {
    return this.#record('cuModuleUnload', [module]);
  }
  public cuModuleGetFunction(fn: Out<CUfunction>, module: CUmodule, name: string): CUresult {
    return this.#record('cuModuleGetFunction', [fn, module, name]);
  }
  public cuLaunchKernel(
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
  ): CUresult {
    return this.#record('cuLaunchKernel', [
      fn,
      gridDimX,
      gridDimY,
      gridDimZ,
      blockDimX,
      blockDimY,
      blockDimZ,
      sharedMemBytes,
      stream,
      kernelParams,
      extra,
    ]);
  }
  public cuStreamCreate(stream: Out<CUstream>, flags: number): CUresult {
    return this.#record('cuStreamCreate', [stream, flags]);
  }
  public cuStreamDestroy(stream: CUstream): CUresult {
    return this.#record('cuStreamDestroy', [stream]);
  }
  public cuStreamQuery(stream: CUstream | null): CUresult {
    return this.#record('cuStreamQuery', [stream]);
  }
  public cuStreamWaitEvent(stream: CUstream | null, event: CUevent, flags: number): CUresult {
    return this.#record('cuStreamWaitEvent', [stream, event, flags]);
  }
  public cuEventCreate(event: Out<CUevent>, flags: number): CUresult {
    return this.#record('cuEventCreate', [event, flags]);
  }
  public cuEventDestroy(event: CUevent): CUresult {
    return this.#record('cuEventDestroy', [event]);
  }
  public cuEventRecord(event: CUevent, stream: CUstream | null): CUresult {
    return this.#record('cuEventRecord', [event, stream]);
  }
  public cuEventQuery(event: CUevent): CUresult {
    return this.#record('cuEventQuery', [event]);
  }
  public cuEventSynchronize(event: CUevent): CUresult {
    return this.#record('cuEventSynchronize', [event]);
  }
  public cuLaunchHostFunc(
    stream: CUstream | null,
    fn: HostFunctionPointer,
    userData: NativePointer | null,
  ): CUresult {
    return this.#record('cuLaunchHostFunc', [stream, fn, userData]);
  }

  #record(method: keyof CudaDriverApi, args: readonly unknown[]): CUresult {
    this.calls.push({ method, args });
    return this.results[method] ?? 0;
  }
}
