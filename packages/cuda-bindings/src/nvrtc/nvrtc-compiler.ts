import { CompileError } from '@cuda-typescript/core';

import type { Out } from '../driver/driver-types.js';
import { NvrtcError } from '../errors/nvrtc-error.js';
import { NVRTC_SUCCESS } from '../errors/nvrtc-result.js';
import { checkNvrtc } from './check-nvrtc.js';
import {
  selectCompileTarget,
  type CompileTarget,
  type ComputeCapability,
} from './compile-target.js';
import type { NvrtcApi } from './nvrtc-api.js';
import type { NvrtcProgram } from './nvrtc-types.js';

/** Options for {@link NvrtcCompiler.compile}. */
export interface NvrtcCompileOptions {
  /** The target device's compute capability; picks CUBIN or PTX ({@link selectCompileTarget}). */
  readonly capability: ComputeCapability;
  /**
   * Whether the caller can load PTX off the JS thread (ADR 0009 option B's worker).
   * When `false` and the device's `sm_XX` isn't supported, compiling throws
   * `CompileError` naming the architecture instead of emitting PTX.
   */
  readonly offThreadJit: boolean;
  /** The program name NVRTC uses in its log. Default: `default_program`. */
  readonly name?: string;
  /**
   * NVRTC options, passed through unchanged (for example `-std=c++17`, `-default-device`).
   * Don't pass `-arch`/`--gpu-architecture`: the target comes from `capability`.
   */
  readonly options?: readonly string[];
  /** In-memory headers: include name → source. */
  readonly headers?: Readonly<Record<string, string>>;
}

/** A compiled program, frozen. */
export interface NvrtcCompileResult {
  /** What was emitted and for which architecture. */
  readonly target: CompileTarget;
  /** The CUBIN, or the NUL-terminated PTX, ready for `cuModuleLoadData`. */
  readonly image: Uint8Array;
  /** The compiler log (warnings); empty when NVRTC wrote none. */
  readonly log: string;
}

/** An NVRTC version, for example `{ major: 13, minor: 0 }`. */
export interface NvrtcVersion {
  readonly major: number;
  readonly minor: number;
}

const ARCH_OPTION = /^(?:-arch|--gpu-architecture)(?:=|$)/;
const decoder = new TextDecoder();

