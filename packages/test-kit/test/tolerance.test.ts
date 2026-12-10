import { describe, expect, it } from 'vitest';

import {
  FLOAT_DTYPES,
  type FloatDType,
  RelAbsTolerance,
  type Tolerance,
  UlpTolerance,
} from '../src/index.js';

const DTYPES: readonly FloatDType[] = ['f32', 'f64'];
const INF = Number.POSITIVE_INFINITY;

/** Lenient instances of both strategies, to show the special-value rules hold regardless. */
const LENIENT: readonly (readonly [string, Tolerance])[] = [
  ['UlpTolerance', new UlpTolerance(1_000_000)],
  ['RelAbsTolerance', new RelAbsTolerance({ rtol: 0.5, atol: 1e300 })],
];

describe.each(LENIENT)('special values under a lenient %s', (_name, tolerance) => {
  describe.each(DTYPES)('%s', (dtype) => {
    const { maxFinite } = FLOAT_DTYPES[dtype];

    it('matches NaN only with NaN', () => {
      expect(tolerance.accepts(Number.NaN, Number.NaN, dtype)).toBe(true);
      expect(tolerance.accepts(Number.NaN, 1, dtype)).toBe(false);
      expect(tolerance.accepts(1, Number.NaN, dtype)).toBe(false);
      expect(tolerance.accepts(Number.NaN, INF, dtype)).toBe(false);
    });

    it('matches +0 with -0', () => {
      expect(tolerance.accepts(0, -0, dtype)).toBe(true);
      expect(tolerance.accepts(-0, 0, dtype)).toBe(true);
    });

    it('matches an infinity only with the same infinity', () => {
      expect(tolerance.accepts(INF, INF, dtype)).toBe(true);
      expect(tolerance.accepts(-INF, -INF, dtype)).toBe(true);
      expect(tolerance.accepts(INF, -INF, dtype)).toBe(false);
      expect(tolerance.accepts(INF, maxFinite, dtype)).toBe(false);
      expect(tolerance.accepts(maxFinite, INF, dtype)).toBe(false);
    });
  });
});

describe('UlpTolerance', () => {
  it('accepts up to maxUlps and rejects beyond', () => {
    const eps = FLOAT_DTYPES.f32.epsilon;
    const tolerance = new UlpTolerance(2);
    expect(tolerance.accepts(1 + 2 * eps, 1, 'f32')).toBe(true);
    expect(tolerance.accepts(1 + 3 * eps, 1, 'f32')).toBe(false);
    expect(tolerance.accepts(1 + 2 * Number.EPSILON, 1, 'f64')).toBe(true);
    expect(tolerance.accepts(1 + 3 * Number.EPSILON, 1, 'f64')).toBe(false);
  });

  it('counts the distance across zero on both sides', () => {
    const tiny = FLOAT_DTYPES.f32.minSubnormal;
    expect(new UlpTolerance(1).accepts(tiny, -tiny, 'f32')).toBe(false);
    expect(new UlpTolerance(2).accepts(tiny, -tiny, 'f32')).toBe(true);
  });

  it('sees a subnormal flushed to zero as many ulps away', () => {
    const subnormal = FLOAT_DTYPES.f32.minNormal / 2; // 2^22 ulps above zero
    expect(new UlpTolerance(1000).accepts(0, subnormal, 'f32')).toBe(false);
    expect(new UlpTolerance(2 ** 22).accepts(0, subnormal, 'f32')).toBe(true);
  });

  it('is exact at zero ulps', () => {
    const tolerance = new UlpTolerance(0);
    expect(tolerance.accepts(1, 1, 'f32')).toBe(true);
    expect(tolerance.accepts(1 + FLOAT_DTYPES.f32.epsilon, 1, 'f32')).toBe(false);
  });

  it('describes itself', () => {
    expect(new UlpTolerance(0).describe()).toBe('within 0 ulps');
    expect(new UlpTolerance(1).describe()).toBe('within 1 ulp');
    expect(new UlpTolerance(4).describe()).toBe('within 4 ulps');
  });

  it.each([-1, 1.5, Number.NaN, INF])('rejects maxUlps %s', (maxUlps) => {
    expect(() => new UlpTolerance(maxUlps)).toThrow(RangeError);
  });

  it('propagates the f32 representability check', () => {
    expect(() => new UlpTolerance(1).accepts(0.1, 1, 'f32')).toThrow(RangeError);
  });
});

describe('RelAbsTolerance', () => {
  it('applies rtol relative to the expected value', () => {
    const tolerance = new RelAbsTolerance({ rtol: 0.01, atol: 0 });
    expect(tolerance.accepts(101, 100, 'f64')).toBe(true);
    expect(tolerance.accepts(99, 100, 'f64')).toBe(true);
    expect(tolerance.accepts(101.5, 100, 'f64')).toBe(false);
    // Asymmetric: the bound scales with |expected|, not |actual|.
    expect(tolerance.accepts(99.005, 100, 'f64')).toBe(true);
    expect(tolerance.accepts(100, 99.005, 'f64')).toBe(false);
  });

  it('uses atol where a relative bound vanishes near zero', () => {
    const tolerance = new RelAbsTolerance({ rtol: 1e-6, atol: 1e-9 });
    expect(tolerance.accepts(1e-10, 0, 'f64')).toBe(true);
    expect(tolerance.accepts(-1e-9, 0, 'f64')).toBe(true);
    expect(tolerance.accepts(1e-8, 0, 'f64')).toBe(false);
  });

  it('accepts subnormals flushed to zero when atol covers them', () => {
    const subnormal = FLOAT_DTYPES.f32.minNormal / 2;
    expect(new RelAbsTolerance({ rtol: 0, atol: 1e-30 }).accepts(0, subnormal, 'f32')).toBe(true);
    expect(new RelAbsTolerance({ rtol: 0.5, atol: 0 }).accepts(0, subnormal, 'f32')).toBe(false);
  });

  it('rejects a finite difference that overflows f64', () => {
    const tolerance = new RelAbsTolerance({ rtol: 0.1, atol: 0 });
    expect(tolerance.accepts(Number.MAX_VALUE, -Number.MAX_VALUE, 'f64')).toBe(false);
  });

  it('exposes and describes its bounds', () => {
    const tolerance = new RelAbsTolerance({ rtol: 1e-5, atol: 1e-8 });
    expect(tolerance.rtol).toBe(1e-5);
    expect(tolerance.atol).toBe(1e-8);
    expect(tolerance.describe()).toBe('|actual - expected| <= 1e-8 + 0.00001 * |expected|');
  });

  it.each([
    { rtol: -1, atol: 0 },
    { rtol: 0, atol: -1e-9 },
    { rtol: Number.NaN, atol: 0 },
    { rtol: 0, atol: INF },
  ])('rejects bounds %o', (bounds) => {
    expect(() => new RelAbsTolerance(bounds)).toThrow(RangeError);
  });
});
