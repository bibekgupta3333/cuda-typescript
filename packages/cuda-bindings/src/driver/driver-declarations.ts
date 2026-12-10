import type { CudaDriverApi } from './cuda-driver-api.js';

/**
 * koffi declarations for the Driver API (WBS 3.2a). Pure data: the loader in
 * `driver.native.ts` feeds it to koffi without adding logic.
 *
 * Symbols are the exported names `cuda.h` maps each API to for CUDA 12 and 13 (the
 * `_v2` ABI where one exists), as listed in NVIDIA cuda-python commit c38bf5e,
 * `cuda_bindings_13/cuda/bindings/_internal/driver_linux.pyx`. cuda-python resolves
 * them through `cuGetProcAddress`; we bind the exported symbols directly, like a C
 * program linked against `cuda.h` (verified on hardware in WBS 3.2b).
 */

/** One bound function. */
export interface DriverDeclaration {
  /** A koffi prototype string; its function name is the exported symbol. */
  readonly signature: string;
  /**
   * May wait for GPU work or run long host work. Call it on a JS thread only when the wait
   * is known to be bounded; otherwise use a worker (ADR 0009).
   */
  readonly mayBlock: boolean;
}

/** Named types the signatures use, declared with koffi before any function. */
export interface DriverTypeDeclarations {
  /** Name → existing koffi type (`koffi.alias`). */
  readonly aliases: Readonly<Record<string, string>>;
  /** Handle name → opaque struct name (`koffi.pointer(name, koffi.opaque(struct))`). */
  readonly handles: Readonly<Record<string, string>>;
  /** Callback prototypes (`koffi.proto`). */
  readonly prototypes: readonly string[];
}

/** The types used by {@link DRIVER_DECLARATIONS}, mirroring `cuda.h`. */
export const DRIVER_TYPES: DriverTypeDeclarations = Object.freeze({
  aliases: Object.freeze({
    CUresult: 'int',
    CUdevice: 'int',
    CUdevice_attribute: 'int',
    CUdeviceptr: 'uint64_t',
  }),
  handles: Object.freeze({
    CUcontext: 'CUctx_st',
    CUmodule: 'CUmod_st',
    CUfunction: 'CUfunc_st',
    CUstream: 'CUstream_st',
    CUevent: 'CUevent_st',
  }),
  prototypes: Object.freeze(['void CUhostFn(void *userData)']),
});

const call = (signature: string): DriverDeclaration =>
  Object.freeze({ signature, mayBlock: false });
const mayBlockCall = (signature: string): DriverDeclaration =>
  Object.freeze({ signature, mayBlock: true });

/**
 * One declaration per {@link CudaDriverApi} method; `satisfies` makes the compiler
 * reject a missing or extra entry.
 */
