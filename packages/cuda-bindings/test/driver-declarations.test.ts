import { BackendUnavailableError } from '@cuda-typescript/core';
import koffi from 'koffi';
import { describe, expect, it } from 'vitest';

import {
  bindDriver,
  declareDriverTypes,
  DRIVER_DECLARATIONS,
  DRIVER_FLAGS,
  symbolOf,
} from '../src/index.js';
import { FakeCudaDriver } from './support/index.js';

const declarations = Object.entries(DRIVER_DECLARATIONS);

/** Methods of a class instance, from its prototype (accessors such as `calls` excluded). */
const methodsOf = (instance: object): string[] =>
  Object.entries(Object.getOwnPropertyDescriptors(Object.getPrototypeOf(instance)))
    .filter(([name, { value }]) => name !== 'constructor' && typeof value === 'function')
    .map(([name]) => name);

const parameterCount = (signature: string): number => {
  const list = /\((.*)\)/.exec(signature)?.[1]?.trim() ?? '';
  return list === '' || list === 'void' ? 0 : list.split(',').length;
};

describe('DRIVER_DECLARATIONS', () => {
  const fake = new FakeCudaDriver();

  it('has exactly one declaration per CudaDriverApi method', () => {
    expect(Object.keys(DRIVER_DECLARATIONS).toSorted()).toEqual(methodsOf(fake).toSorted());
  });

  it.each(declarations)('%s takes as many arguments as its C signature', (method, declaration) => {
    const implementation = (fake as unknown as Record<string, (...args: unknown[]) => unknown>)[
      method
    ];
    expect(implementation?.length).toBe(parameterCount(declaration.signature));
  });

  it.each(declarations)('%s binds the API name or its _v2 ABI symbol', (method, declaration) => {
    expect([method, `${method}_v2`]).toContain(symbolOf(declaration));
    expect(declaration.signature).toMatch(/^CUresult /);
  });

  it('flags exactly the calls that may block (ADR 0009)', () => {
    expect(
      declarations
        .filter(([, { mayBlock }]) => mayBlock)
        .map(([method]) => method)
        .toSorted(),
    ).toEqual([
      'cuDevicePrimaryCtxReset',
      'cuEventSynchronize',
      'cuMemFree',
      'cuMemFreeHost',
      'cuModuleLoadData',
    ]);
  });

  it('includes the stream-ordered calls ADR 0009 relies on', () => {
    expect(Object.keys(DRIVER_DECLARATIONS)).toEqual(
      expect.arrayContaining([
        'cuMemFreeAsync',
        'cuStreamWaitEvent',
        'cuEventRecord',
        'cuEventQuery',
        'cuLaunchHostFunc',
        'cuMemHostAlloc',
        'cuDevicePrimaryCtxReset',
      ]),
    );
  });

  it('is frozen', () => {
    expect(Object.isFrozen(DRIVER_DECLARATIONS)).toBe(true);
    for (const [, declaration] of declarations) expect(Object.isFrozen(declaration)).toBe(true);
  });
});

describe('symbolOf', () => {
  it('reads the function name from a signature', () => {
    expect(symbolOf({ signature: 'void *  foo_v2 (int x)' })).toBe('foo_v2');
  });

  it('rejects a malformed signature', () => {
    expect(() => symbolOf({ signature: 'not a prototype' })).toThrow(SyntaxError);
  });
});

describe('koffi parses every declaration (no GPU or libcuda needed)', () => {
  declareDriverTypes(koffi);

  it.each(declarations)('%s', (_method, { signature }) => {
    expect(() => koffi.proto(signature)).not.toThrow();
  });

  it('declares the types only once per koffi instance', () => {
    expect(() => {
      declareDriverTypes(koffi);
    }).not.toThrow();
  });

  it('makes handles pointer-sized and CUdeviceptr 64-bit', () => {
    expect(koffi.sizeof('CUstream')).toBe(koffi.sizeof('void *'));
    expect(koffi.sizeof('CUdeviceptr')).toBe(8);
  });
});

describe('bindDriver', () => {
  it('binds every signature in declaration order', () => {
    const signatures: string[] = [];
    const api = bindDriver({
      func: (signature) => {
        signatures.push(signature);
        return () => 0;
      },
    });
    expect(signatures).toEqual(declarations.map(([, { signature }]) => signature));
    expect(api.cuInit(0)).toBe(0);
    expect(Object.isFrozen(api)).toBe(true);
  });

  it('reports a missing symbol as BackendUnavailableError naming it', () => {
    const missing = new Error('Cannot find function cuMemFreeAsync');
    const error = (() => {
      try {
        bindDriver({
          func: (signature) => {
            if (signature.includes('cuMemFreeAsync')) throw missing;
            return () => 0;
          },
        });
      } catch (caught) {
        return caught;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({ api: 'cuMemFreeAsync', cause: missing });
    expect((error as Error).message).toContain('cuMemFreeAsync');
  });
});

describe('DRIVER_FLAGS', () => {
  it('holds the documented values', () => {
    expect(DRIVER_FLAGS).toEqual({
      CU_EVENT_DEFAULT: 0,
      CU_EVENT_BLOCKING_SYNC: 1,
      CU_EVENT_DISABLE_TIMING: 2,
      CU_EVENT_WAIT_DEFAULT: 0,
      CU_STREAM_DEFAULT: 0,
      CU_STREAM_NON_BLOCKING: 1,
      CU_MEMHOSTALLOC_PORTABLE: 1,
    });
    expect(Object.isFrozen(DRIVER_FLAGS)).toBe(true);
  });
});
