import { NVRTC_RESULT_ENTRIES } from './nvrtc-result.generated.js';
import { ResultCodeTable } from './result-code-table.js';

/** An `nvrtcResult` enumerator name, for example `NVRTC_ERROR_COMPILATION`. */
export type NvrtcResultName = (typeof NVRTC_RESULT_ENTRIES)[number]['name'];

/** The NVRTC result codes (`nvrtcResult`), the single source for code-to-name lookups. */
export const NVRTC_RESULT = new ResultCodeTable<NvrtcResultName>(
  'nvrtcResult',
  NVRTC_RESULT_ENTRIES,
);

/** `NVRTC_SUCCESS`: the only `nvrtcResult` that isn't an error. */
export const NVRTC_SUCCESS = NVRTC_RESULT.codeOf('NVRTC_SUCCESS');
