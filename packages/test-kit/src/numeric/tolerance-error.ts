import type { ComparisonReport, Mismatch } from './compare.js';

const plural = (count: number, noun: string): string =>
  `${String(count)} ${noun}${count === 1 ? '' : 's'}`;

/**
 * An array comparison failed. The message names the first mismatching index with both values and
 * their ulp, absolute and relative errors, so a failing numerical test is diagnosable from CI logs.
 */
export class ToleranceError extends Error {
  /** The full comparison outcome. */
  public readonly report: ComparisonReport;
  /** The lowest-index element that was rejected. */
  public readonly mismatch: Mismatch;

  constructor(report: ComparisonReport, mismatch: Mismatch) {
    const { index, actual, expected, ulps, absError, relError } = mismatch;
    super(
      `${String(report.mismatchCount)} of ${String(report.length)} ${report.dtype} elements ` +
        `differ (tolerance: ${report.tolerance}); first mismatch at index ${String(index)}: ` +
        `actual ${String(actual)}, expected ${String(expected)} ` +
        `(${plural(ulps, 'ulp')}, abs error ${String(absError)}, rel error ${String(relError)})`,
    );
    this.name = 'ToleranceError';
    this.report = report;
    this.mismatch = mismatch;
  }
}
