import {
  elementAt,
  type FloatArray,
  type FloatDType,
  requireSameDtype,
  requireSameLength,
} from './float-dtype.js';
import type { Tolerance } from './tolerance.js';
import { ToleranceError } from './tolerance-error.js';
import { ulpDistance } from './ulp.js';

const NAMES = ['actual', 'expected'] as const;

/** The first element that failed a comparison. */
export interface Mismatch {
  /** Element index (not byte offset). */
  readonly index: number;
  readonly actual: number;
  readonly expected: number;
  /** Distance in ulps of the compared dtype; `Infinity` if either value is NaN. */
  readonly ulps: number;
  /** `|actual - expected|`, computed in f64. */
  readonly absError: number;
  /** `absError / |expected|`; `Infinity` when `expected` is 0. */
  readonly relError: number;
}

/** Outcome of {@link compareClose}. Frozen. */
export interface ComparisonReport {
  readonly dtype: FloatDType;
  /** Number of elements compared. */
  readonly length: number;
  /** The tolerance, as {@link Tolerance.describe} renders it. */
  readonly tolerance: string;
  readonly mismatchCount: number;
  /** The lowest-index mismatch, or `undefined` when every element is accepted. */
  readonly firstMismatch: Mismatch | undefined;
}

const describeMismatch = (index: number, actual: number, expected: number, dtype: FloatDType) => {
  const absError = Math.abs(actual - expected);
  return Object.freeze({
    index,
    actual,
    expected,
    ulps: ulpDistance(actual, expected, dtype),
    absError,
    relError: absError / Math.abs(expected),
  });
};

/**
 * Compares two arrays element by element under `tolerance` without throwing on a mismatch.
 *
 * @throws TypeError if the arrays hold different dtypes.
 * @throws RangeError if the arrays have different lengths.
 */
export const compareClose = (
  actual: FloatArray,
  expected: FloatArray,
  tolerance: Tolerance,
): ComparisonReport => {
  const dtype = requireSameDtype(actual, expected, NAMES);
  requireSameLength(actual, expected, NAMES);
  let mismatchCount = 0;
  let firstMismatch: Mismatch | undefined;
  // Index loop: this runs over every element of large GPU results.
  for (let index = 0; index < expected.length; index += 1) {
    const a = elementAt(actual, index);
    const e = elementAt(expected, index);
    if (!tolerance.accepts(a, e, dtype)) {
      mismatchCount += 1;
      firstMismatch ??= describeMismatch(index, a, e, dtype);
    }
  }
  return Object.freeze({
    dtype,
    length: expected.length,
    tolerance: tolerance.describe(),
    mismatchCount,
    firstMismatch,
  });
};

/**
 * Asserts that `actual` matches the CPU reference `expected` under `tolerance`.
 *
 * @throws ToleranceError naming the first mismatching index if any element is rejected.
 * @throws TypeError if the arrays hold different dtypes.
 * @throws RangeError if the arrays have different lengths.
 */
export const assertClose = (
  actual: FloatArray,
  expected: FloatArray,
  tolerance: Tolerance,
): void => {
  const report = compareClose(actual, expected, tolerance);
  if (report.firstMismatch !== undefined) throw new ToleranceError(report, report.firstMismatch);
};
