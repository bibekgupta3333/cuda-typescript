import {
  check,
  type CUcontext,
  type CUdeviceptr,
  type CUevent,
  type CUfunction,
  type CUmodule,
  type CUresult,
  type CUstream,
  type DriverFunctionName,
  type HostFunctionPointer,
  type HostPointer,
  type Out,
} from '../src/index.js';
import { type CudaResourceKind, FakeCudaDriver } from './support/index.js';

/** Reads an output parameter that a successful call must have written. */
export const written = <T>(out: Out<T>): T => {
  const [value] = out;
  if (value === null) throw new Error('output parameter not written');
  return value;
};

/** A driver with one of each resource, created through `check()` as a backend would. */
export interface DriverFixture {
  readonly driver: FakeCudaDriver;
  readonly context: CUcontext;
  readonly stream: CUstream;
  readonly event: CUevent;
  readonly module: CUmodule;
  readonly fn: CUfunction;
  readonly devicePointer: CUdeviceptr;
  readonly hostPointer: HostPointer;
}

/** `cuInit`, retain and set the primary context, then create one of each resource. */
export const createFixture = (driver = new FakeCudaDriver()): DriverFixture => {
  check(driver.cuInit(0), 'cuInit');
  const context: Out<CUcontext> = [null];
  check(driver.cuDevicePrimaryCtxRetain(context, 0), 'cuDevicePrimaryCtxRetain');
  check(driver.cuCtxSetCurrent(written(context)), 'cuCtxSetCurrent');
  const stream: Out<CUstream> = [null];
  check(driver.cuStreamCreate(stream, 0), 'cuStreamCreate');
  const event: Out<CUevent> = [null];
  check(driver.cuEventCreate(event, 0), 'cuEventCreate');
  const module: Out<CUmodule> = [null];
  check(driver.cuModuleLoadData(module, new Uint8Array([1, 2, 3, 0])), 'cuModuleLoadData');
  const fn: Out<CUfunction> = [null];
  check(driver.cuModuleGetFunction(fn, written(module), 'kernel'), 'cuModuleGetFunction');
  const devicePointer: Out<CUdeviceptr> = [null];
  check(driver.cuMemAlloc(devicePointer, 1024), 'cuMemAlloc');
  const hostPointer: Out<HostPointer> = [null];
  check(driver.cuMemHostAlloc(hostPointer, 1024, 0), 'cuMemHostAlloc');
  return {
    driver,
    context: written(context),
    stream: written(stream),
    event: written(event),
    module: written(module),
    fn: written(fn),
    devicePointer: written(devicePointer),
    hostPointer: written(hostPointer),
  };
};

/**
 * Releases every fixture resource that is still live, in reverse creation order, so a
 * test that destroyed one itself doesn't double-free it.
 */
export const releaseFixture = (fixture: DriverFixture): void => {
  const { driver } = fixture;
  const live = (kind: CudaResourceKind, handle: bigint): boolean =>
    driver.handles.isLive(kind, handle);
  if (live('hostMemory', fixture.hostPointer)) {
    check(driver.cuMemFreeHost(fixture.hostPointer), 'cuMemFreeHost');
  }
  if (live('deviceMemory', BigInt(fixture.devicePointer))) {
    check(driver.cuMemFree(fixture.devicePointer), 'cuMemFree');
  }
  if (live('module', fixture.module))
    check(driver.cuModuleUnload(fixture.module), 'cuModuleUnload');
  if (live('event', fixture.event)) check(driver.cuEventDestroy(fixture.event), 'cuEventDestroy');
  if (live('stream', fixture.stream))
    check(driver.cuStreamDestroy(fixture.stream), 'cuStreamDestroy');
  check(driver.cuCtxSetCurrent(null), 'cuCtxSetCurrent');
  check(driver.cuDevicePrimaryCtxRelease(0), 'cuDevicePrimaryCtxRelease');
};

/** A valid call of one API against a fixture; `out` makes an output slot to check later. */
export type FixtureCall = (fixture: DriverFixture, out: <T>() => Out<T>) => CUresult;

const HOST_FUNCTION = 0x7d00_0000_1000n as HostFunctionPointer;

/**
 * One valid call per Driver API function. `satisfies` makes the compiler reject a
 * missing or extra entry, so a new binding can't skip the fault-injection matrix.
 */
