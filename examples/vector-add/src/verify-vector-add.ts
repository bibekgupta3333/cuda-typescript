const expectedAt = (a: Float32Array, b: Float32Array, i: number): number =>
  Math.fround((a[i] ?? Number.NaN) + (b[i] ?? Number.NaN));

/**
 * Checks the GPU result `c` against the CPU. IEEE 754 single-precision addition is
 * correctly rounded on the GPU as on the CPU, so every element must match exactly.
 *
 * @throws RangeError if the three arrays differ in length.
 * @throws Error naming the mismatch count and the first mismatching element.
 */
export const verifyVectorAdd = (a: Float32Array, b: Float32Array, c: Float32Array): void => {
  if (a.length !== c.length || b.length !== c.length) {
    throw new RangeError(
      `a, b and c must have the same length, got ${String(a.length)}, ${String(b.length)} and ${String(c.length)}`,
    );
  }
  let mismatches = 0;
  let first = -1;
  for (let i = 0; i < c.length; i += 1) {
    // Object.is: NaN matches NaN, and the sign of a zero counts.
    if (!Object.is(c[i], expectedAt(a, b, i))) {
      mismatches += 1;
      if (first < 0) first = i;
    }
  }
  if (mismatches > 0) {
    throw new Error(
      `vectorAdd: ${String(mismatches)} of ${String(c.length)} elements differ from the CPU; ` +
        `first at index ${String(first)}: GPU ${String(c[first])}, CPU ${String(expectedAt(a, b, first))}`,
    );
  }
};
