import { CompileError } from '@cuda-typescript/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  NVRTC_RESULT,
  NvrtcCompiler,
  NvrtcError,
  type NvrtcApi,
  type NvrtcCompileOptions,
} from '../src/index.js';
import { FAKE_PROGRAM, FakeNvrtc } from './fake-nvrtc.js';

const code = NVRTC_RESULT.codeOf.bind(NVRTC_RESULT);
const SOURCE = 'extern "C" __global__ void add(float *x) { x[threadIdx.x] += 1.0f; }';
const SM_86: NvrtcCompileOptions = { capability: { major: 8, minor: 6 }, offThreadJit: false };
const FUTURE_GPU: NvrtcCompileOptions = { capability: { major: 15, minor: 0 }, offThreadJit: true };

const setup = (): { nvrtc: FakeNvrtc; compiler: NvrtcCompiler } => {
  const nvrtc = new FakeNvrtc();
  return { nvrtc, compiler: new NvrtcCompiler(nvrtc) };
};

const methods = (nvrtc: FakeNvrtc): string[] => nvrtc.calls.map(({ method }) => method);
const callsTo = (nvrtc: FakeNvrtc, method: keyof NvrtcApi): (readonly unknown[])[] =>
  nvrtc.calls.filter((call) => call.method === method).map(({ args }) => args);

const rejection = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('NvrtcCompiler.compile: success', () => {
  it('emits CUBIN for a supported arch, passes options through and destroys the program', async () => {
    const { nvrtc, compiler } = setup();
    nvrtc.log = 'warning: unused variable';
    const result = await compiler.compile(SOURCE, {
      ...SM_86,
      name: 'add.cu',
      options: ['-std=c++17', '--use_fast_math'],
    });
    expect(result.target).toMatchObject({ kind: 'cubin', archName: 'sm_86' });
    expect(result.image).toEqual(nvrtc.cubin);
    expect(result.log).toBe('warning: unused variable');
    expect(Object.isFrozen(result)).toBe(true);
    expect(callsTo(nvrtc, 'nvrtcCreateProgram')[0]?.slice(1)).toEqual([
      SOURCE,
      'add.cu',
      0,
      null,
      null,
    ]);
    expect(callsTo(nvrtc, 'nvrtcCompileProgram')).toEqual([
      [FAKE_PROGRAM, 3, ['-std=c++17', '--use_fast_math', '-arch=sm_86']],
    ]);
    expect(methods(nvrtc)).toEqual([
      'nvrtcGetNumSupportedArchs',
      'nvrtcGetSupportedArchs',
      'nvrtcCreateProgram',
      'nvrtcCompileProgram',
      'nvrtcGetCUBINSize',
      'nvrtcGetCUBIN',
      'nvrtcGetProgramLogSize',
      'nvrtcGetProgramLog',
      'nvrtcDestroyProgram',
    ]);
  });

  it('emits NUL-terminated PTX for an unsupported arch when an off-thread JIT exists', async () => {
    const { nvrtc, compiler } = setup();
    const result = await compiler.compile(SOURCE, FUTURE_GPU);
    expect(result.target).toMatchObject({
      kind: 'ptx',
      archName: 'compute_121',
      needsOffThreadJit: true,
    });
    expect(new TextDecoder().decode(result.image)).toBe(`${nvrtc.ptx}\0`);
    expect(callsTo(nvrtc, 'nvrtcCompileProgram')[0]?.[2]).toEqual(['-arch=compute_121']);
    expect(methods(nvrtc)).toContain('nvrtcGetPTX');
    expect(methods(nvrtc)).not.toContain('nvrtcGetCUBIN');
  });

  it('passes in-memory headers as parallel source and include-name arrays', async () => {
    const { nvrtc, compiler } = setup();
    await compiler.compile(SOURCE, {
      ...SM_86,
      headers: { 'a.h': '#define A 1', 'b/c.h': '#define C 3' },
    });
    expect(callsTo(nvrtc, 'nvrtcCreateProgram')[0]?.slice(2)).toEqual([
      null,
      2,
      ['#define A 1', '#define C 3'],
      ['a.h', 'b/c.h'],
    ]);
  });

  it('returns an empty log and image without reading zero-length buffers', async () => {
    const { nvrtc, compiler } = setup();
    nvrtc.sizes.log = 0;
    nvrtc.sizes.cubin = 0;
    const result = await compiler.compile(SOURCE, SM_86);
    expect(result.log).toBe('');
    expect(result.image).toHaveLength(0);
    expect(methods(nvrtc)).not.toContain('nvrtcGetProgramLog');
    expect(methods(nvrtc)).not.toContain('nvrtcGetCUBIN');
  });

  it('keeps the JS thread free while the compile is pending', async () => {
    const { nvrtc, compiler } = setup();
    let release = (): void => undefined;
    nvrtc.compileGate = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const compiled = compiler.compile(SOURCE, SM_86);
    let ticked = false;
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        ticked = true;
        resolve();
      }, 1);
    });
    expect(ticked).toBe(true);
    expect(methods(nvrtc)).not.toContain('nvrtcDestroyProgram');
    release();
    await expect(compiled).resolves.toMatchObject({ target: { kind: 'cubin' } });
  });

  it('reads the supported archs once', async () => {
    const { nvrtc, compiler } = setup();
    await compiler.compile(SOURCE, SM_86);
    await compiler.compile(SOURCE, SM_86);
    expect(callsTo(nvrtc, 'nvrtcGetSupportedArchs')).toHaveLength(1);
    expect(compiler.supportedArchs()).toEqual(nvrtc.archs);
    expect(Object.isFrozen(compiler.supportedArchs())).toBe(true);
  });
});

