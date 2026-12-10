// GENERATED FILE: do not edit. Regenerate with
// `node scripts/generate-cuda-result-tables.ts <cuda-python clone>` (WBS 3.4).
// Source: NVIDIA/cuda-python commit c38bf5e, cuda_bindings_13/cuda/bindings/_v2/nvrtc.pyx
// (`_nvrtc_error_factory` for the codes, the `Result` enum for names and descriptions).

/** Every `nvrtcResult` value: numeric code, C enumerator name and NVIDIA's description (empty when the source has none). */
export const NVRTC_RESULT_ENTRIES = Object.freeze([
  { code: 0, name: 'NVRTC_SUCCESS', description: '' },
  { code: 1, name: 'NVRTC_ERROR_OUT_OF_MEMORY', description: '' },
  { code: 2, name: 'NVRTC_ERROR_PROGRAM_CREATION_FAILURE', description: '' },
  { code: 3, name: 'NVRTC_ERROR_INVALID_INPUT', description: '' },
  { code: 4, name: 'NVRTC_ERROR_INVALID_PROGRAM', description: '' },
  { code: 5, name: 'NVRTC_ERROR_INVALID_OPTION', description: '' },
  { code: 6, name: 'NVRTC_ERROR_COMPILATION', description: '' },
  { code: 7, name: 'NVRTC_ERROR_BUILTIN_OPERATION_FAILURE', description: '' },
  { code: 8, name: 'NVRTC_ERROR_NO_NAME_EXPRESSIONS_AFTER_COMPILATION', description: '' },
  { code: 9, name: 'NVRTC_ERROR_NO_LOWERED_NAMES_BEFORE_COMPILATION', description: '' },
  { code: 10, name: 'NVRTC_ERROR_NAME_EXPRESSION_NOT_VALID', description: '' },
  { code: 11, name: 'NVRTC_ERROR_INTERNAL_ERROR', description: '' },
  { code: 12, name: 'NVRTC_ERROR_TIME_FILE_WRITE_FAILED', description: '' },
  { code: 13, name: 'NVRTC_ERROR_NO_PCH_CREATE_ATTEMPTED', description: '' },
  { code: 14, name: 'NVRTC_ERROR_PCH_CREATE_HEAP_EXHAUSTED', description: '' },
  { code: 15, name: 'NVRTC_ERROR_PCH_CREATE', description: '' },
  { code: 16, name: 'NVRTC_ERROR_CANCELLED', description: '' },
  { code: 17, name: 'NVRTC_ERROR_TIME_TRACE_FILE_WRITE_FAILED', description: '' },
  { code: 18, name: 'NVRTC_ERROR_BUSY', description: '' },
] as const);
