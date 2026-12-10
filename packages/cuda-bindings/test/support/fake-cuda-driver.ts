import { FaultPlan, HandleLedger } from '@cuda-typescript/test-kit';

import {
  CU_RESULT,
  CUDA_SUCCESS,
  type CUcontext,
  type CudaDriverApi,
  type CUdevice,
  type CUdeviceptr,
  type CUevent,
  type CUfunction,
  type CUmodule,
  type CUresult,
  type CUresultName,
  type CUstream,
  type DriverFunctionName,
  type HostFunctionPointer,
  type HostPointer,
  type NativePointer,
  type Out,
} from '../../src/index.js';

/** The native resources {@link FakeCudaDriver} tracks for leak checks. */
export type CudaResourceKind =
  'primaryContext' | 'deviceMemory' | 'hostMemory' | 'module' | 'stream' | 'event';

/** One device the fake reports. */
export interface FakeCudaDevice {
  readonly name: string;
  readonly totalMemory: number;
  /** `CUdevice_attribute` → value; an attribute not listed fails with `CUDA_ERROR_INVALID_VALUE`. */
  readonly attributes: Readonly<Record<number, number>>;
}

/** The default device: illustrative values, not copied from a real GPU. */
export const FAKE_CUDA_DEVICE: FakeCudaDevice = Object.freeze({
  name: 'Fake CUDA Device',
  totalMemory: 8 * 1024 ** 3,
  // CU_DEVICE_ATTRIBUTE_COMPUTE_CAPABILITY_MAJOR (75) and _MINOR (76).
  attributes: Object.freeze({ 75: 9, 76: 0 }),
});

const code = (name: CUresultName): CUresult => CU_RESULT.codeOf(name);
const SUCCESS = CUDA_SUCCESS;
const INVALID_VALUE = code('CUDA_ERROR_INVALID_VALUE');
const NOT_INITIALIZED = code('CUDA_ERROR_NOT_INITIALIZED');
const NO_DEVICE = code('CUDA_ERROR_NO_DEVICE');
const INVALID_DEVICE = code('CUDA_ERROR_INVALID_DEVICE');
const INVALID_IMAGE = code('CUDA_ERROR_INVALID_IMAGE');
const INVALID_CONTEXT = code('CUDA_ERROR_INVALID_CONTEXT');
const INVALID_HANDLE = code('CUDA_ERROR_INVALID_HANDLE');

/** Function handles come from their own range so they never collide with ledger handles. */
const FIRST_FUNCTION = 0x7e00_0000_1000n;

/** Writes an output parameter the way koffi does: only into an existing slot. */
const write = <T>(out: (T | null)[], value: T | null): void => {
  if (out.length > 0) out.splice(0, 1, value);
};

const encoder = new TextEncoder();

/**
 * A stateful, no-GPU {@link CudaDriverApi} for fault injection (WBS 10.5b, ADR 0010).
 *
 * - Every call goes through {@link FakeCudaDriver.faults} (a test-kit `FaultPlan`), which
 *   can fail call N of any API, or every call, with any `CUresult`, and logs every call.
 *   An injected failure skips the call's behavior: no output is written and nothing is
 *   created, as for a real failed create.
 * - Successful creates hand out unique `bigint` handles tracked in
 *   {@link FakeCudaDriver.handles} (a test-kit `HandleLedger`); destroys release them.
 *   `handles.assertClean()` proves a code path leaked nothing and freed nothing twice.
 * - Without a fault, the fake answers like a single-threaded driver with
 *   {@link FakeCudaDriver.devices}: calls before `cuInit` return
 *   `CUDA_ERROR_NOT_INITIALIZED`; calls that need a current context (`cuMemAlloc`,
 *   `cuMemHostAlloc`, `cuModuleLoadData`, `cuStreamCreate`, `cuEventCreate`, and
 *   anything on the NULL stream) return `CUDA_ERROR_INVALID_CONTEXT` without one; a
 *   destroyed or unknown stream, event, module or function returns
 *   `CUDA_ERROR_INVALID_HANDLE`; freeing unknown memory returns
 *   `CUDA_ERROR_INVALID_VALUE`. A failed destroy releases nothing.
 *
 * Not modeled: device pointers passed to copies aren't checked (they may be offsets into
 * an allocation); `cuDevicePrimaryCtxReset` doesn't destroy the context's resources;
 * streams finish at once (inject `CUDA_ERROR_NOT_READY` to fake pending work); host
 * functions are never called.
 */
