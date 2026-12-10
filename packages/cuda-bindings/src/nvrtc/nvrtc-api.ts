import type { Out } from '../driver/driver-types.js';
import type { InOut, NvrtcProgram, NvrtcResult } from './nvrtc-types.js';

/**
 * The NVRTC subset this library uses (WBS 3.3), 1:1 with the C functions in `nvrtc.h`.
 *
 * Every method returns the raw `nvrtcResult` (pass it to `checkNvrtc()`), except
 * {@link NvrtcApi.nvrtcCompileProgram}, which resolves to it. NVRTC needs no CUDA
 * context, so any thread may call it (ADR 0009, "Compile").
 *
 * Byte buffers (`Uint8Array`, `Int32Array`) are written in place and must be at least
 * as long as the matching `*Size` call reported.
 */
export interface NvrtcApi {
  /** Writes the NVRTC version, for example 13 and 0. */
  nvrtcVersion(major: Out<number>, minor: Out<number>): NvrtcResult;
  /** Writes how many architectures {@link NvrtcApi.nvrtcGetSupportedArchs} returns. */
  nvrtcGetNumSupportedArchs(count: Out<number>): NvrtcResult;
  /**
   * Writes the supported architectures, ascending, as `major * 10 + minor`
   * (for example 75, 80, 86, 90, 100, 120).
   */
  nvrtcGetSupportedArchs(archs: Int32Array): NvrtcResult;

  /**
   * Creates a program from CUDA C++ source. `headers` and `includeNames` hold
   * `headerCount` entries each, or are `null` when it is 0. `name` may be `null`
   * (NVRTC then uses `default_program`).
   */
  nvrtcCreateProgram(
    program: Out<NvrtcProgram>,
    source: string,
    name: string | null,
    headerCount: number,
    headers: readonly string[] | null,
    includeNames: readonly string[] | null,
  ): NvrtcResult;
  /** Destroys a program and sets `program[0]` to `null`. */
  nvrtcDestroyProgram(program: InOut<NvrtcProgram>): NvrtcResult;
  /**
   * Compiles a program. Bound through koffi's async call, so the compile runs on a
   * libuv worker thread and the JS thread keeps running. Don't touch `program`
   * with any other call until the promise settles.
   *
   * Rejects only if koffi can't make the call; an NVRTC failure resolves to its code.
   */
  nvrtcCompileProgram(
    program: NvrtcProgram,
    optionCount: number,
    options: readonly string[] | null,
  ): Promise<NvrtcResult>;

  /** Writes the PTX size in bytes, including the trailing NUL. */
  nvrtcGetPTXSize(program: NvrtcProgram, bytes: Out<number>): NvrtcResult;
  /** Writes the NUL-terminated PTX into `ptx`. */
  nvrtcGetPTX(program: NvrtcProgram, ptx: Uint8Array): NvrtcResult;
  /** Writes the CUBIN size in bytes; only after compiling for a real `sm_XX`. */
  nvrtcGetCUBINSize(program: NvrtcProgram, bytes: Out<number>): NvrtcResult;
  /** Writes the CUBIN into `cubin`. */
  nvrtcGetCUBIN(program: NvrtcProgram, cubin: Uint8Array): NvrtcResult;
  /** Writes the program log size in bytes, including the trailing NUL. */
  nvrtcGetProgramLogSize(program: NvrtcProgram, bytes: Out<number>): NvrtcResult;
  /** Writes the NUL-terminated compiler log into `log`. */
  nvrtcGetProgramLog(program: NvrtcProgram, log: Uint8Array): NvrtcResult;
}