describe('NvrtcCompiler.compile: compile failures carry the log', () => {
  it.each(['NVRTC_ERROR_COMPILATION', 'NVRTC_ERROR_INVALID_OPTION'] as const)(
    'maps %s to CompileError with the log, the code and an NvrtcError cause',
    async (name) => {
      const { nvrtc, compiler } = setup();
      nvrtc.results.nvrtcCompileProgram = code(name);
      nvrtc.log = 'add.cu(1): error: identifier "y" is undefined\n1 error detected';
      const error = await rejection(compiler.compile(SOURCE, SM_86));
      expect(error).toBeInstanceOf(CompileError);
      expect(error).toMatchObject({
        code: code(name),
        api: 'nvrtcCompileProgram',
        log: nvrtc.log,
      });
      const { message, cause } = error as CompileError;
      expect(message).toContain(name);
      expect(message).toContain('identifier "y" is undefined');
      expect(cause).toBeInstanceOf(NvrtcError);
      expect(cause).toMatchObject({ code: code(name), resultName: name });
      expect(methods(nvrtc).at(-1)).toBe('nvrtcDestroyProgram');
    },
  );

  it('keeps the compile error when the log is empty', async () => {
    const { nvrtc, compiler } = setup();
    nvrtc.results.nvrtcCompileProgram = code('NVRTC_ERROR_COMPILATION');
    const error = await rejection(compiler.compile(SOURCE, SM_86));
    expect(error).toMatchObject({ code: 6, log: '' });
    expect((error as Error).message).not.toContain('Compiler log');
  });

  it('keeps the compile error, and says why, when the log cannot be read', async () => {
    const { nvrtc, compiler } = setup();
    nvrtc.results.nvrtcCompileProgram = code('NVRTC_ERROR_COMPILATION');
    nvrtc.results.nvrtcGetProgramLog = code('NVRTC_ERROR_INVALID_PROGRAM');
    const error = await rejection(compiler.compile(SOURCE, SM_86));
    expect(error).toBeInstanceOf(CompileError);
    expect(error).toMatchObject({ code: 6, log: '' });
    expect((error as Error).message).toContain('program log could not be read');
    expect((error as Error).message).toContain('NVRTC_ERROR_INVALID_PROGRAM');
    expect(methods(nvrtc).at(-1)).toBe('nvrtcDestroyProgram');
  });
});

