import { describe, expect, it } from 'vitest';

import { check, CU_RESULT, CudaError, type CUresultName } from '../src/index.js';
import { FakeCudaDriver } from './fake-cuda-driver.js';

const catchError = (action: () => void): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('check', () => {
  it('returns on CUDA_SUCCESS', () => {
    expect(() => {
      check(0, 'cuInit');
    }).not.toThrow();
  });

  it.each([
    [1, 'CUDA_ERROR_INVALID_VALUE'],
    [2, 'CUDA_ERROR_OUT_OF_MEMORY'],
    [3, 'CUDA_ERROR_NOT_INITIALIZED'],
    [100, 'CUDA_ERROR_NO_DEVICE'],
    [600, 'CUDA_ERROR_NOT_READY'],
    [700, 'CUDA_ERROR_ILLEGAL_ADDRESS'],
    [801, 'CUDA_ERROR_NOT_SUPPORTED'],
    [999, 'CUDA_ERROR_UNKNOWN'],
  ] as const)('throws CudaError for %i (%s), keeping the code', (code, name) => {
    const error = catchError(() => {
      check(code, 'cuMemAlloc');
    });
    expect(error).toBeInstanceOf(CudaError);
    expect(error).toMatchObject({ code, resultName: name, api: 'cuMemAlloc' });
  });

  it('throws for every non-success code in the table', () => {
    const failures = CU_RESULT.entries.filter(({ code }) => code !== 0);
    for (const { code, name } of failures) {
      expect(
        catchError(() => {
          check(code, 'cuInit');
        }),
      ).toMatchObject({ code, resultName: name satisfies CUresultName });
    }
  });

  it('keeps a code newer than the table instead of replacing it', () => {
    expect(
      catchError(() => {
        check(31337, 'cuInit');
      }),
    ).toMatchObject({ code: 31337, resultName: undefined });
  });

  it('turns a faked driver failure into a CudaError (fault injection)', () => {
    const driver = new FakeCudaDriver();
    driver.results.cuMemAlloc = CU_RESULT.codeOf('CUDA_ERROR_OUT_OF_MEMORY');
    const error = catchError(() => {
      check(driver.cuMemAlloc([null], 1024), 'cuMemAlloc');
    });
    expect(error).toMatchObject({ code: 2, api: 'cuMemAlloc' });
    expect(driver.calls).toEqual([{ method: 'cuMemAlloc', args: [[null], 1024] }]);
  });
});
