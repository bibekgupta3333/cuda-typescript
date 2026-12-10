import { describe, expect, it } from 'vitest';

import { matmul, vectorAdd } from '../src/index.js';

describe('vectorAdd', () => {
  it('adds f64 vectors element by element', () => {
    const out = vectorAdd(Float64Array.of(1, 2.5, -3), Float64Array.of(0.5, 2 ** -60, 3));
    expect(out).toBeInstanceOf(Float64Array);
    expect(Array.from(out)).toEqual([1.5, 2.5 + 2 ** -60, 0]);
  });

  it('rounds f32 sums to nearest-even like the GPU', () => {
    // 1 + 2^-24 is a tie between 1 and 1 + 2^-23 and rounds to the even neighbour, 1;
    // 1 + 3 * 2^-24 is a tie that rounds up to 1 + 2^-22.
    const out = vectorAdd(Float32Array.of(1, 1 + 2 ** -23), Float32Array.of(2 ** -24, 2 ** -24));
    expect(out).toBeInstanceOf(Float32Array);
    expect(Array.from(out)).toEqual([1, 1 + 2 ** -22]);
  });

  it('propagates special values', () => {
    const out = vectorAdd(
      Float32Array.of(Number.POSITIVE_INFINITY, Number.NaN, -0),
      Float32Array.of(Number.NEGATIVE_INFINITY, 1, -0),
    );
    expect(out[0]).toBeNaN();
    expect(out[1]).toBeNaN();
    expect(Object.is(out[2], -0)).toBe(true);
  });

  it('returns a new array and leaves the inputs untouched', () => {
    const a = Float32Array.of(1, 2);
    const b = Float32Array.of(3, 4);
    const out = vectorAdd(a, b);
    expect(out).not.toBe(a);
    expect(Array.from(a)).toEqual([1, 2]);
    expect(Array.from(b)).toEqual([3, 4]);
  });

  it('handles empty vectors', () => {
    expect(vectorAdd(new Float32Array(), new Float32Array())).toHaveLength(0);
  });

  it('rejects mixed dtypes', () => {
    expect(() =>
      vectorAdd<Float32Array | Float64Array>(new Float32Array(1), new Float64Array(1)),
    ).toThrow(new TypeError('dtype mismatch: a is f32, b is f64'));
  });

  it('rejects different lengths', () => {
    expect(() => vectorAdd(new Float64Array(2), new Float64Array(1))).toThrow(
      new RangeError('length mismatch: a has 2 elements, b has 1'),
    );
  });
});

describe('matmul', () => {
  it('multiplies row-major matrices', () => {
    // [[1, 2, 3], [4, 5, 6]] × [[7, 8], [9, 10], [11, 12]]
    const a = Float64Array.of(1, 2, 3, 4, 5, 6);
    const b = Float64Array.of(7, 8, 9, 10, 11, 12);
    const c = matmul(a, b, { m: 2, n: 2, k: 3 });
    expect(c).toBeInstanceOf(Float64Array);
    expect(Array.from(c)).toEqual([58, 64, 139, 154]);
  });

  it('multiplies non-square shapes in the right orientation', () => {
    // Column vector (3 × 1) times row vector (1 × 2) is an outer product (3 × 2).
    const c = matmul(Float32Array.of(1, 2, 3), Float32Array.of(10, 20), { m: 3, n: 2, k: 1 });
    expect(c).toBeInstanceOf(Float32Array);
    expect(Array.from(c)).toEqual([10, 20, 20, 40, 30, 60]);
  });

  it('accumulates f32 in f64 and rounds once', () => {
    // In f32, 1 + 2^-24 rounds back to 1 twice; in f64 the sum is 1 + 2^-23, an exact f32.
    const c = matmul(Float32Array.of(1, 2 ** -24, 2 ** -24), Float32Array.of(1, 1, 1), {
      m: 1,
      n: 1,
      k: 3,
    });
    expect(c[0]).toBe(1 + 2 ** -23);
  });

  it('leaves the inputs untouched', () => {
    const a = Float64Array.of(1, 2, 3, 4);
    const b = Float64Array.of(5, 6, 7, 8);
    matmul(a, b, { m: 2, n: 2, k: 2 });
    expect(Array.from(a)).toEqual([1, 2, 3, 4]);
    expect(Array.from(b)).toEqual([5, 6, 7, 8]);
  });

  it('handles zero extents', () => {
    expect(matmul(new Float32Array(), new Float32Array(), { m: 0, n: 0, k: 3 })).toHaveLength(0);
    expect(
      Array.from(matmul(new Float64Array(), new Float64Array(), { m: 2, n: 1, k: 0 })),
    ).toEqual([0, 0]);
  });

  it.each([
    ['m', { m: -1, n: 1, k: 1 }],
    ['n', { m: 1, n: 1.5, k: 1 }],
    ['k', { m: 1, n: 1, k: Number.NaN }],
  ])('rejects an invalid %s', (name, shape) => {
    expect(() => matmul(new Float64Array(1), new Float64Array(1), shape)).toThrow(
      new RangeError(
        `${name} must be a non-negative integer, got ${String(shape[name as 'm' | 'n' | 'k'])}`,
      ),
    );
  });

  it('rejects arrays whose size does not match the shape', () => {
    const shape = { m: 2, n: 2, k: 3 };
    expect(() => matmul(new Float64Array(5), new Float64Array(6), shape)).toThrow(
      new RangeError('a must hold m × k = 6 elements, got 5'),
    );
    expect(() => matmul(new Float64Array(6), new Float64Array(7), shape)).toThrow(
      new RangeError('b must hold k × n = 6 elements, got 7'),
    );
  });

  it('rejects mixed dtypes', () => {
    expect(() =>
      matmul<Float32Array | Float64Array>(new Float32Array(1), new Float64Array(1), {
        m: 1,
        n: 1,
        k: 1,
      }),
    ).toThrow(TypeError);
  });
});
