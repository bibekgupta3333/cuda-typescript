import { GpuError } from '@cuda-typescript/core';

import { CU_RESULT, type CUresultName } from './cu-result.js';

/**
 * A CUDA Driver API call returned a `CUresult` other than `CUDA_SUCCESS`.
 *
 * `code` is the numeric `CUresult`, unchanged, and `resultName` its enumerator
 * name (`undefined` for a code newer than the table, which the message then calls
 * "unrecognized"). Mapping specific codes to other error types, such as sticky
 * context errors to `DeviceLostError`, is the backend's job (WBS 3.9).
 */
export class CudaError extends GpuError {
  /** The numeric `CUresult`. */
  declare public readonly code: number;
  /** The Driver API function that failed, for example `cuMemAlloc_v2`. */
  declare public readonly api: string;
  /** The `CUresult` enumerator name, for example `CUDA_ERROR_OUT_OF_MEMORY`. */
  public readonly resultName: CUresultName | undefined;

  constructor(result: number, api: string, options: { readonly cause?: unknown } = {}) {
    super(`${api} failed with ${CU_RESULT.describe(result)}`, {
      code: result,
      api,
      ...('cause' in options ? { cause: options.cause } : {}),
    });
    this.resultName = CU_RESULT.byCode(result)?.name;
  }
}
