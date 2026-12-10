import { BackendUnavailableError } from '@cuda-typescript/core';
import koffi from 'koffi';
import { describe, expect, it } from 'vitest';

import {
  bindNvrtc,
  declareDriverTypes,
  declareNvrtcTypes,
  NVRTC_DECLARATIONS,
  symbolOf,
  type KoffiLibrary,
} from '../src/index.js';
import { FAKE_PROGRAM, FakeNvrtc } from './fake-nvrtc.js';

const declarations = Object.entries(NVRTC_DECLARATIONS);

const methodsOf = (instance: object): string[] =>
  Object.getOwnPropertyNames(Object.getPrototypeOf(instance)).filter(
    (name) => name !== 'constructor',
  );

const parameterCount = (signature: string): number => {
  const list = /\((.*)\)/.exec(signature)?.[1]?.trim() ?? '';
  return list === '' || list === 'void' ? 0 : list.split(',').length;
};

const catchError = (action: () => unknown): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
};

/** A stand-in for a koffi function: sync calls return 0, async calls report through the callback. */
const fakeKoffiFunction = (
  onAsync: (args: unknown[], callback: (error: unknown, result: unknown) => void) => void,
): unknown =>
  Object.assign(() => 0, {
    async: (...args: unknown[]) => {
      const callback = args.pop() as (error: unknown, result: unknown) => void;
      onAsync(args, callback);
    },
  });

describe('NVRTC_DECLARATIONS', () => {
  const fake = new FakeNvrtc();

  it('has exactly one declaration per NvrtcApi method', () => {
    expect(Object.keys(NVRTC_DECLARATIONS).toSorted()).toEqual(methodsOf(fake).toSorted());
  });

  it.each(declarations)('%s takes as many arguments as its C signature', (method, declaration) => {
    const implementation = (fake as unknown as Record<string, (...args: unknown[]) => unknown>)[
      method
    ];
    expect(implementation?.length).toBe(parameterCount(declaration.signature));
  });

  it.each(declarations)('%s binds the symbol of the same name', (method, declaration) => {
    expect(symbolOf(declaration)).toBe(method);
    expect(declaration.signature).toMatch(/^nvrtcResult /);
  });

  it('binds only nvrtcCompileProgram through koffi async (ADR 0009)', () => {
    expect(declarations.filter(([, d]) => d.async).map(([method]) => method)).toEqual([
      'nvrtcCompileProgram',
    ]);
  });

  it('covers create, compile, log, PTX, CUBIN and the supported-arch query', () => {
    expect(Object.keys(NVRTC_DECLARATIONS)).toEqual(
      expect.arrayContaining([
        'nvrtcCreateProgram',
        'nvrtcCompileProgram',
        'nvrtcDestroyProgram',
        'nvrtcGetProgramLog',
        'nvrtcGetPTX',
        'nvrtcGetCUBIN',
        'nvrtcGetSupportedArchs',
      ]),
    );
  });

  it('is frozen', () => {
    expect(Object.isFrozen(NVRTC_DECLARATIONS)).toBe(true);
    for (const [, declaration] of declarations) expect(Object.isFrozen(declaration)).toBe(true);
  });
});

describe('koffi parses every NVRTC declaration (no libnvrtc needed)', () => {
  declareNvrtcTypes(koffi);

  it.each(declarations)('%s', (_method, { signature }) => {
    expect(() => koffi.proto(signature)).not.toThrow();
  });

  it('declares the types only once per koffi instance, alongside the driver types', () => {
    expect(() => {
      declareNvrtcTypes(koffi);
      declareDriverTypes(koffi);
    }).not.toThrow();
  });

  it('makes nvrtcProgram pointer-sized', () => {
    expect(koffi.sizeof('nvrtcProgram')).toBe(koffi.sizeof('void *'));
  });
});

describe('bindNvrtc', () => {
  it('binds every signature in declaration order and freezes the result', () => {
    const signatures: string[] = [];
    const api = bindNvrtc({
      func: (signature) => {
        signatures.push(signature);
        return fakeKoffiFunction(() => undefined);
      },
    });
    expect(signatures).toEqual(declarations.map(([, { signature }]) => signature));
    expect(api.nvrtcVersion([null], [null])).toBe(0);
    expect(Object.isFrozen(api)).toBe(true);
  });

  it('runs nvrtcCompileProgram through koffi async and resolves its nvrtcResult', async () => {
    const asyncCalls: unknown[][] = [];
    const api = bindNvrtc({
      func: () =>
        fakeKoffiFunction((args, callback) => {
          asyncCalls.push(args);
          setImmediate(() => {
            callback(null, 6);
          });
        }),
    });
    const pending = api.nvrtcCompileProgram(FAKE_PROGRAM, 1, ['-arch=sm_90']);
    expect(asyncCalls).toEqual([[FAKE_PROGRAM, 1, ['-arch=sm_90']]]);
    await expect(pending).resolves.toBe(6);
  });

  const failingCompile = (failure: unknown): Promise<number> =>
    bindNvrtc({
      func: () =>
        fakeKoffiFunction((_args, callback) => {
          callback(failure, undefined);
        }),
    }).nvrtcCompileProgram(FAKE_PROGRAM, 0, null);

  it('rejects with the Error koffi reports', async () => {
    const failure = new Error('koffi marshalling failed');
    await expect(failingCompile(failure)).rejects.toBe(failure);
  });

  it('wraps a non-Error koffi failure, keeping it as the cause', async () => {
    await expect(failingCompile('bad argument')).rejects.toMatchObject({
      message: 'koffi async call failed',
      cause: 'bad argument',
    });
  });

  it('reports a missing symbol as BackendUnavailableError naming it', () => {
    const missing = new Error('Cannot find function nvrtcGetCUBIN');
    const library: KoffiLibrary = {
      func: (signature) => {
        if (signature.includes('nvrtcGetCUBIN(')) throw missing;
        return fakeKoffiFunction(() => undefined);
      },
    };
    const error = catchError(() => bindNvrtc(library));
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({ api: 'nvrtcGetCUBIN', cause: missing });
    expect((error as Error).message).toContain('nvrtcGetCUBIN');
  });
});
