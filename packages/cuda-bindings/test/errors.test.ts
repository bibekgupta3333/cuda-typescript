import { GpuError } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import { CudaError, NvrtcError } from '../src/index.js';

describe('CudaError', () => {
  it('keeps the numeric code, the CUresult name and the API name', () => {
    const error = new CudaError(2, 'cuMemAlloc_v2');
    expect(error).toBeInstanceOf(GpuError);
    expect(error).toBeInstanceOf(CudaError);
    expect(error.name).toBe('CudaError');
    expect(error.code).toBe(2);
    expect(error.resultName).toBe('CUDA_ERROR_OUT_OF_MEMORY');
    expect(error.api).toBe('cuMemAlloc_v2');
    expect(error.message).toMatch(
      /^cuMemAlloc_v2 failed with CUDA_ERROR_OUT_OF_MEMORY \(2\): The API call failed/,
    );
  });

  it('keeps a code newer than the table unchanged', () => {
    const error = new CudaError(4242, 'cuInit');
    expect(error.code).toBe(4242);
    expect(error.resultName).toBeUndefined();
    expect(error.message).toBe('cuInit failed with unrecognized CUresult (4242)');
  });

  it('chains a cause', () => {
    const cause = new Error('inner');
    expect(new CudaError(1, 'cuInit', { cause }).cause).toBe(cause);
    expect('cause' in new CudaError(1, 'cuInit')).toBe(false);
  });
});

describe('NvrtcError', () => {
  it('keeps the numeric code, the nvrtcResult name and the API name', () => {
    const error = new NvrtcError(6, 'nvrtcCompileProgram');
    expect(error).toBeInstanceOf(GpuError);
    expect(error.name).toBe('NvrtcError');
    expect(error.code).toBe(6);
    expect(error.resultName).toBe('NVRTC_ERROR_COMPILATION');
    expect(error.api).toBe('nvrtcCompileProgram');
    expect(error.message).toBe('nvrtcCompileProgram failed with NVRTC_ERROR_COMPILATION (6)');
  });

  it('keeps an unknown code and chains a cause', () => {
    const cause = new Error('inner');
    const error = new NvrtcError(99, 'nvrtcVersion', { cause });
    expect(error.resultName).toBeUndefined();
    expect(error.message).toBe('nvrtcVersion failed with unrecognized nvrtcResult (99)');
    expect(error.cause).toBe(cause);
  });
});