describe('NvrtcCompiler.compile: other compile failures stay NvrtcError', () => {
  it.each([
    'NVRTC_ERROR_OUT_OF_MEMORY',
    'NVRTC_ERROR_INVALID_INPUT',
    'NVRTC_ERROR_INVALID_PROGRAM',
    'NVRTC_ERROR_BUILTIN_OPERATION_FAILURE',
    'NVRTC_ERROR_TIME_FILE_WRITE_FAILED',
    'NVRTC_ERROR_CANCELLED',
    'NVRTC_ERROR_INTERNAL_ERROR',
  ] as const)('%s is an NvrtcError carrying the log', async (name) => {
    const { nvrtc, compiler } = setup();
    nvrtc.results.nvrtcCompileProgram = code(name);
    nvrtc.log = 'nvrtc: internal detail';
    const error = await rejection(compiler.compile(SOURCE, SM_86));
    expect(error).toBeInstanceOf(NvrtcError);
    expect(error).not.toBeInstanceOf(CompileError);
    expect(error).toMatchObject({
      code: code(name),
      resultName: name,
      api: 'nvrtcCompileProgram',
      log: 'nvrtc: internal detail',
    });
    expect((error as Error).message).toContain('nvrtc: internal detail');
    expect(methods(nvrtc).at(-1)).toBe('nvrtcDestroyProgram');
  });

  it('leaves log undefined when NVRTC wrote none', async () => {
    const { nvrtc, compiler } = setup();
    nvrtc.results.nvrtcCompileProgram = code('NVRTC_ERROR_OUT_OF_MEMORY');
    const error = await rejection(compiler.compile(SOURCE, SM_86));
    expect(error).toBeInstanceOf(NvrtcError);
    expect(error).toMatchObject({ code: 1, log: undefined });
    expect((error as Error).message).not.toContain('Program log');
  });

  it('keeps the NvrtcError when the log cannot be read', async () => {
    const { nvrtc, compiler } = setup();
    nvrtc.results.nvrtcCompileProgram = code('NVRTC_ERROR_OUT_OF_MEMORY');
    nvrtc.results.nvrtcGetProgramLogSize = code('NVRTC_ERROR_INVALID_PROGRAM');
    expect(await rejection(compiler.compile(SOURCE, SM_86))).toMatchObject({
      code: 1,
      api: 'nvrtcCompileProgram',
      log: undefined,
    });
  });

  it('keeps a compile result newer than the table', async () => {
    const { nvrtc, compiler } = setup();
    nvrtc.results.nvrtcCompileProgram = 77;
    const error = await rejection(compiler.compile(SOURCE, SM_86));
    expect(error).toBeInstanceOf(NvrtcError);
    expect(error).toMatchObject({ code: 77, resultName: undefined });
  });
});

describe('NvrtcCompiler.compile: architecture errors', () => {
  it('throws CompileError naming the arch when PTX is needed but no off-thread JIT exists', async () => {
    const { nvrtc, compiler } = setup();
    const error = await rejection(compiler.compile(SOURCE, { ...FUTURE_GPU, offThreadJit: false }));
    expect(error).toBeInstanceOf(CompileError);
    expect((error as Error).message).toContain('sm_150');
    expect((error as Error).message).toContain('compute_121');
    expect(methods(nvrtc)).not.toContain('nvrtcCreateProgram');
  });

  it('throws CompileError naming the arch when NVRTC only supports newer archs', async () => {
    const { nvrtc, compiler } = setup();
    const error = await rejection(
      compiler.compile(SOURCE, { capability: { major: 6, minor: 1 }, offThreadJit: true }),
    );
    expect(error).toBeInstanceOf(CompileError);
    expect((error as Error).message).toContain('sm_61');
    expect(methods(nvrtc)).not.toContain('nvrtcCreateProgram');
  });

  it.each(['-arch=sm_90', '--gpu-architecture=compute_90', '-arch'])(
    'rejects a caller-supplied %s with RangeError before creating anything',
    async (option) => {
      const { nvrtc, compiler } = setup();
      await expect(compiler.compile(SOURCE, { ...SM_86, options: [option] })).rejects.toThrow(
        RangeError,
      );
      expect(nvrtc.calls).toEqual([]);
    },
  );

  it('accepts options that only start like an arch flag', async () => {
    const { compiler } = setup();
    await expect(
      compiler.compile(SOURCE, { ...SM_86, options: ['-arch-ish'] }),
    ).resolves.toBeDefined();
  });
});

