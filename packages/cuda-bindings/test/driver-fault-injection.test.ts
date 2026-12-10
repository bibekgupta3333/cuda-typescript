import { faultPoints } from '@cuda-typescript/test-kit';
import { describe, expect, it } from 'vitest';

import {
  check,
  CU_RESULT,
  CUDA_SUCCESS,
  CudaError,
  DRIVER_DECLARATIONS,
  readDriverVersion,
  type CUcontext,
  type CUdeviceptr,
  type CUevent,
  type CUmodule,
  type CUstream,
  type DriverFunctionName,
  type Out,
} from '../src/index.js';
import { catchError } from './catch-error.js';
import { createFixture, releaseFixture, VALID_CALLS, written } from './driver-fixture.js';
import { FakeCudaDriver } from './support/index.js';

// WBS 10.5b: every Driver API call can fail with every CUresult. `check()` must surface
// each one unchanged while the failed call creates and releases nothing, and every
// cuda-bindings code path that calls the driver (today `readDriverVersion`) must too.

const FAILURES = CU_RESULT.entries.filter(({ code }) => code !== CUDA_SUCCESS);
/** A code newer than the table: it must pass through unchanged, not be replaced. */
const UNKNOWN_CODE = 31337;
const APIS = Object.keys(DRIVER_DECLARATIONS) as DriverFunctionName[];

describe('every Driver API call × every CUresult through check() (fault injection)', () => {
  it('covers every bound function and every failure code', () => {
    expect(Object.keys(VALID_CALLS).toSorted()).toEqual(APIS.toSorted());
    expect(FAILURES.length).toBe(CU_RESULT.entries.length - 1);
  });

  it.each(APIS)('%s', (api) => {
    const fixture = createFixture();
    const { driver } = fixture;
    const liveBefore = driver.handles.live();
    const currentBefore = driver.currentContext;

    for (const { code, name } of [...FAILURES, { code: UNKNOWN_CODE, name: undefined }]) {
      driver.faults.failCall(api, driver.faults.countOf(api) + 1, code);
      const outs: Out<unknown>[] = [];
      const error = catchError(() => {
        check(
          VALID_CALLS[api](fixture, <T>() => {
            const out: Out<T> = [null];
            outs.push(out);
            return out;
          }),
          api,
        );
      });

      expect(error).toBeInstanceOf(CudaError);
      expect(error).toMatchObject({ code, resultName: name, api });
      // A failed call writes no output, creates nothing and releases nothing.
      expect(outs.every(([value]) => value === null)).toBe(true);
      expect(driver.handles.live()).toEqual(liveBefore);
      expect(driver.currentContext).toBe(currentBefore);
    }

    expect(driver.faults.pending()).toEqual([]);
    expect(driver.faults.injected()).toHaveLength(FAILURES.length + 1);
    releaseFixture(fixture);
    driver.handles.assertClean();
  });
});

describe('readDriverVersion under every CUresult (fault injection)', () => {
  it.each(['cuInit', 'cuDriverGetVersion'] as const)(
    'throws CudaError with the code unchanged when %s fails, and stops there',
    (api) => {
      for (const { code, name } of [...FAILURES, { code: UNKNOWN_CODE, name: undefined }]) {
        const driver = new FakeCudaDriver();
        driver.faults.failCall(api, 1, code);
        const error = catchError(() => readDriverVersion(driver));
        expect(error).toBeInstanceOf(CudaError);
        expect(error).toMatchObject({ code, resultName: name, api });
        expect(driver.faults.sequence().at(-1)).toBe(api);
        expect(driver.faults.pending()).toEqual([]);
        driver.handles.assertClean();
      }
    },
  );
});

/**
 * A reference sequence with rollback, the shape WBS 3.6 gives `CudaBackend` methods:
 * acquire in order, and on the first failure release what was acquired, in reverse.
 * It exercises the harness end to end until real backend code exists to test.
 */
const allocateWithRollback = (driver: FakeCudaDriver): (() => void) => {
  const undo: (() => void)[] = [];
  const rollback = (): void => {
    for (const step of undo.toReversed()) step();
  };
  try {
    check(driver.cuInit(0), 'cuInit');
    const context: Out<CUcontext> = [null];
    check(driver.cuDevicePrimaryCtxRetain(context, 0), 'cuDevicePrimaryCtxRetain');
    undo.push(() => {
      check(driver.cuDevicePrimaryCtxRelease(0), 'cuDevicePrimaryCtxRelease');
    });
    check(driver.cuCtxSetCurrent(written(context)), 'cuCtxSetCurrent');
    undo.push(() => {
      check(driver.cuCtxSetCurrent(null), 'cuCtxSetCurrent');
    });
    const stream: Out<CUstream> = [null];
    check(driver.cuStreamCreate(stream, 0), 'cuStreamCreate');
    undo.push(() => {
      check(driver.cuStreamDestroy(written(stream)), 'cuStreamDestroy');
    });
    const event: Out<CUevent> = [null];
    check(driver.cuEventCreate(event, 0), 'cuEventCreate');
    undo.push(() => {
      check(driver.cuEventDestroy(written(event)), 'cuEventDestroy');
    });
    const module: Out<CUmodule> = [null];
    check(driver.cuModuleLoadData(module, new Uint8Array([1, 0])), 'cuModuleLoadData');
    undo.push(() => {
      check(driver.cuModuleUnload(written(module)), 'cuModuleUnload');
    });
    const pointer: Out<CUdeviceptr> = [null];
    check(driver.cuMemAlloc(pointer, 4096), 'cuMemAlloc');
    undo.push(() => {
      check(driver.cuMemFree(written(pointer)), 'cuMemFree');
    });
    check(driver.cuEventRecord(written(event), written(stream)), 'cuEventRecord');
  } catch (error) {
    rollback();
    throw error;
  }
  return rollback;
};

describe('rollback after a failure at every step (harness pattern for WBS 3.6)', () => {
  // Record one run without faults; its acquiring calls are the steps that can fail.
  const recorded = new FakeCudaDriver();
  const rollback = allocateWithRollback(recorded);
  const points = faultPoints(recorded.faults.calls);
  rollback();

  it('records the acquiring sequence and releases it all', () => {
    expect(points.map(({ api }) => api)).toEqual([
      'cuInit',
      'cuDevicePrimaryCtxRetain',
      'cuCtxSetCurrent',
      'cuStreamCreate',
      'cuEventCreate',
      'cuModuleLoadData',
      'cuMemAlloc',
      'cuEventRecord',
    ]);
    recorded.handles.assertClean();
  });

  it.each(points)(
    'fails $api call $nth with CUDA_ERROR_OUT_OF_MEMORY and leaks nothing',
    ({ api, nth }) => {
      const driver = new FakeCudaDriver();
      const code = CU_RESULT.codeOf('CUDA_ERROR_OUT_OF_MEMORY');
      driver.faults.failCall(api, nth, code);
      const error = catchError(() => allocateWithRollback(driver));
      expect(error).toBeInstanceOf(CudaError);
      expect(error).toMatchObject({ code, api });
      expect(driver.faults.pending()).toEqual([]);
      driver.handles.assertClean();
      expect(driver.currentContext).toBeNull();
    },
  );
});