/** Decodes a NUL-terminated byte buffer, dropping the terminator. */
const cString = (bytes: Uint8Array): string => {
  const end = bytes.indexOf(0);
  return decoder.decode(end === -1 ? bytes : bytes.subarray(0, end));
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Compiles CUDA C++ with NVRTC (WBS 3.3) over an injected {@link NvrtcApi}, so every
 * path is testable with a fake.
 *
 * - The compile itself runs through koffi async (`nvrtcCompileProgram` resolves a
 *   `Promise`), so the JS thread keeps running. NVRTC needs no CUDA context.
 * - Every NVRTC status goes through `checkNvrtc`, except a failed
 *   `nvrtcCompileProgram`, which becomes a core `CompileError`:
 *   `log` is the program log, `code` the unchanged `nvrtcResult`, `api`
 *   `nvrtcCompileProgram`, and `cause` the matching `NvrtcError`. The message ends with
 *   the log, as cuda-python's does.
 * - The program is always destroyed. A failed destroy is reported with
 *   `process.emitWarning` (a leak, never a throw that would hide the result).
 */
export class NvrtcCompiler {
  readonly #api: NvrtcApi;
  #supportedArchs: readonly number[] | undefined;

  constructor(api: NvrtcApi) {
    this.#api = api;
  }

  /**
   * The NVRTC version (`nvrtcVersion`).
   *
   * @throws {NvrtcError} if the call fails
   */
  public version(): NvrtcVersion {
    const major: Out<number> = [];
    const minor: Out<number> = [];
    checkNvrtc(this.#api.nvrtcVersion(major, minor), 'nvrtcVersion');
    return Object.freeze({ major: major[0] ?? 0, minor: minor[0] ?? 0 });
  }

  /**
   * The architectures this NVRTC can target, ascending (`nvrtcGetSupportedArchs`).
   * Read once, then cached.
   *
   * @throws {NvrtcError} if either call fails
   */
  public supportedArchs(): readonly number[] {
    if (this.#supportedArchs !== undefined) return this.#supportedArchs;
    const count: Out<number> = [];
    checkNvrtc(this.#api.nvrtcGetNumSupportedArchs(count), 'nvrtcGetNumSupportedArchs');
    const archs = new Int32Array(count[0] ?? 0);
    checkNvrtc(this.#api.nvrtcGetSupportedArchs(archs), 'nvrtcGetSupportedArchs');
    this.#supportedArchs = Object.freeze(Array.from(archs));
    return this.#supportedArchs;
  }

  /**
   * Compiles `source` for the device in `options.capability`.
   *
   * @throws {RangeError} if `options.options` sets the architecture, or the capability is invalid
   * @throws {CompileError} if NVRTC can't target the device, if PTX would be needed but
   *   `offThreadJit` is `false`, or if `nvrtcCompileProgram` fails (with the log)
   * @throws {NvrtcError} if any other NVRTC call fails
   */
  public async compile(source: string, options: NvrtcCompileOptions): Promise<NvrtcCompileResult> {
    const extra = options.options ?? [];
    const archOption = extra.find((option) => ARCH_OPTION.test(option));
    if (archOption !== undefined) {
      throw new RangeError(
        `Don't pass ${archOption}: the target architecture comes from the device capability`,
      );
    }
    const target = this.#target(options);
    const program = this.#create(source, options);
    try {
      const all = [...extra, target.option];
      const result = await this.#api.nvrtcCompileProgram(program, all.length, all);
      if (result !== NVRTC_SUCCESS) throw this.#compileFailure(program, result);
      const image =
        target.kind === 'cubin'
          ? this.#read(program, 'nvrtcGetCUBINSize', 'nvrtcGetCUBIN')
          : this.#read(program, 'nvrtcGetPTXSize', 'nvrtcGetPTX');
      return Object.freeze({ target, image, log: cString(this.#readLogBytes(program)) });
    } finally {
      this.#destroy(program);
    }
  }

  #target(options: NvrtcCompileOptions): CompileTarget {
    const target = selectCompileTarget(options.capability, this.supportedArchs());
    if (target.kind === 'ptx' && !options.offThreadJit) {
      const device = `sm_${String(options.capability.major)}${String(options.capability.minor)}`;
      throw new CompileError(
        `This NVRTC doesn't support ${device}. The fallback, PTX for ${target.archName}, needs a JIT at load that must run off the JS thread, and no off-thread path is available. Use an NVRTC (CUDA Toolkit) version that supports ${device}.`,
        { api: 'nvrtcGetSupportedArchs' },
      );
    }
    return target;
  }

  #create(source: string, options: NvrtcCompileOptions): NvrtcProgram {
    const headers = Object.entries(options.headers ?? {});
    const program: Out<NvrtcProgram> = [];
    checkNvrtc(
      this.#api.nvrtcCreateProgram(
        program,
        source,
        options.name ?? null,
        headers.length,
        headers.length === 0 ? null : headers.map(([, text]) => text),
        headers.length === 0 ? null : headers.map(([name]) => name),
      ),
      'nvrtcCreateProgram',
    );
    if (program[0] === undefined) {
      throw new TypeError('nvrtcCreateProgram reported success without writing a program');
    }
    return program[0];
  }

  #compileFailure(program: NvrtcProgram, result: number): CompileError {
    const cause = new NvrtcError(result, 'nvrtcCompileProgram');
    let log = '';
    let note = '';
    try {
      log = cString(this.#readLogBytes(program));
    } catch (error) {
      note = ` The program log could not be read: ${errorMessage(error)}`;
    }
    const tail = log === '' ? '' : `\nCompiler log:\n${log}`;
    return new CompileError(`${cause.message}.${note}${tail}`, {
      code: result,
      api: 'nvrtcCompileProgram',
      cause,
      log,
    });
  }

  #readLogBytes(program: NvrtcProgram): Uint8Array {
    return this.#read(program, 'nvrtcGetProgramLogSize', 'nvrtcGetProgramLog');
  }

  #read(
    program: NvrtcProgram,
    sizeApi: 'nvrtcGetPTXSize' | 'nvrtcGetCUBINSize' | 'nvrtcGetProgramLogSize',
    dataApi: 'nvrtcGetPTX' | 'nvrtcGetCUBIN' | 'nvrtcGetProgramLog',
  ): Uint8Array {
    const size: Out<number> = [];
    checkNvrtc(this.#api[sizeApi](program, size), sizeApi);
    const bytes = new Uint8Array(size[0] ?? 0);
    // NVRTC always reports at least the NUL; never hand it a zero-length buffer to write.
    if (bytes.length === 0) return bytes;
    checkNvrtc(this.#api[dataApi](program, bytes), dataApi);
    return bytes;
  }

  #destroy(program: NvrtcProgram): void {
    try {
      checkNvrtc(this.#api.nvrtcDestroyProgram([program]), 'nvrtcDestroyProgram');
    } catch (error) {
      process.emitWarning(error as Error);
    }
  }
}
