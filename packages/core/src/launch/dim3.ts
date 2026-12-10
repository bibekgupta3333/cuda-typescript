/**
 * Grid or block extent: a count, or a tuple of one to three counts (`x`, `y`, `z`).
 * Missing dimensions are 1, like CUDA's `dim3`.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1.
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
 * Largest value of one launch dimension: `2^32 - 1`, because `cuLaunchKernel` takes
 * each dimension as a 32-bit `unsigned int`. Core applies it to every backend, so a
 * configuration valid on one backend isn't rejected by another only for its width.
 * Device limits are usually lower; see `LaunchLimits`.
 *
 * @experimental Draft constant (WBS 2.4).
 */
export const MAX_LAUNCH_DIMENSION = 0xffff_ffff;

/** The axis names of a {@link NormalizedDim3}, in order. Internal (not exported from the package). */
export const AXES = Object.freeze(['x', 'y', 'z'] as const);

/**
 * Normalizes a {@link Dim3} to three dimensions, filling missing ones with 1.
 * Pure: the input is not modified and the result is frozen.
 *
 * @param dim - The extent to normalize.
 * @param label - Names the value in error messages, for example `grid`.
 * @throws TypeError if `dim` is not a number or an array of one to three numbers.
 * @throws RangeError if a dimension is not an integer from 1 to {@link MAX_LAUNCH_DIMENSION}.
 * @experimental Draft helper (WBS W1, WBS 2.4).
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
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${label} must be a positive integer, got ${String(value)}`);
  }
  if (value > MAX_LAUNCH_DIMENSION) {
    throw new RangeError(
      `${label} must be at most ${String(MAX_LAUNCH_DIMENSION)}, got ${String(value)}`,
    );
  }
  return value;
};
