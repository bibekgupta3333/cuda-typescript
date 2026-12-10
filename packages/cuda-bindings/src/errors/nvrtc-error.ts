import { GpuError } from '@cuda-typescript/core';

import { NVRTC_RESULT, type NvrtcResultName } from './nvrtc-result.js';

/**
 * An NVRTC call returned an `nvrtcResult` other than `NVRTC_SUCCESS`.
 *
 * `code` is the numeric `nvrtcResult`, unchanged, and `resultName` its enumerator
 * name (`undefined` for a code newer than the table). A failed `nvrtcCompileProgram`
 * becomes a core `CompileError` carrying the program log, with this error as `cause`
 * (`NvrtcCompiler`, WBS 3.3).
 */
export class NvrtcError extends GpuError {
  /** The numeric `nvrtcResult`. */
  declare public readonly code: number;
  /** The NVRTC function that failed, for example `nvrtcCompileProgram`. */
  declare public readonly api: string;
  /** The `nvrtcResult` enumerator name, for example `NVRTC_ERROR_COMPILATION`. */
  public readonly resultName: NvrtcResultName | undefined;

  constructor(result: number, api: string, options: { readonly cause?: unknown } = {}) {
    super(`${api} failed with ${NVRTC_RESULT.describe(result)}`, {
      code: result,
      api,
      ...('cause' in options ? { cause: options.cause } : {}),
    });
    this.resultName = NVRTC_RESULT.byCode(result)?.name;
  }
}
