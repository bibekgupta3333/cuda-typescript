import type { NvrtcApi } from './nvrtc-api.js';

/**
 * koffi declarations for NVRTC (WBS 3.3). Pure data: the loader in `nvrtc.native.ts`
 * feeds it to koffi without adding logic.
 *
 * Signatures follow `nvrtc.h` for CUDA 12 and 13, as listed in NVIDIA cuda-python
 * commit c38bf5e, `cuda_bindings_13/cuda/bindings/cynvrtc.pxd`. NVRTC has no `_v2`
 * symbols, so each method binds the symbol of the same name.
 */

/** One bound NVRTC function. */
export interface NvrtcDeclaration {
  /** A koffi prototype string; its function name is the exported symbol. */
  readonly signature: string;
  /**
   * Bound through koffi's async call, so it runs on a libuv worker thread and the
   * method returns a `Promise` (ADR 0009: a compile can take seconds).
   */
  readonly async: boolean;
}

/** Named types the NVRTC signatures use, declared with koffi before any function. */
export const NVRTC_TYPES = Object.freeze({
  /** Name → existing koffi type (`koffi.alias`). */
  aliases: Object.freeze({ nvrtcResult: 'int' }),
  /** Handle name → opaque struct name (`koffi.pointer(name, koffi.opaque(struct))`). */
  handles: Object.freeze({ nvrtcProgram: '_nvrtcProgram' }),
});

const call = (signature: string): NvrtcDeclaration => Object.freeze({ signature, async: false });
const asyncCall = (signature: string): NvrtcDeclaration =>
  Object.freeze({ signature, async: true });

/**
 * One declaration per {@link NvrtcApi} method; `satisfies` makes the compiler reject a
 * missing or extra entry.
 */
export const NVRTC_DECLARATIONS = Object.freeze({
  nvrtcVersion: call('nvrtcResult nvrtcVersion(_Out_ int *major, _Out_ int *minor)'),
  nvrtcGetNumSupportedArchs: call('nvrtcResult nvrtcGetNumSupportedArchs(_Out_ int *numArchs)'),
  nvrtcGetSupportedArchs: call('nvrtcResult nvrtcGetSupportedArchs(_Out_ int *supportedArchs)'),

  nvrtcCreateProgram: call(
    'nvrtcResult nvrtcCreateProgram(_Out_ nvrtcProgram *prog, const char *src, const char *name, int numHeaders, const char **headers, const char **includeNames)',
  ),
  nvrtcDestroyProgram: call('nvrtcResult nvrtcDestroyProgram(_Inout_ nvrtcProgram *prog)'),
  nvrtcCompileProgram: asyncCall(
    'nvrtcResult nvrtcCompileProgram(nvrtcProgram prog, int numOptions, const char **options)',
  ),

  nvrtcGetPTXSize: call('nvrtcResult nvrtcGetPTXSize(nvrtcProgram prog, _Out_ size_t *ptxSizeRet)'),
  nvrtcGetPTX: call('nvrtcResult nvrtcGetPTX(nvrtcProgram prog, _Out_ uint8_t *ptx)'),
  nvrtcGetCUBINSize: call(
    'nvrtcResult nvrtcGetCUBINSize(nvrtcProgram prog, _Out_ size_t *cubinSizeRet)',
  ),
  nvrtcGetCUBIN: call('nvrtcResult nvrtcGetCUBIN(nvrtcProgram prog, _Out_ uint8_t *cubin)'),
  nvrtcGetProgramLogSize: call(
    'nvrtcResult nvrtcGetProgramLogSize(nvrtcProgram prog, _Out_ size_t *logSizeRet)',
  ),
  nvrtcGetProgramLog: call('nvrtcResult nvrtcGetProgramLog(nvrtcProgram prog, _Out_ uint8_t *log)'),
} satisfies Record<keyof NvrtcApi, NvrtcDeclaration>);

/** An {@link NvrtcApi} method name. */
export type NvrtcFunctionName = keyof typeof NVRTC_DECLARATIONS;
