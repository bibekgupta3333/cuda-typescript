import { describe, expect, it } from 'vitest';

import { verifyVectorAdd } from '../src/verify-vector-add.ts';

const a = new Float32Array([1.5, 0.1, -2, 1e30]);
const b = new Float32Array([2.25, 0.2, 2, 1e30]);
const sum = () => a.map((value, i) => value + (b[i] ?? 0));

describe('verifyVectorAdd', () => {
  it('accepts the correctly rounded f32 sum', () => {
    expect(() => {
      verifyVectorAdd(a, b, sum());
    }).not.toThrow();
  });

  it('names the mismatch count and the first wrong element', () => {
    const c = sum();
    c[1] = Math.fround(0.3) + 2 ** -25; // one ulp away from 0.1f + 0.2f
    c[3] = 0;
    expect(() => {
      verifyVectorAdd(a, b, c);
    }).toThrow(
      /2 of 4 elements differ from the CPU; first at index 1: GPU .*, CPU 0\.30000001192092896/,
    );
  });

  it('treats -0 and +0 as different', () => {
    const zeros = new Float32Array([-0]);
    expect(() => {
      verifyVectorAdd(zeros, zeros, new Float32Array([0]));
    }).toThrow(/1 of 1 elements/);
  });

  it('rejects arrays of different lengths with a RangeError', () => {
    expect(() => {
      verifyVectorAdd(a, b, new Float32Array(3));
    }).toThrow(RangeError);
  });
});
