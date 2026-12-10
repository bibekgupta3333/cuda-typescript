import { NvrtcError } from '../errors/nvrtc-error.js';
import { NVRTC_SUCCESS } from '../errors/nvrtc-result.js';

/**
 * The single status check for every NVRTC call: returns on `NVRTC_SUCCESS`, otherwise
 * throws an {@link NvrtcError} that keeps the code unchanged.
 *
 * @param result - the `nvrtcResult` the call returned
 * @param api - the API name, for example `nvrtcCreateProgram`
 * @param options - `log`: the program log to attach, when the caller has one
 * @throws {NvrtcError} for any result other than `NVRTC_SUCCESS`
 */
export const checkNvrtc = (
  result: number,
  api: string,
  options: { readonly log?: string } = {},
): void => {
  if (result !== NVRTC_SUCCESS) throw new NvrtcError(result, api, options);
};
