import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { affineU32, arbSafeInteger, assertProperty, SPIN_LCG, spinU32 } from '../src/index.js';

/** The spin kernel's loop, step by step, as the GPU runs it. */
const naiveSpin = (x: number, iterations: number): number => {
  let v = x;
  for (let k = 0; k < iterations; k += 1) v = affineU32(v, SPIN_LCG.multiplier, SPIN_LCG.increment);
  return v;
};

const arbU32 = fc
  .integer({ min: 0, max: 0x7fff_ffff })
  .chain((low) => fc.constantFrom(low, low + 0x8000_0000));

describe('affineU32', () => {
  it('wraps modulo 2^32', () => {
    expect(affineU32(0xffff_ffff, 2, 3)).toBe(1);
    expect(affineU32(5, 3, 1)).toBe(16);
  });

  it.each([
    [-1, 1, 1],
    [1.5, 1, 1],
    [1, 2 ** 32, 1],
    [1, 1, Number.NaN],
  ])('rejects (%s, %s, %s) with RangeError', (x, a, b) => {
    expect(() => affineU32(x, a, b)).toThrow(RangeError);
  });
});

describe('spinU32', () => {
  it('matches the step-by-step loop', () => {
    assertProperty(
      fc.property(
        arbU32,
        fc.integer({ min: 0, max: 300 }),
        (x, n) => spinU32(x, n) === naiveSpin(x, n),
      ),
    );
  });

  it('is the identity for 0 iterations', () => {
    expect(spinU32(1234, 0)).toBe(1234);
  });

  it('adds iteration counts when composed, including counts above 2^31', () => {
    assertProperty(
      fc.property(
        arbU32,
        arbSafeInteger(0, 2 ** 31),
        arbSafeInteger(0, 2 ** 31 - 1),
        (x, m, n) => spinU32(spinU32(x, m), n) === spinU32(x, m + n),
      ),
    );
  });

  it.each([
    [-1, 1],
    [1, -1],
    [1, 2 ** 32],
    [1, 0.5],
  ])('rejects (%s, %s) with RangeError', (x, n) => {
    expect(() => spinU32(x, n)).toThrow(RangeError);
  });
});
