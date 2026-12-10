import { describe, expect, it } from 'vitest';

import {
  assertClose,
  compareClose,
  DEFAULT_TOLERANCES,
  elementAt,
  FLOAT_DTYPES,
  matmul,
  randomFloats,
  RelAbsTolerance,
  ToleranceError,
  UlpTolerance,
} from '../src/index.js';

const EPS32 = FLOAT_DTYPES.f32.epsilon;

/** Runs `fn` and returns what it threw, failing the test if it did not throw. */
const thrown = (fn: () => void): unknown => {
  try {
    fn();
  } catch (error: unknown) {
    return error;
  }
  throw new Error('expected a throw');
};

describe('compareClose', () => {
  it('reports a clean match', () => {
    const report = compareClose(
      Float32Array.of(1, -0, Number.NaN),
      Float32Array.of(1, 0, Number.NaN),
      new UlpTolerance(0),
    );
    expect(report).toEqual({
      dtype: 'f32',
      length: 3,
      tolerance: 'within 0 ulps',
      mismatchCount: 0,
      firstMismatch: undefined,
    });
    expect(Object.isFrozen(report)).toBe(true);
  });

  it('counts every mismatch and details the lowest index', () => {
    const report = compareClose(
      Float32Array.of(1, 2, 3 + 8 * EPS32, 4, 5.5),
      Float32Array.of(1, 2, 3, 4, 5),
      new UlpTolerance(1),
    );
    expect(report.mismatchCount).toBe(2);
    expect(report.firstMismatch).toEqual({
      index: 2,
      actual: 3 + 8 * EPS32,
      expected: 3,
      ulps: 4, // 3 lies in [2, 4), where one f32 ulp is 2 * EPS32
      absError: 8 * EPS32,
      relError: (8 * EPS32) / 3,
    });
    expect(Object.isFrozen(report.firstMismatch)).toBe(true);
  });

  it('reports NaN and zero-reference mismatches without hiding them', () => {
    const report = compareClose(
      Float64Array.of(Number.NaN, 1e-3),
      Float64Array.of(1, 0),
      new RelAbsTolerance({ rtol: 1e-6, atol: 1e-9 }),
    );
    expect(report.mismatchCount).toBe(2);
    expect(report.firstMismatch?.ulps).toBe(Number.POSITIVE_INFINITY);
    expect(report.firstMismatch?.absError).toBeNaN();
    const zeroReference = compareClose(
      Float64Array.of(1e-3),
      Float64Array.of(0),
      new RelAbsTolerance({ rtol: 1e-6, atol: 1e-9 }),
    );
    expect(zeroReference.firstMismatch?.relError).toBe(Number.POSITIVE_INFINITY);
  });

  it('compares empty arrays', () => {
    expect(compareClose(new Float64Array(), new Float64Array(), new UlpTolerance(0))).toMatchObject(
      { length: 0, mismatchCount: 0 },
    );
  });

  it('rejects arrays of different dtypes', () => {
    expect(() =>
      compareClose(new Float32Array(1), new Float64Array(1), new UlpTolerance(0)),
    ).toThrow(new TypeError('dtype mismatch: actual is f32, expected is f64'));
  });

  it('rejects arrays of different lengths', () => {
    expect(() =>
      compareClose(new Float32Array(2), new Float32Array(3), new UlpTolerance(0)),
    ).toThrow(new RangeError('length mismatch: actual has 2 elements, expected has 3'));
  });
});

describe('assertClose', () => {
  it('passes when every element is accepted', () => {
    expect(() => {
      assertClose(Float32Array.of(1, 2), Float32Array.of(1, 2), new UlpTolerance(0));
    }).not.toThrow();
  });

  it('names the first mismatching index and its errors in the message', () => {
    const error = thrown(() => {
      assertClose(
        Float32Array.of(0, 1 + EPS32, 7, 9),
        Float32Array.of(0, 1, 7, 8),
        new UlpTolerance(0),
      );
    });
    expect(error).toBeInstanceOf(ToleranceError);
    const toleranceError = error as ToleranceError;
    expect(toleranceError.name).toBe('ToleranceError');
    expect(toleranceError.message).toBe(
      '2 of 4 f32 elements differ (tolerance: within 0 ulps); first mismatch at index 1: ' +
        `actual 1.0000001192092896, expected 1 (1 ulp, abs error ${String(EPS32)}, ` +
        `rel error ${String(EPS32)})`,
    );
    expect(toleranceError.mismatch.index).toBe(1);
    expect(toleranceError.report.mismatchCount).toBe(2);
  });

  it('uses the plural for ulp counts other than one', () => {
    expect(() => {
      assertClose(Float64Array.of(Number.NaN), Float64Array.of(1), new UlpTolerance(0));
    }).toThrow('(Infinity ulps, abs error NaN, rel error NaN)');
  });

  it('propagates shape errors instead of reporting a mismatch', () => {
    expect(() => {
      assertClose(new Float32Array(1), new Float32Array(2), new UlpTolerance(0));
    }).toThrow(RangeError);
  });
});

describe('DEFAULT_TOLERANCES', () => {
  it('requires exact vectorAdd results and bounds matmul error', () => {
    expect(DEFAULT_TOLERANCES.vectorAdd.f32).toBeInstanceOf(UlpTolerance);
    expect(DEFAULT_TOLERANCES.vectorAdd.f32.describe()).toBe('within 0 ulps');
    expect(DEFAULT_TOLERANCES.vectorAdd.f64.describe()).toBe('within 0 ulps');
    expect(DEFAULT_TOLERANCES.matmul.f32).toEqual(new RelAbsTolerance({ rtol: 1e-4, atol: 1e-4 }));
    expect(DEFAULT_TOLERANCES.matmul.f64).toEqual(
      new RelAbsTolerance({ rtol: 1e-12, atol: 1e-12 }),
    );
    expect(Object.isFrozen(DEFAULT_TOLERANCES)).toBe(true);
    expect(Object.isFrozen(DEFAULT_TOLERANCES.matmul)).toBe(true);
  });

  it('accepts f32 matmul accumulated in f32 in either order (k = 1024)', () => {
    // Emulates a GPU that accumulates in f32, forwards and backwards, against the f64-accumulated
    // reference, at the largest inner dimension the default bound is stated for.
    const shape = { m: 4, n: 4, k: 1024 };
    const a = randomFloats({ dtype: 'f32', length: shape.m * shape.k, seed: 1 });
    const b = randomFloats({ dtype: 'f32', length: shape.k * shape.n, seed: 2 });
    const expected = matmul(a, b, shape);
    for (const reverse of [false, true]) {
      const actual = new Float32Array(shape.m * shape.n);
      for (let i = 0; i < shape.m; i += 1) {
        for (let j = 0; j < shape.n; j += 1) {
          let sum = 0;
          for (let step = 0; step < shape.k; step += 1) {
            const p = reverse ? shape.k - 1 - step : step;
            const product = elementAt(a, i * shape.k + p) * elementAt(b, p * shape.n + j);
            sum = Math.fround(sum + Math.fround(product));
          }
          actual[i * shape.n + j] = sum;
        }
      }
      expect(compareClose(actual, expected, new UlpTolerance(0)).mismatchCount).toBeGreaterThan(0);
      expect(() => {
        assertClose(actual, expected, DEFAULT_TOLERANCES.matmul.f32);
      }).not.toThrow();
    }
  });
});
