import { describe, expect, it } from 'vitest';

import { FLOAT_DTYPES, type FloatDType, ulpDistance } from '../src/index.js';

const DTYPES: readonly FloatDType[] = ['f32', 'f64'];

describe.each(DTYPES)('ulpDistance (%s)', (dtype) => {
  const { epsilon, minNormal, minSubnormal, maxFinite } = FLOAT_DTYPES[dtype];
  const largestSubnormal = minNormal - minSubnormal;

  it('is 0 for equal values and 1 for neighbours', () => {
    expect(ulpDistance(1, 1, dtype)).toBe(0);
    expect(ulpDistance(1, 1 + epsilon, dtype)).toBe(1);
    expect(ulpDistance(-1, -(1 + epsilon), dtype)).toBe(1);
    expect(ulpDistance(1, 1 + 4 * epsilon, dtype)).toBe(4);
  });

  it('is symmetric', () => {
    expect(ulpDistance(1 + 3 * epsilon, 1, dtype)).toBe(ulpDistance(1, 1 + 3 * epsilon, dtype));
  });

  it('treats +0 and -0 as the same value', () => {
    expect(ulpDistance(0, -0, dtype)).toBe(0);
    expect(ulpDistance(-0, minSubnormal, dtype)).toBe(1);
  });

  it('counts both sides when crossing zero', () => {
    expect(ulpDistance(minSubnormal, -minSubnormal, dtype)).toBe(2);
    expect(ulpDistance(2 * minSubnormal, -minSubnormal, dtype)).toBe(3);
  });

  it('steps through subnormals one ulp at a time', () => {
    expect(ulpDistance(0, minSubnormal, dtype)).toBe(1);
    expect(ulpDistance(largestSubnormal, minNormal, dtype)).toBe(1);
    expect(ulpDistance(minSubnormal, 3 * minSubnormal, dtype)).toBe(2);
  });

  it('places infinities one ulp beyond the largest finite value', () => {
    expect(ulpDistance(maxFinite, Number.POSITIVE_INFINITY, dtype)).toBe(1);
    expect(ulpDistance(-maxFinite, Number.NEGATIVE_INFINITY, dtype)).toBe(1);
  });

  it('returns Infinity when either value is NaN', () => {
    expect(ulpDistance(Number.NaN, 1, dtype)).toBe(Number.POSITIVE_INFINITY);
    expect(ulpDistance(1, Number.NaN, dtype)).toBe(Number.POSITIVE_INFINITY);
    expect(ulpDistance(Number.NaN, Number.NaN, dtype)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('ulpDistance dtype specifics', () => {
  it('measures in the ulps of the given dtype', () => {
    expect(ulpDistance(1, 2, 'f32')).toBe(2 ** 23);
    expect(ulpDistance(1, 2, 'f64')).toBe(2 ** 52);
  });

  it('spans the whole f32 range between the infinities', () => {
    // +Inf is bit pattern 0x7f800000; -Inf mirrors it across zero.
    expect(ulpDistance(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, 'f32')).toBe(
      2 * 0x7f80_0000,
    );
  });

  it('rejects values that are not representable as f32', () => {
    expect(() => ulpDistance(0.1, 0.1, 'f32')).toThrow(
      new RangeError('0.1 is not representable as f32'),
    );
    expect(() => ulpDistance(1, 2 ** -149 / 2 + 2 ** -160, 'f32')).toThrow(RangeError);
    expect(ulpDistance(0.1, 0.1, 'f64')).toBe(0);
  });
});
