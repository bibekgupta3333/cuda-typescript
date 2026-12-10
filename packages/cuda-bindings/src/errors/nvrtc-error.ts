import { GpuError } from '@cuda-typescript/core';

import { NVRTC_RESULT, type NvrtcResultName } from './nvrtc-result.js';

/**
 * An NVRTC call returned an `nvrtcResult` other than `NVRTC_SUCCESS`.
 *
 * `code` is the numeric `nvrtcResult`, unchanged, and `resultName` its enumerator
 * name (`undefined` for a code newer than the table). `log` is the NVRTC program log
 * when one was available (a failed `nvrtcCompileProgram`); the message then ends with it.
 * `NvrtcCompiler` (WBS 3.3) turns `NVRTC_ERROR_COMPILATION` and
 * `NVRTC_ERROR_INVALID_OPTION` from `nvrtcCompileProgram` into a core `CompileError`
 * with this error as `cause`; every other failure stays an `NvrtcError`.
 */
export class NvrtcError extends GpuError {
  /** The numeric `nvrtcResult`. */
  declare public readonly code: number;
  /** The NVRTC function that failed, for example `nvrtcCompileProgram`. */
  declare public readonly api: string;
  /** The `nvrtcResult` enumerator name, for example `NVRTC_ERROR_COMPILATION`. */
  public readonly resultName: NvrtcResultName | undefined;
  /** The NVRTC program log, if one was read for this failure. */
  public readonly log: string | undefined;

  constructor(
    result: number,
    api: string,
    options: { readonly cause?: unknown; readonly log?: string } = {},
  ) {
    const [message, gpuOptions] = NVRTC_RESULT.errorArgs(
      result,
      api,
      'cause' in options ? { cause: options.cause } : {},
    );
    const log = options.log === undefined || options.log === '' ? undefined : options.log;
    super(log === undefined ? message : `${message}\nProgram log:\n${log}`, gpuOptions);
    this.resultName = NVRTC_RESULT.byCode(result)?.name;
    this.log = log;
  }
}
