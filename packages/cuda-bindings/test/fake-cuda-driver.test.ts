import { HandleLeakError } from '@cuda-typescript/test-kit';
import { describe, expect, it } from 'vitest';

import {
  CU_RESULT,
  CUDA_SUCCESS,
  DRIVER_DECLARATIONS,
  type CUcontext,
  type CUdeviceptr,
  type CUevent,
  type CUfunction,
  type CUmodule,
  type CUresultName,
  type CUstream,
  type DriverFunctionName,
  type Out,
} from '../src/index.js';
import { createFixture, releaseFixture, VALID_CALLS, written } from './driver-fixture.js';
import { FAKE_CUDA_DEVICE, FakeCudaDriver } from './support/index.js';

const code = (name: CUresultName): number => CU_RESULT.codeOf(name);
const nameOf = (result: number): string | undefined => CU_RESULT.byCode(result)?.name;

// The fake must behave like a driver, or fault-injection tests built on it prove nothing.
describe('FakeCudaDriver', () => {
  it.each(Object.keys(DRIVER_DECLARATIONS) as DriverFunctionName[])(
    '%s succeeds with valid arguments and writes its outputs',
    (api) => {
      const fixture = createFixture();
      const outs: Out<unknown>[] = [];
      const result = VALID_CALLS[api](fixture, <T>() => {
        const out: Out<T> = [null];
        outs.push(out);
        return out;
      });
      expect(nameOf(result)).toBe('CUDA_SUCCESS');
      // cuCtxGetCurrent may legitimately write NULL; here a context is current.
      expect(outs.every(([value]) => value !== null)).toBe(true);
    },
  );

  it('creates and releases a full fixture without leaks', () => {
    const fixture = createFixture();
    expect(fixture.driver.handles.live().map(({ kind }) => kind)).toEqual([
      'primaryContext',
      'stream',
      'event',
      'module',
      'deviceMemory',
      'hostMemory',
    ]);
    releaseFixture(fixture);
    expect(() => {
      fixture.driver.handles.assertClean();
    }).not.toThrow();
  });

  it('answers CUDA_ERROR_NOT_INITIALIZED before cuInit, except cuDriverGetVersion', () => {
    const driver = new FakeCudaDriver();
    const version: Out<number> = [null];
    expect(driver.cuDriverGetVersion(version)).toBe(CUDA_SUCCESS);
    expect(version).toEqual([12080]);
    const count: Out<number> = [null];
    expect(nameOf(driver.cuDeviceGetCount(count))).toBe('CUDA_ERROR_NOT_INITIALIZED');
    expect(count).toEqual([null]);
  });

  it('rejects cuInit flags and reports a host without devices', () => {
    const driver = new FakeCudaDriver();
    expect(nameOf(driver.cuInit(1))).toBe('CUDA_ERROR_INVALID_VALUE');
    driver.devices = [];
    expect(nameOf(driver.cuInit(0))).toBe('CUDA_ERROR_NO_DEVICE');
  });

  it('reports device properties and rejects an unknown device or attribute', () => {
    const driver = new FakeCudaDriver();
    driver.cuInit(0);
    const count: Out<number> = [null];
    driver.cuDeviceGetCount(count);
    expect(count).toEqual([1]);
    const bytes: Out<number> = [null];
    driver.cuDeviceTotalMem(bytes, 0);
    expect(bytes).toEqual([FAKE_CUDA_DEVICE.totalMemory]);
    const major: Out<number> = [null];
    driver.cuDeviceGetAttribute(major, 75, 0);
    expect(major).toEqual([9]);
    expect(nameOf(driver.cuDeviceGetAttribute([null], 1, 0))).toBe('CUDA_ERROR_INVALID_VALUE');
    expect(nameOf(driver.cuDeviceGet([null], 1))).toBe('CUDA_ERROR_INVALID_DEVICE');
    expect(nameOf(driver.cuDeviceTotalMem([null], -1))).toBe('CUDA_ERROR_INVALID_DEVICE');
  });

  it('writes a NUL-terminated, truncated device name', () => {
    const driver = new FakeCudaDriver();
    driver.cuInit(0);
    const name = new Uint8Array(8).fill(0xff);
    expect(driver.cuDeviceGetName(name, 5, 0)).toBe(CUDA_SUCCESS);
    expect([...name]).toEqual([...new TextEncoder().encode('Fake'), 0, 0xff, 0xff, 0xff]);
    expect(nameOf(driver.cuDeviceGetName(name, 0, 0))).toBe('CUDA_ERROR_INVALID_VALUE');
    expect(nameOf(driver.cuDeviceGetName(name, 9, 0))).toBe('CUDA_ERROR_INVALID_VALUE');
  });

  it('reference-counts the primary context and hands out the same handle', () => {
    const driver = new FakeCudaDriver();
    driver.cuInit(0);
    const first: Out<CUcontext> = [null];
    const second: Out<CUcontext> = [null];
    driver.cuDevicePrimaryCtxRetain(first, 0);
    driver.cuDevicePrimaryCtxRetain(second, 0);
    expect(second).toEqual(first);
    expect(driver.handles.live('primaryContext')).toMatchObject([{ references: 2 }]);
    expect(driver.cuDevicePrimaryCtxRelease(0)).toBe(CUDA_SUCCESS);
    expect(driver.cuDevicePrimaryCtxRelease(0)).toBe(CUDA_SUCCESS);
    expect(nameOf(driver.cuDevicePrimaryCtxRelease(0))).toBe('CUDA_ERROR_INVALID_CONTEXT');
    const again: Out<CUcontext> = [null];
    driver.cuDevicePrimaryCtxRetain(again, 0);
    expect(again).toEqual(first);
  });

  it('needs a live current context for context calls and the NULL stream', () => {
    const driver = new FakeCudaDriver();
    driver.cuInit(0);
    expect(nameOf(driver.cuMemAlloc([null], 16))).toBe('CUDA_ERROR_INVALID_CONTEXT');
    expect(nameOf(driver.cuStreamQuery(null))).toBe('CUDA_ERROR_INVALID_CONTEXT');
    const context: Out<CUcontext> = [null];
    driver.cuDevicePrimaryCtxRetain(context, 0);
    expect(driver.cuCtxSetCurrent(written(context))).toBe(CUDA_SUCCESS);
    expect(driver.cuStreamQuery(null)).toBe(CUDA_SUCCESS);
    const current: Out<CUcontext> = [null];
    driver.cuCtxGetCurrent(current);
    expect(current).toEqual(context);
    // Releasing the last retain makes the still-current context unusable.
    driver.cuDevicePrimaryCtxRelease(0);
    expect(nameOf(driver.cuEventCreate([null], 0))).toBe('CUDA_ERROR_INVALID_CONTEXT');
    expect(nameOf(driver.cuCtxSetCurrent(written(context)))).toBe('CUDA_ERROR_INVALID_CONTEXT');
  });

  it('rejects zero-size allocations and empty module images', () => {
    const fixture = createFixture();
    const { driver } = fixture;
    expect(nameOf(driver.cuMemAlloc([null], 0))).toBe('CUDA_ERROR_INVALID_VALUE');
    expect(nameOf(driver.cuMemHostAlloc([null], 0, 0))).toBe('CUDA_ERROR_INVALID_VALUE');
    expect(nameOf(driver.cuModuleLoadData([null], new Uint8Array()))).toBe(
      'CUDA_ERROR_INVALID_IMAGE',
    );
    releaseFixture(fixture);
    driver.handles.assertClean();
  });

  it('returns CUDA_ERROR_INVALID_HANDLE for destroyed streams, events, modules and their functions', () => {
    const fixture = createFixture();
    const { driver, stream, event, module, fn } = fixture;
    driver.cuStreamDestroy(stream);
    driver.cuEventDestroy(event);
    driver.cuModuleUnload(module);
    expect(nameOf(driver.cuStreamQuery(stream))).toBe('CUDA_ERROR_INVALID_HANDLE');
    expect(nameOf(driver.cuEventQuery(event))).toBe('CUDA_ERROR_INVALID_HANDLE');
    expect(nameOf(driver.cuStreamWaitEvent(null, event, 0))).toBe('CUDA_ERROR_INVALID_HANDLE');
    expect(nameOf(driver.cuModuleGetFunction([null], module, 'kernel'))).toBe(
      'CUDA_ERROR_INVALID_HANDLE',
    );
    expect(nameOf(driver.cuLaunchKernel(fn, 1, 1, 1, 1, 1, 1, 0, null, null, null))).toBe(
      'CUDA_ERROR_INVALID_HANDLE',
    );
    expect(
      nameOf(driver.cuLaunchKernel(0x1n as CUfunction, 1, 1, 1, 1, 1, 1, 0, null, null, null)),
    ).toBe('CUDA_ERROR_INVALID_HANDLE');
    releaseFixture(fixture);
    driver.handles.assertClean();
  });

  it('rejects a launch with a zero dimension', () => {
    const fixture = createFixture();
    expect(
      nameOf(fixture.driver.cuLaunchKernel(fixture.fn, 1, 0, 1, 1, 1, 1, 0, null, null, null)),
    ).toBe('CUDA_ERROR_INVALID_VALUE');
  });

  it('detects a double free as an invalid release (use-after-free guard)', () => {
    const fixture = createFixture();
    const { driver, devicePointer, hostPointer, stream } = fixture;
    expect(driver.cuMemFree(devicePointer)).toBe(CUDA_SUCCESS);
    expect(nameOf(driver.cuMemFree(devicePointer))).toBe('CUDA_ERROR_INVALID_VALUE');
    expect(driver.cuMemFreeHost(hostPointer)).toBe(CUDA_SUCCESS);
    expect(nameOf(driver.cuMemFreeHost(hostPointer))).toBe('CUDA_ERROR_INVALID_VALUE');
    expect(driver.cuStreamDestroy(stream)).toBe(CUDA_SUCCESS);
    expect(nameOf(driver.cuStreamDestroy(stream))).toBe('CUDA_ERROR_INVALID_HANDLE');
    releaseFixture(fixture);
    expect(() => {
      driver.handles.assertClean();
    }).toThrow(HandleLeakError);
    expect(driver.handles.invalidReleases.map(({ kind }) => kind)).toEqual([
      'deviceMemory',
      'hostMemory',
      'stream',
    ]);
  });

  it('accepts a device pointer as a number or a bigint', () => {
    const fixture = createFixture();
    const { driver, devicePointer } = fixture;
    expect(driver.cuMemFree(Number(devicePointer) as CUdeviceptr)).toBe(CUDA_SUCCESS);
    releaseFixture(fixture);
    driver.handles.assertClean();
  });

  it('frees stream-ordered allocations', () => {
    const fixture = createFixture();
    const { driver, stream } = fixture;
    const pointer: Out<CUdeviceptr> = [null];
    driver.cuMemAllocAsync(pointer, 64, stream);
    expect(driver.handles.live('deviceMemory')).toHaveLength(2);
    expect(driver.cuMemFreeAsync(written(pointer), stream)).toBe(CUDA_SUCCESS);
    releaseFixture(fixture);
    driver.handles.assertClean();
  });

  it('keeps the resource when an injected destroy fails (prefer a leak)', () => {
    const fixture = createFixture();
    const { driver, stream, event, module, devicePointer, hostPointer } = fixture;
    const failure = code('CUDA_ERROR_LAUNCH_FAILED');
    for (const api of [
      'cuStreamDestroy',
      'cuEventDestroy',
      'cuModuleUnload',
      'cuMemFree',
      'cuMemFreeHost',
    ] as const) {
      driver.faults.failCall(api, 1, failure);
    }
    expect(driver.cuStreamDestroy(stream)).toBe(failure);
    expect(driver.cuEventDestroy(event)).toBe(failure);
    expect(driver.cuModuleUnload(module)).toBe(failure);
    expect(driver.cuMemFree(devicePointer)).toBe(failure);
    expect(driver.cuMemFreeHost(hostPointer)).toBe(failure);
    expect(driver.handles.live()).toHaveLength(6);
    releaseFixture(fixture);
    driver.handles.assertClean();
  });

  it('writes nothing when an injected create fails, even with a slot to write', () => {
    const fixture = createFixture();
    const { driver } = fixture;
    const failure = code('CUDA_ERROR_OUT_OF_MEMORY');
    driver.faults
      .failEveryCall('cuStreamCreate', failure)
      .failEveryCall('cuEventCreate', failure)
      .failEveryCall('cuModuleLoadData', failure);
    const stream: Out<CUstream> = [null];
    const event: Out<CUevent> = [null];
    const module: Out<CUmodule> = [null];
    expect(driver.cuStreamCreate(stream, 0)).toBe(failure);
    expect(driver.cuEventCreate(event, 0)).toBe(failure);
    expect(driver.cuModuleLoadData(module, new Uint8Array([1]))).toBe(failure);
    expect([stream, event, module]).toEqual([[null], [null], [null]]);
    releaseFixture(fixture);
    driver.handles.assertClean();
  });

  it('writes outputs only into an existing slot, as koffi does', () => {
    const driver = new FakeCudaDriver();
    const empty = [] as unknown as Out<number>;
    expect(driver.cuDriverGetVersion(empty)).toBe(CUDA_SUCCESS);
    expect(empty).toEqual([]);
  });

  it('exposes the call log as { method, args }', () => {
    const driver = new FakeCudaDriver();
    driver.cuInit(0);
    driver.cuDeviceGet([null], 0);
    expect(driver.calls).toEqual([
      { method: 'cuInit', args: [0] },
      { method: 'cuDeviceGet', args: [[0], 0] },
    ]);
    expect(driver.faults.calls.map(({ result }) => result)).toEqual([0, 0]);
  });

  it('keeps the context resources on cuDevicePrimaryCtxReset (not modeled)', () => {
    const fixture = createFixture();
    const { driver } = fixture;
    expect(driver.cuDevicePrimaryCtxReset(0)).toBe(CUDA_SUCCESS);
    expect(driver.handles.live()).toHaveLength(6);
  });
});
