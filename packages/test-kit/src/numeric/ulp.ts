import { FLOAT_DTYPES, type FloatDType } from './float-dtype.js';

const F32_MAGNITUDE_MASK = 0x7fff_ffff;
const F64_MAGNITUDE_MASK = 0x7fff_ffff_ffff_ffffn;

/**
 * Maps a float to an integer that preserves IEEE 754 ordering: adjacent floats map to adjacent
 * integers, +0 and -0 both map to 0, and the distance across zero is the sum of both sides.
 */
const orderedF32 = (value: number): bigint => {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value);
  const bits = view.getInt32(0);
  return BigInt(bits < 0 ? -(bits & F32_MAGNITUDE_MASK) : bits);
};

const orderedF64 = (value: number): bigint => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigInt64(0);
  return bits < 0n ? -(bits & F64_MAGNITUDE_MASK) : bits;
};

const ORDERED: Readonly<Record<FloatDType, (value: number) => bigint>> = Object.freeze({
  f32: orderedF32,
  f64: orderedF64,
});

/**
 * Number of representable `dtype` values between `a` and `b` (units in the last place).
 *
 * `+0` and `-0` are 0 ulps apart; the distance across zero counts the representable values on both
 * sides, so the smallest positive and smallest negative subnormal are 2 ulps apart. Infinities sit
 * 1 ulp beyond the largest finite value. Distances above 2^53 lose precision, which no tolerance
 * cares about.
 *
 * @returns the distance in ulps, or `Infinity` if either value is NaN.
 * @throws RangeError if `dtype` is `f32` and a value is not exactly representable as an f32.
 */
export const ulpDistance = (a: number, b: number, dtype: FloatDType): number => {
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.POSITIVE_INFINITY;
  const { round } = FLOAT_DTYPES[dtype];
  for (const value of [a, b]) {
    if (round(value) !== value) {
      throw new RangeError(`${String(value)} is not representable as ${dtype}`);
    }
  }
  const toOrdered = ORDERED[dtype];
  const distance = toOrdered(a) - toOrdered(b);
  return Number(distance < 0n ? -distance : distance);
};
