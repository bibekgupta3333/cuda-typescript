/**
 * Grid or block extent: a count, or a tuple of one to three counts (`x`, `y`, `z`).
 * Missing dimensions are 1, like CUDA's `dim3`.
 *
 * @experimental Draft contract (WBS W1); validation is extended in WBS 2.4.
 */
export type Dim3 =
  | number
  | readonly [x: number]
  | readonly [x: number, y: number]
  | readonly [x: number, y: number, z: number];

/**
 * A {@link Dim3} with all three dimensions filled in. Frozen.
 *
 * @experimental Draft contract (WBS W1).
 */
export type NormalizedDim3 = readonly [x: number, y: number, z: number];

/**
 * Normalizes a {@link Dim3} to three dimensions, filling missing ones with 1.
 * Pure: the input is not modified and the result is frozen.
 *
 * @param dim - The extent to normalize.
 * @param label - Names the value in error messages, for example `grid`.
 * @throws TypeError if `dim` is not a number or an array of one to three numbers.
 * @throws RangeError if a dimension is not a positive safe integer.
 * @experimental Draft helper (WBS W1); device limits are checked by WBS 2.4.
 */
export const normalizeDim3 = (dim: Dim3, label = 'dim'): NormalizedDim3 => {
  const parts: readonly unknown[] = typeof dim === 'number' ? [dim] : dim;
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > 3) {
    throw new TypeError(`${label} must be a number or an array of 1 to 3 numbers`);
  }
  return Object.freeze([
    checkDimension(parts[0], `${label}.x`),
    checkDimension(parts[1] ?? 1, `${label}.y`),
    checkDimension(parts[2] ?? 1, `${label}.z`),
  ] as const);
};

const checkDimension = (value: unknown, label: string): number => {
  if (typeof value !== 'number') throw new TypeError(`${label} must be a number`);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${label} must be a positive integer, got ${String(value)}`);
  }
  return value;
};
