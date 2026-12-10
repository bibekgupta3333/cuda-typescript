import { CU_RESULT_ENTRIES } from './cu-result.generated.js';
import { ResultCodeTable } from './result-code-table.js';

/** A `CUresult` enumerator name, for example `CUDA_ERROR_INVALID_VALUE`. */
export type CUresultName = (typeof CU_RESULT_ENTRIES)[number]['name'];

/** The CUDA Driver API result codes (`CUresult`), the single source for code-to-name lookups. */
export const CU_RESULT = new ResultCodeTable<CUresultName>('CUresult', CU_RESULT_ENTRIES);

/** `CUDA_SUCCESS`: the only `CUresult` that isn't an error. */
export const CUDA_SUCCESS = CU_RESULT.codeOf('CUDA_SUCCESS');