export const DRIVER_DECLARATIONS = Object.freeze({
  cuInit: call('CUresult cuInit(unsigned int flags)'),
  cuDriverGetVersion: call('CUresult cuDriverGetVersion(_Out_ int *driverVersion)'),

  cuDeviceGetCount: call('CUresult cuDeviceGetCount(_Out_ int *count)'),
  cuDeviceGet: call('CUresult cuDeviceGet(_Out_ CUdevice *device, int ordinal)'),
  cuDeviceGetName: call('CUresult cuDeviceGetName(_Out_ uint8_t *name, int len, CUdevice dev)'),
  cuDeviceGetAttribute: call(
    'CUresult cuDeviceGetAttribute(_Out_ int *pi, CUdevice_attribute attrib, CUdevice dev)',
  ),
  cuDeviceTotalMem: call('CUresult cuDeviceTotalMem_v2(_Out_ size_t *bytes, CUdevice dev)'),

  cuDevicePrimaryCtxRetain: call(
    'CUresult cuDevicePrimaryCtxRetain(_Out_ CUcontext *pctx, CUdevice dev)',
  ),
  cuDevicePrimaryCtxRelease: call('CUresult cuDevicePrimaryCtxRelease_v2(CUdevice dev)'),
  cuDevicePrimaryCtxReset: mayBlockCall('CUresult cuDevicePrimaryCtxReset_v2(CUdevice dev)'),
  cuCtxSetCurrent: call('CUresult cuCtxSetCurrent(CUcontext ctx)'),
  cuCtxGetCurrent: call('CUresult cuCtxGetCurrent(_Out_ CUcontext *pctx)'),

  cuMemAlloc: call('CUresult cuMemAlloc_v2(_Out_ CUdeviceptr *dptr, size_t bytesize)'),
  cuMemFree: mayBlockCall('CUresult cuMemFree_v2(CUdeviceptr dptr)'),
  cuMemAllocAsync: call(
    'CUresult cuMemAllocAsync(_Out_ CUdeviceptr *dptr, size_t bytesize, CUstream hStream)',
  ),
  cuMemFreeAsync: call('CUresult cuMemFreeAsync(CUdeviceptr dptr, CUstream hStream)'),
  cuMemHostAlloc: call(
    'CUresult cuMemHostAlloc(_Out_ void **pp, size_t bytesize, unsigned int Flags)',
  ),
  cuMemFreeHost: mayBlockCall('CUresult cuMemFreeHost(void *p)'),

  cuMemcpyHtoDAsync: call(
    'CUresult cuMemcpyHtoDAsync_v2(CUdeviceptr dstDevice, const void *srcHost, size_t ByteCount, CUstream hStream)',
  ),
  cuMemcpyDtoHAsync: call(
    'CUresult cuMemcpyDtoHAsync_v2(void *dstHost, CUdeviceptr srcDevice, size_t ByteCount, CUstream hStream)',
  ),
  cuMemcpyDtoDAsync: call(
    'CUresult cuMemcpyDtoDAsync_v2(CUdeviceptr dstDevice, CUdeviceptr srcDevice, size_t ByteCount, CUstream hStream)',
  ),

  cuModuleLoadData: mayBlockCall(
    'CUresult cuModuleLoadData(_Out_ CUmodule *module, const void *image)',
  ),
  cuModuleUnload: call('CUresult cuModuleUnload(CUmodule hmod)'),
  cuModuleGetFunction: call(
    'CUresult cuModuleGetFunction(_Out_ CUfunction *hfunc, CUmodule hmod, const char *name)',
  ),

  cuLaunchKernel: call(
    'CUresult cuLaunchKernel(CUfunction f, unsigned int gridDimX, unsigned int gridDimY, unsigned int gridDimZ, unsigned int blockDimX, unsigned int blockDimY, unsigned int blockDimZ, unsigned int sharedMemBytes, CUstream hStream, void **kernelParams, void **extra)',
  ),

  cuStreamCreate: call('CUresult cuStreamCreate(_Out_ CUstream *phStream, unsigned int Flags)'),
  cuStreamDestroy: call('CUresult cuStreamDestroy_v2(CUstream hStream)'),
  cuStreamQuery: call('CUresult cuStreamQuery(CUstream hStream)'),
  cuStreamWaitEvent: call(
    'CUresult cuStreamWaitEvent(CUstream hStream, CUevent hEvent, unsigned int Flags)',
  ),

  cuEventCreate: call('CUresult cuEventCreate(_Out_ CUevent *phEvent, unsigned int Flags)'),
  cuEventDestroy: call('CUresult cuEventDestroy_v2(CUevent hEvent)'),
  cuEventRecord: call('CUresult cuEventRecord(CUevent hEvent, CUstream hStream)'),
  cuEventQuery: call('CUresult cuEventQuery(CUevent hEvent)'),
  cuEventSynchronize: mayBlockCall('CUresult cuEventSynchronize(CUevent hEvent)'),

  // The 3-argument API from CUDA 10. CUDA 13.2 added cuLaunchHostFunc_v2, a different
  // 4-argument API; it isn't used here.
  cuLaunchHostFunc: call(
    'CUresult cuLaunchHostFunc(CUstream hStream, CUhostFn *fn, void *userData)',
  ),
} satisfies Record<keyof CudaDriverApi, DriverDeclaration>);

/** A {@link CudaDriverApi} method name. */
export type DriverFunctionName = keyof typeof DRIVER_DECLARATIONS;

/**
 * The exported symbol a declaration binds, for example `cuMemAlloc_v2`. Works for
 * any koffi prototype string (Driver API and NVRTC tables).
 */
export const symbolOf = (declaration: { readonly signature: string }): string => {
  const match = /^\s*[\w ]+?\s+\**\s*(\w+)\s*\(/.exec(declaration.signature);
  if (match?.[1] === undefined) throw new SyntaxError(`Bad signature: ${declaration.signature}`);
  return match[1];
};
