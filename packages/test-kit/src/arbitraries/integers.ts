import fc from 'fast-check';

/**
 * Safe integers from `min` to `max`, biased toward both ends. `fc.integer` stops at
 * 32-bit signed values; this covers the `u32` range and above.
 */
export const arbSafeInteger = (min: number, max: number): fc.Arbitrary<number> =>
  fc.bigInt({ min: BigInt(min), max: BigInt(max) }).map(Number);

/**
 * Sizes in bytes from `min` (default 0) to `max` (default 1 GiB).
 */
export const arbByteSize = ({
  min = 0,
  max = 2 ** 30,
}: { readonly min?: number; readonly max?: number } = {}): fc.Arbitrary<number> =>
  arbSafeInteger(min, max);
