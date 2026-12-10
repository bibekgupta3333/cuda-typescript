import { NvrtcError } from '../errors/nvrtc-error.js';
import { NVRTC_SUCCESS } from '../errors/nvrtc-result.js';

/**
 * The single status check for every NVRTC call: returns on `NVRTC_SUCCESS`, otherwise
 * throws an {@link NvrtcError} that keeps the code unchanged.
 *
 * A failed `nvrtcCompileProgram` goes through `NvrtcCompiler`, which wraps this error
 * in a core `CompileError` carrying the program log.
 *
 * @param result - the `nvrtcResult` the call returned
 * @param api - the API name, for example `nvrtcCreateProgram`
 * @throws {NvrtcError} for any result other than `NVRTC_SUCCESS`
 */
export const checkNvrtc = (result: number, api: string): void => {
  if (result !== NVRTC_SUCCESS) throw new NvrtcError(result, api);
};