describe('NvrtcCompiler: every other NVRTC failure is an NvrtcError (fault injection)', () => {
  it.each([
    ['nvrtcGetNumSupportedArchs', 'NVRTC_ERROR_INTERNAL_ERROR', false],
    ['nvrtcGetSupportedArchs', 'NVRTC_ERROR_INTERNAL_ERROR', false],
    ['nvrtcCreateProgram', 'NVRTC_ERROR_PROGRAM_CREATION_FAILURE', false],
    ['nvrtcGetCUBINSize', 'NVRTC_ERROR_INVALID_PROGRAM', true],
    ['nvrtcGetCUBIN', 'NVRTC_ERROR_INVALID_PROGRAM', true],
    ['nvrtcGetProgramLogSize', 'NVRTC_ERROR_INVALID_PROGRAM', true],
    ['nvrtcGetProgramLog', 'NVRTC_ERROR_INVALID_PROGRAM', true],
  ] as const)('%s failing with %s', async (method, name, destroys) => {
    const { nvrtc, compiler } = setup();
    nvrtc.results[method] = code(name);
    const error = await rejection(compiler.compile(SOURCE, SM_86));
    expect(error).toBeInstanceOf(NvrtcError);
    expect(error).toMatchObject({ code: code(name), resultName: name, api: method });
    expect(methods(nvrtc).includes('nvrtcDestroyProgram')).toBe(destroys);
  });

  it.each([
    ['nvrtcGetPTXSize', 'NVRTC_ERROR_INVALID_PROGRAM'],
    ['nvrtcGetPTX', 'NVRTC_ERROR_OUT_OF_MEMORY'],
  ] as const)('%s failing with %s on the PTX path', async (method, name) => {
    const { nvrtc, compiler } = setup();
    nvrtc.results[method] = code(name);
    expect(await rejection(compiler.compile(SOURCE, FUTURE_GPU))).toMatchObject({
      code: code(name),
      api: method,
    });
    expect(methods(nvrtc).at(-1)).toBe('nvrtcDestroyProgram');
  });

  it('warns instead of throwing when destroying the program fails, keeping the result', async () => {
    const { nvrtc, compiler } = setup();
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    nvrtc.results.nvrtcDestroyProgram = code('NVRTC_ERROR_INVALID_PROGRAM');
    await expect(compiler.compile(SOURCE, SM_86)).resolves.toMatchObject({
      target: { kind: 'cubin' },
    });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toMatchObject({
      api: 'nvrtcDestroyProgram',
      resultName: 'NVRTC_ERROR_INVALID_PROGRAM',
    });
  });

  it('keeps the compile error when destroying the program also fails', async () => {
    const { nvrtc, compiler } = setup();
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    nvrtc.results.nvrtcCompileProgram = code('NVRTC_ERROR_COMPILATION');
    nvrtc.results.nvrtcDestroyProgram = code('NVRTC_ERROR_INVALID_PROGRAM');
    expect(await rejection(compiler.compile(SOURCE, SM_86))).toBeInstanceOf(CompileError);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('destroys the program when the async compile call itself rejects', async () => {
    const { nvrtc, compiler } = setup();
    const failure = new Error('koffi could not marshal the options');
    nvrtc.compileGate = () => Promise.reject(failure);
    expect(await rejection(compiler.compile(SOURCE, SM_86))).toBe(failure);
    expect(methods(nvrtc).at(-1)).toBe('nvrtcDestroyProgram');
  });

  it('refuses a binding that reports success without writing a program', async () => {
    const { nvrtc, compiler } = setup();
    nvrtc.program = undefined;
    await expect(compiler.compile(SOURCE, SM_86)).rejects.toThrow(TypeError);
    expect(methods(nvrtc)).not.toContain('nvrtcDestroyProgram');
  });
});

describe('NvrtcCompiler.version', () => {
  it('reads nvrtcVersion', () => {
    const { nvrtc, compiler } = setup();
    nvrtc.versionMajor = 12;
    nvrtc.versionMinor = 8;
    expect(compiler.version()).toEqual({ major: 12, minor: 8 });
  });

  it('throws NvrtcError when nvrtcVersion fails', () => {
    const { nvrtc, compiler } = setup();
    nvrtc.results.nvrtcVersion = code('NVRTC_ERROR_INVALID_INPUT');
    expect(() => compiler.version()).toThrow(NvrtcError);
  });
});
