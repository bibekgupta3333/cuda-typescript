import {
  allocateFloats,
  elementAt,
  FLOAT_DTYPES,
  type FloatArray,
  requireSameDtype,
  requireSameLength,
} from '../numeric/float-dtype.js';

/**
 * CPU reference for vectorAdd: `out[i] = a[i] + b[i]`, rounded to the element dtype.
 *
 * For f32 the sum is computed in f64 and rounded once; f64 has more than twice the f32
 * precision plus two bits, so this double rounding equals a correctly rounded f32 addition.
 *
 * @returns a new array of the same dtype; the inputs are not modified.
 * @throws TypeError if `a` and `b` hold different dtypes.
 * @throws RangeError if `a` and `b` have different lengths.
 */
export const vectorAdd = <T extends FloatArray>(a: T, b: T): T => {
  const dtype = requireSameDtype(a, b, ['a', 'b']);
  requireSameLength(a, b, ['a', 'b']);
  const { round } = FLOAT_DTYPES[dtype];
  const out = allocateFloats(dtype, a.length);
  for (let i = 0; i < a.length; i += 1) {
    out[i] = round(elementAt(a, i) + elementAt(b, i));
  }
  return out as T;
};
