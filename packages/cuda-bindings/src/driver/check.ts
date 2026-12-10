import { CUDA_SUCCESS } from '../errors/cu-result.js';
import { CudaError } from '../errors/cuda-error.js';
import type { DriverFunctionName } from './driver-declarations.js';

/**
 * The single status check for every Driver API call: returns on `CUDA_SUCCESS`,
 * otherwise throws a {@link CudaError} that keeps the code unchanged.
 *
 * Query calls (`cuEventQuery`, `cuStreamQuery`) return `CUDA_ERROR_NOT_READY` while
 * work is pending; callers branch on that code before calling `check`.
 *
 * @param result - the `CUresult` the call returned
 * @param api - the {@link CudaDriverApi} method that returned it, for example `cuMemAlloc`
 * @throws {CudaError} for any result other than `CUDA_SUCCESS`
 */
export const check = (result: number, api: DriverFunctionName): void => {
  if (result !== CUDA_SUCCESS) throw new CudaError(result, api);
};
