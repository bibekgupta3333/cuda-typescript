import {
  allocateFloats,
  FLOAT_DTYPES,
  type FloatArrayOf,
  type FloatDType,
} from '../numeric/float-dtype.js';
import { SeededRandom } from './seeded-random.js';

/** Options for {@link randomFloats}. */
export interface RandomFloatsOptions<D extends FloatDType> {
  readonly dtype: D;
  /** Number of elements. */
  readonly length: number;
  /** Seed for {@link SeededRandom}; the same options always produce the same array. */
  readonly seed: number;
  /** Lower bound, inclusive. Default -1. */
  readonly min?: number;
  /** Upper bound; reachable only through rounding to the dtype. Default 1. */
  readonly max?: number;
}

/**
 * Deterministic uniformly distributed floats in [min, max], rounded to `dtype`.
 *
 * With the default range [-1, 1], f32 subnormals occur with negligible probability, so results
 * are comparable across backends that flush subnormals to zero.
 *
 * @throws RangeError if `length` is not a non-negative integer, `seed` is invalid (see
 *   {@link SeededRandom}), or the bounds are not finite in `dtype` with `min < max`.
 */
export const randomFloats = <D extends FloatDType>(
  options: RandomFloatsOptions<D>,
): FloatArrayOf[D] => {
  const { dtype, length, seed, min = -1, max = 1 } = options;
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new RangeError(`length must be a non-negative integer, got ${String(length)}`);
  }
  const { round, maxFinite } = FLOAT_DTYPES[dtype];
  const span = max - min;
  if (
    !(min < max) ||
    Math.abs(min) > maxFinite ||
    Math.abs(max) > maxFinite ||
    !Number.isFinite(span)
  ) {
    throw new RangeError(
      `bounds must be finite ${dtype} values with min < max, got [${String(min)}, ${String(max)}]`,
    );
  }
  const random = new SeededRandom(seed);
  const out = allocateFloats(dtype, length);
  for (let i = 0; i < length; i += 1) {
    out[i] = round(min + span * random.nextFloat());
  }
  return out;
};

/**
 * The IEEE 754 edge values of `dtype`, for tests of tolerance and special-value handling:
 * NaN, ±0, ±Infinity, the smallest and largest subnormals, the smallest normal, 1 + epsilon and
 * the largest finite value (each with both signs where meaningful).
 */
export const specialFloats = <D extends FloatDType>(dtype: D): FloatArrayOf[D] => {
  const { epsilon, minNormal, minSubnormal, maxFinite } = FLOAT_DTYPES[dtype];
  const positives = [minSubnormal, minNormal - minSubnormal, minNormal, 1, 1 + epsilon, maxFinite];
  const values = [
    Number.NaN,
    0,
    -0,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    ...positives,
    ...positives.map((value) => -value),
  ];
  const out = allocateFloats(dtype, values.length);
  out.set(values);
  return out;
};
