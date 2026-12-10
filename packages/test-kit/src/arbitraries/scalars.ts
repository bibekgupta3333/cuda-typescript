import { SCALAR_TYPES, type ScalarArg, type ScalarType } from '@cuda-typescript/core';
import fc from 'fast-check';

import { arbSafeInteger } from './integers.js';

/** Any {@link ScalarType} (the scalar dtypes a kernel argument can have). */
export const arbScalarType = (): fc.Arbitrary<ScalarType> => fc.constantFrom(...SCALAR_TYPES);

/**
 * Every value each scalar type accepts, biased toward the range ends. `f32` values
 * are exact f32 values (including `-0`, `NaN` and infinities); `f64` covers all doubles.
 */
const VALID_SCALARS: Readonly<Record<ScalarType, () => fc.Arbitrary<ScalarArg>>> = {
  i32: () => fc.integer().map((value) => ({ type: 'i32', value })),
  u32: () => arbSafeInteger(0, 2 ** 32 - 1).map((value) => ({ type: 'u32', value })),
  f32: () => fc.float().map((value) => ({ type: 'f32', value })),
  f64: () => fc.double().map((value) => ({ type: 'f64', value })),
  u64: () => fc.bigInt({ min: 0n, max: 2n ** 64n - 1n }).map((value) => ({ type: 'u64', value })),
};

/** A valid scalar kernel argument of `type`, or of any type if `type` is omitted. */
export const arbScalarArg = (type?: ScalarType): fc.Arbitrary<ScalarArg> =>
  type === undefined
    ? fc.oneof(...SCALAR_TYPES.map((t) => VALID_SCALARS[t]()))
    : VALID_SCALARS[type]();
