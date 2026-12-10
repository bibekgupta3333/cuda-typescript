import type { FloatDType } from './float-dtype.js';
import { Tolerance } from './tolerance.js';
import { ulpDistance } from './ulp.js';

/**
 * Accepts values at most `maxUlps` representable values apart (see {@link ulpDistance}).
 * Suited to single correctly rounded operations, where the result should be (nearly) exact.
 */
export class UlpTolerance extends Tolerance {
  /** Largest accepted distance, in ulps of the compared dtype. */
  public readonly maxUlps: number;

  /** @throws RangeError if `maxUlps` is not a non-negative safe integer. */
  constructor(maxUlps: number) {
    super();
    if (!Number.isSafeInteger(maxUlps) || maxUlps < 0) {
      throw new RangeError(`maxUlps must be a non-negative integer, got ${String(maxUlps)}`);
    }
    this.maxUlps = maxUlps;
  }

  public describe(): string {
    return `within ${String(this.maxUlps)} ulp${this.maxUlps === 1 ? '' : 's'}`;
  }

  protected acceptsFinite(actual: number, expected: number, dtype: FloatDType): boolean {
    return ulpDistance(actual, expected, dtype) <= this.maxUlps;
  }
}
