import { describe, expect, it } from 'vitest';

import { FLOAT_DTYPES, randomFloats, SeededRandom, specialFloats } from '../src/index.js';

const take = (random: SeededRandom, count: number): number[] =>
  Array.from({ length: count }, () => random.nextUint32());

describe('SeededRandom', () => {
  // Pinned against the reference C implementation of xoshiro128** with SplitMix32 seeding.
  // A change here invalidates every recorded seed: treat it as a breaking change.
  it.each([
    [0, [1789933344, 44971166, 2521387044, 3848737593, 1138324114]],
    [42, [660444221, 3652823732, 77672526, 910233633, 2297337756]],
    [0xffff_ffff, [4104197751, 1825856343, 1152209388, 2427537429, 3685145430]],
  ])('produces the pinned sequence for seed %i', (seed, expected) => {
    expect(take(new SeededRandom(seed), 5)).toEqual(expected);
  });

  it('is deterministic per seed and differs across seeds', () => {
    expect(take(new SeededRandom(7), 100)).toEqual(take(new SeededRandom(7), 100));
    expect(take(new SeededRandom(7), 100)).not.toEqual(take(new SeededRandom(8), 100));
  });

  it('keeps its seed', () => {
    expect(new SeededRandom(123).seed).toBe(123);
  });

  it('draws floats uniformly from [0, 1)', () => {
    const random = new SeededRandom(99);
    const draws = Array.from({ length: 10_000 }, () => random.nextFloat());
    expect(draws.every((value) => value >= 0 && value < 1)).toBe(true);
    const mean = draws.reduce((sum, value) => sum + value, 0) / draws.length;
    expect(mean).toBeGreaterThan(0.48);
    expect(mean).toBeLessThan(0.52);
    // 53-bit floats: some draws use bits below f32 precision.
    expect(draws.some((value) => Math.fround(value) !== value)).toBe(true);
  });

  it.each([-1, 1.5, 2 ** 32, Number.NaN])('rejects seed %s', (seed) => {
    expect(() => new SeededRandom(seed)).toThrow(RangeError);
  });
});

describe('randomFloats', () => {
  it('is deterministic for the same options', () => {
    const options = { dtype: 'f64', length: 64, seed: 5 } as const;
    expect(randomFloats(options)).toEqual(randomFloats(options));
    expect(randomFloats(options)).not.toEqual(randomFloats({ ...options, seed: 6 }));
  });

  it('defaults to [-1, 1] and covers both signs', () => {
    const values = Array.from(randomFloats({ dtype: 'f64', length: 1000, seed: 1 }));
    expect(values.every((value) => value >= -1 && value <= 1)).toBe(true);
    expect(values.some((value) => value < 0)).toBe(true);
    expect(values.some((value) => value > 0)).toBe(true);
  });

  it('produces representable f32 values within custom bounds', () => {
    const values = randomFloats({ dtype: 'f32', length: 1000, seed: 3, min: 10, max: 20 });
    expect(values).toBeInstanceOf(Float32Array);
    expect(Array.from(values).every((value) => value >= 10 && value <= 20)).toBe(true);
  });

  it('produces no subnormals in the default range', () => {
    const { minNormal } = FLOAT_DTYPES.f32;
    const values = randomFloats({ dtype: 'f32', length: 10_000, seed: 11 });
    expect(Array.from(values).every((value) => value === 0 || Math.abs(value) >= minNormal)).toBe(
      true,
    );
  });

  it('returns an empty array for length 0', () => {
    expect(randomFloats({ dtype: 'f32', length: 0, seed: 0 })).toHaveLength(0);
  });

  it.each([-1, 2.5, Number.NaN])('rejects length %s', (length) => {
    expect(() => randomFloats({ dtype: 'f32', length, seed: 0 })).toThrow(
      new RangeError(`length must be a non-negative integer, got ${String(length)}`),
    );
  });

  it.each([
    ['min equal to max', 'f64', 1, 1],
    ['min above max', 'f64', 2, 1],
    ['a NaN bound', 'f64', Number.NaN, 1],
    ['an infinite bound', 'f64', 0, Number.POSITIVE_INFINITY],
    ['a bound beyond f32 range', 'f32', 0, 1e39],
    ['a span that overflows', 'f64', -Number.MAX_VALUE, Number.MAX_VALUE],
  ] as const)('rejects %s', (_case, dtype, min, max) => {
    expect(() => randomFloats({ dtype, length: 1, seed: 0, min, max })).toThrow(
      new RangeError(
        `bounds must be finite ${dtype} values with min < max, got [${String(min)}, ${String(max)}]`,
      ),
    );
  });

  it('rejects an invalid seed', () => {
    expect(() => randomFloats({ dtype: 'f32', length: 1, seed: -1 })).toThrow(RangeError);
  });
});

describe('specialFloats', () => {
  it.each(['f32', 'f64'] as const)('lists the IEEE 754 edge values of %s', (dtype) => {
    const { epsilon, minNormal, minSubnormal, maxFinite } = FLOAT_DTYPES[dtype];
    const values = Array.from(specialFloats(dtype));
    expect(values[0]).toBeNaN();
    expect(Object.is(values[1], 0)).toBe(true);
    expect(Object.is(values[2], -0)).toBe(true);
    expect(values.slice(3)).toEqual([
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      minSubnormal,
      minNormal - minSubnormal,
      minNormal,
      1,
      1 + epsilon,
      maxFinite,
      -minSubnormal,
      -(minNormal - minSubnormal),
      -minNormal,
      -1,
      -(1 + epsilon),
      -maxFinite,
    ]);
  });

  it('returns the matching typed array', () => {
    expect(specialFloats('f32')).toBeInstanceOf(Float32Array);
    expect(specialFloats('f64')).toBeInstanceOf(Float64Array);
  });
});
