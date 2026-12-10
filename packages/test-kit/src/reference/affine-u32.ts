/**
 * Multiplier and increment of the linear congruential step the shared suite's `spin`
 * kernel repeats (the Numerical Recipes constants): `x = x * 1664525 + 1013904223` in
 * 32-bit unsigned arithmetic.
 */
export const SPIN_LCG = Object.freeze({ multiplier: 1_664_525, increment: 1_013_904_223 } as const);

const U32_LIMIT = 2 ** 32;

const checkU32 = (value: number, label: string): void => {
  if (!Number.isInteger(value) || value < 0 || value >= U32_LIMIT) {
    throw new RangeError(`${label} must be an integer in [0, 2^32), got ${String(value)}`);
  }
};

/**
 * `(x * a + b) mod 2^32`: what the shared suite's `affine` kernel computes. Pure.
 *
 * @throws RangeError if an argument is not an integer in [0, 2^32).
 */
export const affineU32 = (x: number, a: number, b: number): number => {
  checkU32(x, 'x');
  checkU32(a, 'a');
  checkU32(b, 'b');
  return (Math.imul(x, a) + b) >>> 0;
};

/**
 * Applies the {@link SPIN_LCG} step `iterations` times to `x`: what the shared suite's
 * `spin` kernel computes. Runs in O(log iterations) by squaring the affine map, so a
 * CPU reference for a long GPU spin costs nothing. Pure.
 *
 * @throws RangeError if `x` or `iterations` is not an integer in [0, 2^32).
 */
export const spinU32 = (x: number, iterations: number): number => {
  checkU32(x, 'x');
  checkU32(iterations, 'iterations');
  // `acc` is the step applied so far; `pow` is the step applied 2^k times. Powers of
  // one affine map commute, so the order of composition doesn't matter.
  let accA = 1;
  let accB = 0;
  let powA: number = SPIN_LCG.multiplier;
  let powB: number = SPIN_LCG.increment;
  // Arithmetic, not bitwise, halving: `iterations` may exceed 2^31.
  for (let n = iterations; n > 0; n = Math.floor(n / 2)) {
    if (n % 2 === 1) {
      accB = (Math.imul(powA, accB) + powB) >>> 0;
      accA = Math.imul(powA, accA) >>> 0;
    }
    powB = (Math.imul(powA, powB) + powB) >>> 0;
    powA = Math.imul(powA, powA) >>> 0;
  }
  return (Math.imul(accA, x) + accB) >>> 0;
};
