/** A floating-point element type that the test-kit references and comparisons support. */
export type FloatDType = 'f32' | 'f64';

/** A typed array holding `f32` or `f64` elements. */
export type FloatArray = Float32Array | Float64Array;

/** Maps a dtype to the typed array that stores it. */
export interface FloatArrayOf {
  readonly f32: Float32Array;
  readonly f64: Float64Array;
}

/** Fixed facts about one floating-point dtype. */
export interface FloatDTypeInfo {
  /** Size of one element, in bytes. */
  readonly bytes: number;
  /** Distance from 1 to the next representable value. */
  readonly epsilon: number;
  /** Smallest positive normal value. */
  readonly minNormal: number;
  /** Smallest positive subnormal value. */
  readonly minSubnormal: number;
  /** Largest finite value. */
  readonly maxFinite: number;
  /** Rounds a JavaScript number (f64) to the nearest value of this dtype. */
  readonly round: (value: number) => number;
}

/** One source of truth for the dtype facts used by the references, comparisons and generators. */
export const FLOAT_DTYPES: Readonly<Record<FloatDType, FloatDTypeInfo>> = Object.freeze({
  f32: Object.freeze({
    bytes: 4,
    epsilon: 2 ** -23,
    minNormal: 2 ** -126,
    minSubnormal: 2 ** -149,
    maxFinite: (2 - 2 ** -23) * 2 ** 127,
    round: Math.fround,
  }),
  f64: Object.freeze({
    bytes: 8,
    epsilon: Number.EPSILON,
    minNormal: 2 ** -1022,
    minSubnormal: Number.MIN_VALUE,
    maxFinite: Number.MAX_VALUE,
    round: (value: number) => value,
  }),
});

/** Returns the dtype stored by a typed array. */
export const dtypeOf = (array: FloatArray): FloatDType =>
  array instanceof Float32Array ? 'f32' : 'f64';

/** Allocates a zero-filled typed array of `length` elements of `dtype`. */
export const allocateFloats = <D extends FloatDType>(dtype: D, length: number): FloatArrayOf[D] =>
  (dtype === 'f32' ? new Float32Array(length) : new Float64Array(length)) as FloatArrayOf[D];

/**
 * Reads element `index`, or NaN when it is out of range, so a bad index fails every comparison
 * instead of reading as a plausible number.
 */
export const elementAt = (array: FloatArray, index: number): number => array[index] ?? Number.NaN;

/**
 * Returns the dtype shared by two arrays, named `names` in the error message.
 *
 * @throws TypeError if the arrays hold different dtypes.
 */
export const requireSameDtype = (
  first: FloatArray,
  second: FloatArray,
  names: readonly [string, string],
): FloatDType => {
  const dtype = dtypeOf(first);
  if (dtypeOf(second) !== dtype) {
    throw new TypeError(
      `dtype mismatch: ${names[0]} is ${dtype}, ${names[1]} is ${dtypeOf(second)}`,
    );
  }
  return dtype;
};

/**
 * Checks that two arrays, named `names` in the error message, have the same element count.
 *
 * @throws RangeError if the lengths differ.
 */
export const requireSameLength = (
  first: FloatArray,
  second: FloatArray,
  names: readonly [string, string],
): void => {
  if (first.length !== second.length) {
    throw new RangeError(
      `length mismatch: ${names[0]} has ${String(first.length)} elements, ` +
        `${names[1]} has ${String(second.length)}`,
    );
  }
};
