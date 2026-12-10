import { describe, expect, it } from 'vitest';

import { allocateFloats, dtypeOf, elementAt, FLOAT_DTYPES } from '../src/index.js';

describe('FLOAT_DTYPES', () => {
  it('describes f32 exactly', () => {
    const f32 = FLOAT_DTYPES.f32;
    expect(f32.bytes).toBe(Float32Array.BYTES_PER_ELEMENT);
    expect(Math.fround(1 + f32.epsilon)).toBe(1 + f32.epsilon);
    expect(Math.fround(1 + f32.epsilon / 2)).toBe(1);
    expect(Math.fround(f32.maxFinite)).toBe(f32.maxFinite);
    expect(Math.fround(f32.maxFinite * (1 + f32.epsilon))).toBe(Number.POSITIVE_INFINITY);
    expect(Math.fround(f32.minSubnormal)).toBe(f32.minSubnormal);
    expect(Math.fround(f32.minSubnormal / 2)).toBe(0);
    expect(f32.minNormal).toBe(2 ** -126);
    expect(f32.round(0.1)).toBe(Math.fround(0.1));
  });

  it('describes f64 exactly', () => {
    const f64 = FLOAT_DTYPES.f64;
    expect(f64.bytes).toBe(Float64Array.BYTES_PER_ELEMENT);
    expect(f64.epsilon).toBe(Number.EPSILON);
    expect(f64.maxFinite).toBe(Number.MAX_VALUE);
    expect(f64.minSubnormal).toBe(Number.MIN_VALUE);
    expect(f64.minNormal).toBe(2.2250738585072014e-308);
    expect(f64.round(0.1)).toBe(0.1);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(FLOAT_DTYPES)).toBe(true);
    expect(Object.isFrozen(FLOAT_DTYPES.f32)).toBe(true);
    expect(Object.isFrozen(FLOAT_DTYPES.f64)).toBe(true);
  });
});

describe('dtypeOf / allocateFloats / elementAt', () => {
  it('maps typed arrays to dtypes', () => {
    expect(dtypeOf(new Float32Array(1))).toBe('f32');
    expect(dtypeOf(new Float64Array(1))).toBe('f64');
  });

  it('allocates zero-filled arrays of the dtype', () => {
    const f32 = allocateFloats('f32', 3);
    const f64 = allocateFloats('f64', 2);
    expect(f32).toBeInstanceOf(Float32Array);
    expect(Array.from(f32)).toEqual([0, 0, 0]);
    expect(f64).toBeInstanceOf(Float64Array);
    expect(f64).toHaveLength(2);
  });

  it('reads elements and returns NaN out of range', () => {
    const array = Float64Array.of(1, 2);
    expect(elementAt(array, 1)).toBe(2);
    expect(elementAt(array, 2)).toBeNaN();
    expect(elementAt(array, -1)).toBeNaN();
  });
});
