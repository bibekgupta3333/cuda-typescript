import { Tolerance } from './tolerance.js';

/** Bounds for a {@link RelAbsTolerance}. */
export interface RelAbsToleranceOptions {
  /** Relative bound, scaled by `|expected|`. */
  readonly rtol: number;
  /** Absolute bound, which dominates near zero where a relative bound vanishes. */
  readonly atol: number;
}

/**
 * Accepts `|actual - expected| <= atol + rtol * |expected|` (the NumPy `isclose` rule, asymmetric:
 * `expected` is the reference). Suited to reductions such as matmul, whose rounding error grows
 * with the number of accumulated terms. The difference is computed in f64 for every dtype.
 */
export class RelAbsTolerance extends Tolerance {
  public readonly rtol: number;
  public readonly atol: number;

  /** @throws RangeError if a bound is negative or not finite. */
  constructor({ rtol, atol }: RelAbsToleranceOptions) {
    super();
    for (const [name, value] of [
      ['rtol', rtol],
      ['atol', atol],
    ] as const) {
      if (!Number.isFinite(value) || value < 0) {
        throw new RangeError(`${name} must be a finite non-negative number, got ${String(value)}`);
      }
    }
    this.rtol = rtol;
    this.atol = atol;
  }

  public describe(): string {
    return `|actual - expected| <= ${String(this.atol)} + ${String(this.rtol)} * |expected|`;
  }

  protected acceptsFinite(actual: number, expected: number): boolean {
    return Math.abs(actual - expected) <= this.atol + this.rtol * Math.abs(expected);
  }
}
