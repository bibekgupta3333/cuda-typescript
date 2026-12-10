import type { InOut, NvrtcApi, NvrtcProgram, NvrtcResult, Out } from '../src/index.js';

const encoder = new TextEncoder();
const cString = (text: string): Uint8Array => encoder.encode(`${text}\0`);

/**
 * Writes an output parameter the way koffi does: only into an existing slot, so a
 * caller that passes `[]` instead of `[null]` sees nothing (as with real koffi).
 */
const write = <T>(out: (T | null)[], value: T | null): void => {
  if (out.length > 0) out.splice(0, 1, value);
};

/** The program handle the fake hands out (handles are branded `bigint` addresses). */
export const FAKE_PROGRAM = 0x7f00_1000n as NvrtcProgram;

/**
 * A no-GPU {@link NvrtcApi} for tests: every call is recorded and returns
 * `results[method]` (default `NVRTC_SUCCESS`). Outputs come from the public fields.
 * Because it `implements` the interface, the compiler keeps it in step with the
 * interface; the declaration-table test compares it against `NVRTC_DECLARATIONS`.
 */
export class FakeNvrtc implements NvrtcApi {
  public readonly calls: { readonly method: string; readonly args: readonly unknown[] }[] = [];
  public readonly results: Partial<Record<keyof NvrtcApi, NvrtcResult>> = {};
  public versionMajor = 13;
  public versionMinor = 0;
  /** An illustrative `nvrtcGetSupportedArchs` list (not copied from a real library). */
  public archs: readonly number[] = [75, 80, 86, 87, 89, 90, 100, 101, 103, 120, 121];
  public log = '';
  public ptx = '.version 9.0\n.target sm_90\n';
  public cubin = new Uint8Array([0x7f, 0x45, 0x4c, 0x46]);
  /** Written by `nvrtcCreateProgram`; set to `undefined` to fake a broken binding. */
  public program: NvrtcProgram | undefined = FAKE_PROGRAM;
  /** Overrides the reported sizes, to fake an empty output. */
  public readonly sizes: Partial<Record<'ptx' | 'cubin' | 'log', number>> = {};
  /** Settles the compile promise; replace to delay or reject it. */
  public compileGate: () => Promise<void> = () => Promise.resolve();

  public nvrtcVersion(major: Out<number>, minor: Out<number>): NvrtcResult {
    write(major, this.versionMajor);
    write(minor, this.versionMinor);
    return this.#record('nvrtcVersion', [major, minor]);
  }
  public nvrtcGetNumSupportedArchs(count: Out<number>): NvrtcResult {
    write(count, this.archs.length);
    return this.#record('nvrtcGetNumSupportedArchs', [count]);
  }
  public nvrtcGetSupportedArchs(archs: Int32Array): NvrtcResult {
    archs.set(this.archs.slice(0, archs.length));
    return this.#record('nvrtcGetSupportedArchs', [archs]);
  }
  public nvrtcCreateProgram(
    program: Out<NvrtcProgram>,
    source: string,
    name: string | null,
    headerCount: number,
    headers: readonly string[] | null,
    includeNames: readonly string[] | null,
  ): NvrtcResult {
    const result = this.#record('nvrtcCreateProgram', [
      program,
      source,
      name,
      headerCount,
      headers,
      includeNames,
    ]);
    if (result === 0 && this.program !== undefined) write(program, this.program);
    return result;
  }
  public nvrtcDestroyProgram(program: InOut<NvrtcProgram>): NvrtcResult {
    const result = this.#record('nvrtcDestroyProgram', [program[0]]);
    if (result === 0) write(program, null);
    return result;
  }
  public async nvrtcCompileProgram(
    program: NvrtcProgram,
    optionCount: number,
    options: readonly string[] | null,
  ): Promise<NvrtcResult> {
    const result = this.#record('nvrtcCompileProgram', [program, optionCount, options]);
    await this.compileGate();
    return result;
  }
  public nvrtcGetPTXSize(program: NvrtcProgram, bytes: Out<number>): NvrtcResult {
    write(bytes, this.sizes.ptx ?? cString(this.ptx).length);
    return this.#record('nvrtcGetPTXSize', [program, bytes]);
  }
  public nvrtcGetPTX(program: NvrtcProgram, ptx: Uint8Array): NvrtcResult {
    ptx.set(cString(this.ptx).subarray(0, ptx.length));
    return this.#record('nvrtcGetPTX', [program, ptx]);
  }
  public nvrtcGetCUBINSize(program: NvrtcProgram, bytes: Out<number>): NvrtcResult {
    write(bytes, this.sizes.cubin ?? this.cubin.length);
    return this.#record('nvrtcGetCUBINSize', [program, bytes]);
  }
  public nvrtcGetCUBIN(program: NvrtcProgram, cubin: Uint8Array): NvrtcResult {
    cubin.set(this.cubin.subarray(0, cubin.length));
    return this.#record('nvrtcGetCUBIN', [program, cubin]);
  }
  public nvrtcGetProgramLogSize(program: NvrtcProgram, bytes: Out<number>): NvrtcResult {
    write(bytes, this.sizes.log ?? cString(this.log).length);
    return this.#record('nvrtcGetProgramLogSize', [program, bytes]);
  }
  public nvrtcGetProgramLog(program: NvrtcProgram, log: Uint8Array): NvrtcResult {
    log.set(cString(this.log).subarray(0, log.length));
    return this.#record('nvrtcGetProgramLog', [program, log]);
  }

  #record(method: keyof NvrtcApi, args: readonly unknown[]): NvrtcResult {
    this.calls.push({ method, args });
    return this.results[method] ?? 0;
  }
}
