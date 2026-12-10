import type { FloatDType } from './float-dtype.js';

/**
 * How close an actual float must be to its expected value (Strategy).
 *
 * The rules for non-finite values live here once (template method); subclasses decide only
 * whether two finite, unequal values are close enough:
 *
 * - NaN matches NaN and nothing else, so NaNs must appear at the same positions.
 * - Values that compare equal match, so `+0` matches `-0`.
 * - An infinity matches only the same infinity.
 */
export abstract class Tolerance {
  /** Whether `actual` is close enough to `expected`, both values of `dtype`. */
  public accepts(actual: number, expected: number, dtype: FloatDType): boolean {
    if (Number.isNaN(actual) || Number.isNaN(expected)) {
      return Number.isNaN(actual) && Number.isNaN(expected);
    }
    if (actual === expected) return true;
    if (!Number.isFinite(actual) || !Number.isFinite(expected)) return false;
    return this.acceptsFinite(actual, expected, dtype);
  }

  /** Human-readable form used in failure messages, for example `within 2 ulps`. */
  public abstract describe(): string;

  /** Decides for two finite values that are not equal. */
  protected abstract acceptsFinite(actual: number, expected: number, dtype: FloatDType): boolean;
}
