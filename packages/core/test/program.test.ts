import { describe, expect, it } from 'vitest';

import { Program, UnsupportedKernelLanguageError } from '@cuda-typescript/core';

const untyped = (value: unknown): never => value as never;

const CUDA = 'extern "C" __global__ void add() {}';
const MSL = 'kernel void add() {}';

describe('Program', () => {
  it('keeps the entry point and the source of each dialect', () => {
    const program = new Program({ cuda: CUDA, metal: MSL }, { entryPoint: 'add' });
    expect(program.entryPoint).toBe('add');
    expect(program.languages).toEqual(['cuda-cpp', 'msl']);
    expect(program.sourceFor('cuda-cpp')).toBe(CUDA);
    expect(program.sourceFor('msl')).toBe(MSL);
  });

  it('accepts a single dialect', () => {
    expect(new Program({ metal: MSL }, { entryPoint: 'add' }).languages).toEqual(['msl']);
    expect(new Program({ cuda: CUDA }, { entryPoint: 'add' }).languages).toEqual(['cuda-cpp']);
  });

  it('is immutable and unaffected by later changes to its input', () => {
    const source = { metal: MSL };
    const program = new Program(source, { entryPoint: 'add' });
    source.metal = 'changed';
    expect(program.sourceFor('msl')).toBe(MSL);
    expect(Object.isFrozen(program)).toBe(true);
    expect(Object.isFrozen(program.languages)).toBe(true);
  });

  it('throws UnsupportedKernelLanguageError for a missing dialect', () => {
    const program = new Program({ cuda: CUDA }, { entryPoint: 'add' });
    const error = (() => {
      try {
        program.sourceFor('msl');
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(UnsupportedKernelLanguageError);
    expect((error as UnsupportedKernelLanguageError).message).toBe(
      'Program "add" has no msl source (it has: cuda-cpp)',
    );
    expect((error as UnsupportedKernelLanguageError).supported).toEqual(['msl']);
  });

  it.each<[string, unknown]>([
    ['no dialect', {}],
    ['only undefined dialects', { cuda: undefined, metal: undefined }],
  ])('rejects %s with TypeError', (_name, source) => {
    expect(() => new Program(untyped(source), { entryPoint: 'add' })).toThrow(
      'Program needs source for at least one of: cuda, metal',
    );
  });

  it('rejects a non-string dialect with TypeError', () => {
    expect(() => new Program(untyped({ metal: 42 }), { entryPoint: 'add' })).toThrow(
      new TypeError('Program source.metal must be a string'),
    );
  });

  it.each(['', 7, undefined])('rejects the entry point %j with TypeError', (entryPoint) => {
    expect(() => new Program({ metal: MSL }, untyped({ entryPoint }))).toThrow(
      new TypeError('Program entryPoint must be a non-empty string'),
    );
  });
});
