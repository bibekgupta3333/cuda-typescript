import koffi from 'koffi';
import { describe, expect, it } from 'vitest';

import type { Out } from '../src/index.js';

/**
 * Regression test for the `Out<T>` convention, through real koffi and the C library
 * (no GPU): koffi writes an `_Out_` value only into an existing slot, so callers must
 * pass `[null]`. An empty array stays empty.
 */
const libc = koffi.load(process.platform === 'win32' ? 'ucrtbase.dll' : null);
const frexp = libc.func('double frexp(double x, _Out_ int *exp)');

describe('koffi _Out_ parameters', () => {
  it('writes the value into a [null] slot', () => {
    const exponent: Out<number> = [null];
    expect(frexp(8, exponent)).toBe(0.5);
    expect(exponent).toEqual([4]);
  });

  it('leaves an empty array empty, which is why Out<T> is [T | null]', () => {
    const empty: unknown[] = [];
    frexp(8, empty);
    expect(empty).toEqual([]);
  });

  it.runIf(process.platform !== 'win32')(
    'returns pointers as bigint addresses, the runtime type of driver handles',
    () => {
      const memory: Out<bigint> = [null];
      const posixMemalign = libc.func(
        'int posix_memalign(_Out_ void **memptr, size_t alignment, size_t size)',
      );
      const free = libc.func('void free(void *p)');
      expect(posixMemalign(memory, 64, 128)).toBe(0);
      expect(typeof memory[0]).toBe('bigint');
      free(memory[0]);
    },
  );
});