export class FakeCudaDriver implements CudaDriverApi {
  /** The fault plan every call goes through. */
  public readonly faults = new FaultPlan<DriverFunctionName>({ successCode: SUCCESS });
  /** Live native handles, for leak checks. */
  public readonly handles = new HandleLedger<CudaResourceKind>();
  /**
   * What `cuDriverGetVersion` reports (`1000 * major + 10 * minor`); `null` writes nothing,
   * like a broken binding.
   */
  public driverVersion: number | null = 12080;
  /** The devices the fake reports; ordinals are indexes. */
  public devices: readonly FakeCudaDevice[] = [FAKE_CUDA_DEVICE];
  #initialized = false;
  #current: CUcontext | null = null;
  readonly #primaryContexts = new Map<CUdevice, CUcontext>();
  readonly #functionModules = new Map<bigint, bigint>();
  #nextFunction = FIRST_FUNCTION;

  /** The call log as `{ method, args }`, a shorthand for `faults.calls`. */
  public get calls(): readonly { readonly method: string; readonly args: readonly unknown[] }[] {
    return this.faults.calls.map(({ api, args }) => ({ method: api, args }));
  }

  /** The context current on the (single) calling thread. */
  public get currentContext(): CUcontext | null {
    return this.#current;
  }

  public cuInit(flags: number): CUresult {
    return this.faults.call('cuInit', [flags], () => {
      if (flags !== 0) return INVALID_VALUE;
      if (this.devices.length === 0) return NO_DEVICE;
      this.#initialized = true;
      return SUCCESS;
    });
  }
  public cuDriverGetVersion(version: Out<number>): CUresult {
    return this.faults.call('cuDriverGetVersion', [version], () => {
      if (this.driverVersion !== null) write(version, this.driverVersion);
      return SUCCESS;
    });
  }