export const VALID_CALLS = {
  cuInit: ({ driver }) => driver.cuInit(0),
  cuDriverGetVersion: ({ driver }, out) => driver.cuDriverGetVersion(out()),
  cuDeviceGetCount: ({ driver }, out) => driver.cuDeviceGetCount(out()),
  cuDeviceGet: ({ driver }, out) => driver.cuDeviceGet(out(), 0),
  cuDeviceGetName: ({ driver }) => driver.cuDeviceGetName(new Uint8Array(64), 64, 0),
  cuDeviceGetAttribute: ({ driver }, out) => driver.cuDeviceGetAttribute(out(), 75, 0),
  cuDeviceTotalMem: ({ driver }, out) => driver.cuDeviceTotalMem(out(), 0),
  cuDevicePrimaryCtxRetain: ({ driver }, out) => driver.cuDevicePrimaryCtxRetain(out(), 0),
  cuDevicePrimaryCtxRelease: ({ driver }) => driver.cuDevicePrimaryCtxRelease(0),
  cuDevicePrimaryCtxReset: ({ driver }) => driver.cuDevicePrimaryCtxReset(0),
  cuCtxSetCurrent: ({ driver, context }) => driver.cuCtxSetCurrent(context),
  cuCtxGetCurrent: ({ driver }, out) => driver.cuCtxGetCurrent(out()),
  cuMemAlloc: ({ driver }, out) => driver.cuMemAlloc(out(), 256),
  cuMemFree: ({ driver, devicePointer }) => driver.cuMemFree(devicePointer),
  cuMemAllocAsync: ({ driver, stream }, out) => driver.cuMemAllocAsync(out(), 256, stream),
  cuMemFreeAsync: ({ driver, devicePointer, stream }) =>
    driver.cuMemFreeAsync(devicePointer, stream),
  cuMemHostAlloc: ({ driver }, out) => driver.cuMemHostAlloc(out(), 256, 1),
  cuMemFreeHost: ({ driver, hostPointer }) => driver.cuMemFreeHost(hostPointer),
  cuMemcpyHtoDAsync: ({ driver, devicePointer, hostPointer, stream }) =>
    driver.cuMemcpyHtoDAsync(devicePointer, hostPointer, 256, stream),
  cuMemcpyDtoHAsync: ({ driver, devicePointer, hostPointer, stream }) =>
    driver.cuMemcpyDtoHAsync(hostPointer, devicePointer, 256, stream),
  cuMemcpyDtoDAsync: ({ driver, devicePointer, stream }) =>
    driver.cuMemcpyDtoDAsync(devicePointer, devicePointer, 256, stream),
  cuModuleLoadData: ({ driver }, out) => driver.cuModuleLoadData(out(), new Uint8Array([1, 0])),
  cuModuleUnload: ({ driver, module }) => driver.cuModuleUnload(module),
  cuModuleGetFunction: ({ driver, module }, out) =>
    driver.cuModuleGetFunction(out(), module, 'kernel'),
  cuLaunchKernel: ({ driver, fn, stream }) =>
    driver.cuLaunchKernel(fn, 1, 1, 1, 32, 1, 1, 0, stream, null, null),
  cuStreamCreate: ({ driver }, out) => driver.cuStreamCreate(out(), 0),
  cuStreamDestroy: ({ driver, stream }) => driver.cuStreamDestroy(stream),
  cuStreamQuery: ({ driver, stream }) => driver.cuStreamQuery(stream),
  cuStreamWaitEvent: ({ driver, stream, event }) => driver.cuStreamWaitEvent(stream, event, 0),
  cuEventCreate: ({ driver }, out) => driver.cuEventCreate(out(), 0),
  cuEventDestroy: ({ driver, event }) => driver.cuEventDestroy(event),
  cuEventRecord: ({ driver, event, stream }) => driver.cuEventRecord(event, stream),
  cuEventQuery: ({ driver, event }) => driver.cuEventQuery(event),
  cuEventSynchronize: ({ driver, event }) => driver.cuEventSynchronize(event),
  cuLaunchHostFunc: ({ driver, stream }) => driver.cuLaunchHostFunc(stream, HOST_FUNCTION, null),
} satisfies Record<DriverFunctionName, FixtureCall>;
