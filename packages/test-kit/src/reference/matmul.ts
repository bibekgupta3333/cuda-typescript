import {
  allocateFloats,
  elementAt,
  FLOAT_DTYPES,
  type FloatArray,
  requireSameDtype,
} from '../numeric/float-dtype.js';

/** Shape of `C = A × B`, all matrices dense and row-major. */
export interface MatmulShape {
  /** Rows of A and C. */
  readonly m: number;
  /** Columns of B and C. */
  readonly n: number;
  /** Columns of A and rows of B (the inner, accumulated dimension). */
  readonly k: number;
}

const requireExtent = (name: string, value: number): void => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${String(value)}`);
  }
};

const requireElements = (name: string, array: FloatArray, expected: number, shape: string) => {
  if (array.length !== expected) {
    throw new RangeError(
      `${name} must hold ${shape} = ${String(expected)} elements, got ${String(array.length)}`,
    );
  }
};

/**
 * Naive CPU reference for matrix multiplication: `C[i][j] = sum over p of A[i][p] * B[p][j]`.
 *
 * Each dot product is accumulated in f64 in order `p = 0 .. k-1` and rounded once to the element
 * dtype, so for f32 the reference is more accurate than a GPU that accumulates in f32; the
 * `matmul` tolerance absorbs the difference. O(m·n·k): meant for test-sized matrices.
 *
 * @returns a new row-major `m × n` array of the same dtype; the inputs are not modified.
 * @throws TypeError if `a` and `b` hold different dtypes.
 * @throws RangeError if an extent is not a non-negative integer or an array has the wrong size.
 */
export const matmul = <T extends FloatArray>(a: T, b: T, shape: MatmulShape): T => {
  const dtype = requireSameDtype(a, b, ['a', 'b']);
  const { m, n, k } = shape;
  requireExtent('m', m);
  requireExtent('n', n);
  requireExtent('k', k);
  requireElements('a', a, m * k, 'm × k');
  requireElements('b', b, k * n, 'k × n');
  const { round } = FLOAT_DTYPES[dtype];
  const c = allocateFloats(dtype, m * n);
  for (let i = 0; i < m; i += 1) {
    for (let j = 0; j < n; j += 1) {
      let sum = 0;
      for (let p = 0; p < k; p += 1) {
        sum += elementAt(a, i * k + p) * elementAt(b, p * n + j);
      }
      c[i * n + j] = round(sum);
    }
  }
  return c as T;
};