  public cuDeviceGetCount(count: Out<number>): CUresult {
    return this.#initializedCall('cuDeviceGetCount', [count], () => {
      write(count, this.devices.length);
      return SUCCESS;
    });
  }
  public cuDeviceGet(device: Out<CUdevice>, ordinal: number): CUresult {
    return this.#deviceCall('cuDeviceGet', [device, ordinal], ordinal, () => {
      write(device, ordinal);
      return SUCCESS;
    });
  }
  public cuDeviceGetName(name: Uint8Array, length: number, device: CUdevice): CUresult {
    return this.#deviceCall('cuDeviceGetName', [name, length, device], device, (info) => {
      if (length < 1 || length > name.length) return INVALID_VALUE;
      const bytes = encoder.encode(info.name).subarray(0, length - 1);
      name.set(bytes);
      name.fill(0, bytes.length, length);
      return SUCCESS;
    });
  }
  public cuDeviceGetAttribute(value: Out<number>, attribute: number, device: CUdevice): CUresult {
    return this.#deviceCall('cuDeviceGetAttribute', [value, attribute, device], device, (info) => {
      const found = info.attributes[attribute];
      if (found === undefined) return INVALID_VALUE;
      write(value, found);
      return SUCCESS;
    });
  }
  public cuDeviceTotalMem(bytes: Out<number>, device: CUdevice): CUresult {
    return this.#deviceCall('cuDeviceTotalMem', [bytes, device], device, (info) => {
      write(bytes, info.totalMemory);
      return SUCCESS;
    });
  }

  public cuDevicePrimaryCtxRetain(context: Out<CUcontext>, device: CUdevice): CUresult {
    return this.#deviceCall('cuDevicePrimaryCtxRetain', [context, device], device, () => {
      let primary = this.#primaryContexts.get(device);
      if (primary === undefined) {
        primary = this.handles.mint('primaryContext') as CUcontext;
        this.#primaryContexts.set(device, primary);
      } else {
        this.handles.retain('primaryContext', primary);
      }
      write(context, primary);
      return SUCCESS;
    });
  }
  public cuDevicePrimaryCtxRelease(device: CUdevice): CUresult {
    return this.#deviceCall('cuDevicePrimaryCtxRelease', [device], device, () => {
      const primary = this.#primaryContexts.get(device);
      if (primary === undefined || !this.handles.release('primaryContext', primary)) {
        return INVALID_CONTEXT;
      }
      return SUCCESS;
    });
  }
  public cuDevicePrimaryCtxReset(device: CUdevice): CUresult {
    return this.#deviceCall('cuDevicePrimaryCtxReset', [device], device, () => SUCCESS);
  }
  public cuCtxSetCurrent(context: CUcontext | null): CUresult {
    return this.#initializedCall('cuCtxSetCurrent', [context], () => {
      if (context !== null && !this.handles.isLive('primaryContext', context)) {
        return INVALID_CONTEXT;
      }
      this.#current = context;
      return SUCCESS;
    });
  }
  public cuCtxGetCurrent(context: Out<CUcontext>): CUresult {
    return this.#initializedCall('cuCtxGetCurrent', [context], () => {
      write(context, this.#current);
      return SUCCESS;
    });
  }

  public cuMemAlloc(pointer: Out<CUdeviceptr>, bytes: number): CUresult {
    return this.#contextCall('cuMemAlloc', [pointer, bytes], () =>
      this.#create(pointer, 'deviceMemory', bytes),
    );
  }
  public cuMemFree(pointer: CUdeviceptr): CUresult {
    return this.#initializedCall('cuMemFree', [pointer], () =>
      this.#destroy('deviceMemory', BigInt(pointer), INVALID_VALUE),
    );
  }
  public cuMemAllocAsync(
    pointer: Out<CUdeviceptr>,
    bytes: number,
    stream: CUstream | null,
  ): CUresult {
    return this.#streamCall('cuMemAllocAsync', [pointer, bytes, stream], stream, () =>
      this.#create(pointer, 'deviceMemory', bytes),
    );
  }
  public cuMemFreeAsync(pointer: CUdeviceptr, stream: CUstream | null): CUresult {
    return this.#streamCall('cuMemFreeAsync', [pointer, stream], stream, () =>
      this.#destroy('deviceMemory', BigInt(pointer), INVALID_VALUE),
    );
  }
  public cuMemHostAlloc(pointer: Out<HostPointer>, bytes: number, flags: number): CUresult {
    return this.#contextCall('cuMemHostAlloc', [pointer, bytes, flags], () =>
      this.#create(pointer, 'hostMemory', bytes),
    );
  }
  public cuMemFreeHost(pointer: HostPointer): CUresult {
    return this.#initializedCall('cuMemFreeHost', [pointer], () =>
      this.#destroy('hostMemory', pointer, INVALID_VALUE),
    );
  }

  public cuMemcpyHtoDAsync(
    destination: CUdeviceptr,
    source: HostPointer,
    bytes: number,
    stream: CUstream | null,
  ): CUresult {
    return this.#streamCall(
      'cuMemcpyHtoDAsync',
      [destination, source, bytes, stream],
      stream,
      () => SUCCESS,
    );
  }
  public cuMemcpyDtoHAsync(
    destination: HostPointer,
    source: CUdeviceptr,
    bytes: number,
    stream: CUstream | null,
  ): CUresult {
    return this.#streamCall(
      'cuMemcpyDtoHAsync',
      [destination, source, bytes, stream],
      stream,
      () => SUCCESS,
    );
  }
  public cuMemcpyDtoDAsync(
    destination: CUdeviceptr,
    source: CUdeviceptr,
    bytes: number,
    stream: CUstream | null,
  ): CUresult {
    return this.#streamCall(
      'cuMemcpyDtoDAsync',
      [destination, source, bytes, stream],
      stream,
      () => SUCCESS,
    );
  }

  public cuModuleLoadData(module: Out<CUmodule>, image: Uint8Array): CUresult {
    return this.#contextCall('cuModuleLoadData', [module, image], () =>
      this.#create(module, 'module', image.length),
    );
  }
  public cuModuleUnload(module: CUmodule): CUresult {
    return this.#initializedCall('cuModuleUnload', [module], () =>
      this.#destroy('module', module, INVALID_HANDLE),
    );
  }
  public cuModuleGetFunction(fn: Out<CUfunction>, module: CUmodule, name: string): CUresult {
    return this.#initializedCall('cuModuleGetFunction', [fn, module, name], () => {
      if (!this.handles.isLive('module', module)) return INVALID_HANDLE;
      const handle = this.#nextFunction;
      this.#nextFunction += 0x100n;
      this.#functionModules.set(handle, module);
      write(fn, handle as CUfunction);
      return SUCCESS;
    });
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
    const args = [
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
    ];
    return this.#streamCall('cuLaunchKernel', args, stream, () => {
      const module = this.#functionModules.get(fn);
      if (module === undefined || !this.handles.isLive('module', module)) return INVALID_HANDLE;
      const dims = [gridDimX, gridDimY, gridDimZ, blockDimX, blockDimY, blockDimZ];
      return dims.every((dim) => dim >= 1) ? SUCCESS : INVALID_VALUE;
    });
  }

  public cuStreamCreate(stream: Out<CUstream>, flags: number): CUresult {
    return this.#contextCall('cuStreamCreate', [stream, flags], () =>
      this.#create(stream, 'stream'),
    );
  }
  public cuStreamDestroy(stream: CUstream): CUresult {
    return this.#initializedCall('cuStreamDestroy', [stream], () =>
      this.#destroy('stream', stream, INVALID_HANDLE),
    );
  }
  public cuStreamQuery(stream: CUstream | null): CUresult {
    return this.#streamCall('cuStreamQuery', [stream], stream, () => SUCCESS);
  }
  public cuStreamWaitEvent(stream: CUstream | null, event: CUevent, flags: number): CUresult {
    return this.#streamCall('cuStreamWaitEvent', [stream, event, flags], stream, () =>
      this.#liveOr('event', event),
    );
  }

  public cuEventCreate(event: Out<CUevent>, flags: number): CUresult {
    return this.#contextCall('cuEventCreate', [event, flags], () => this.#create(event, 'event'));
  }
  public cuEventDestroy(event: CUevent): CUresult {
    return this.#initializedCall('cuEventDestroy', [event], () =>
      this.#destroy('event', event, INVALID_HANDLE),
    );
  }
  public cuEventRecord(event: CUevent, stream: CUstream | null): CUresult {
    return this.#streamCall('cuEventRecord', [event, stream], stream, () =>
      this.#liveOr('event', event),
    );
  }
  public cuEventQuery(event: CUevent): CUresult {
    return this.#initializedCall('cuEventQuery', [event], () => this.#liveOr('event', event));
  }
  public cuEventSynchronize(event: CUevent): CUresult {
    return this.#initializedCall('cuEventSynchronize', [event], () => this.#liveOr('event', event));
  }

  public cuLaunchHostFunc(
    stream: CUstream | null,
    fn: HostFunctionPointer,
    userData: NativePointer | null,
  ): CUresult {
    return this.#streamCall('cuLaunchHostFunc', [stream, fn, userData], stream, () => SUCCESS);
  }

  /** Every call except `cuInit` and `cuDriverGetVersion` needs `cuInit` first. */
  #initializedCall(
    api: DriverFunctionName,
    args: readonly unknown[],
    run: () => CUresult,
  ): CUresult {
    return this.faults.call(api, args, () => (this.#initialized ? run() : NOT_INITIALIZED));
  }

  #deviceCall(
    api: DriverFunctionName,
    args: readonly unknown[],
    device: CUdevice,
    run: (info: FakeCudaDevice) => CUresult,
  ): CUresult {
    return this.#initializedCall(api, args, () => {
      const info = this.devices[device];
      return info === undefined ? INVALID_DEVICE : run(info);
    });
  }

  /** A call that uses the calling thread's current context. */
  #contextCall(api: DriverFunctionName, args: readonly unknown[], run: () => CUresult): CUresult {
    return this.#initializedCall(api, args, () =>
      this.#hasCurrentContext() ? run() : INVALID_CONTEXT,
    );
  }

  /** A stream-ordered call: an explicit stream must be live; NULL uses the current context. */
  #streamCall(
    api: DriverFunctionName,
    args: readonly unknown[],
    stream: CUstream | null,
    run: () => CUresult,
  ): CUresult {
    return this.#initializedCall(api, args, () => {
      if (stream === null) return this.#hasCurrentContext() ? run() : INVALID_CONTEXT;
      return this.handles.isLive('stream', stream) ? run() : INVALID_HANDLE;
    });
  }

  #hasCurrentContext(): boolean {
    return this.#current !== null && this.handles.isLive('primaryContext', this.#current);
  }

  /** Mints a handle into `out`; a zero-size allocation or empty image is rejected first. */
  #create(out: (bigint | number | null)[], kind: CudaResourceKind, size?: number): CUresult {
    if (size === 0) return kind === 'module' ? INVALID_IMAGE : INVALID_VALUE;
    write(out, this.handles.mint(kind));
    return SUCCESS;
  }

  #destroy(kind: CudaResourceKind, handle: bigint, invalid: CUresult): CUresult {
    return this.handles.release(kind, handle) ? SUCCESS : invalid;
  }

  #liveOr(kind: CudaResourceKind, handle: bigint): CUresult {
    return this.handles.isLive(kind, handle) ? SUCCESS : INVALID_HANDLE;
  }
}
