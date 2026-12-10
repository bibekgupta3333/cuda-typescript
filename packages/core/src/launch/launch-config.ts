import { type Dim3, type NormalizedDim3, normalizeDim3 } from './dim3.js';

/**
 * How a kernel is launched: the grid of blocks (CUDA) or threadgroups (Metal), the
 * threads per block, and dynamic shared (threadgroup) memory in bytes.
 *
 * @experimental Draft contract (WBS W1).
 */
export interface LaunchConfig {
  /** Number of blocks in each dimension. */
  readonly grid: Dim3;
  /** Number of threads per block in each dimension. */
  readonly block: Dim3;
  /** Dynamic shared memory per block, in bytes. Defaults to 0. */
  readonly sharedMemoryBytes?: number;
}

/**
 * A {@link LaunchConfig} with every field filled in. Frozen.
 *
 * @experimental Draft contract (WBS W1).
 */
export interface NormalizedLaunchConfig {
  readonly grid: NormalizedDim3;
  readonly block: NormalizedDim3;
  readonly sharedMemoryBytes: number;
}

/**
 * Validates a {@link LaunchConfig} and fills in defaults, so each backend maps one
 * shape to its launch call. Pure: the input is not modified and the result is frozen.
 *
 * @throws TypeError if `grid` or `block` is not a {@link Dim3}, or `sharedMemoryBytes` is not a number.
 * @throws RangeError if a dimension is not a positive safe integer or
 *   `sharedMemoryBytes` is not a non-negative safe integer.
 * @experimental Draft helper (WBS W1); device limits are checked by WBS 2.4.
 */
export const normalizeLaunchConfig = (config: LaunchConfig): NormalizedLaunchConfig => {
  const sharedMemoryBytes: unknown = config.sharedMemoryBytes ?? 0;
  if (typeof sharedMemoryBytes !== 'number') {
    throw new TypeError('sharedMemoryBytes must be a number');
  }
  if (!Number.isSafeInteger(sharedMemoryBytes) || sharedMemoryBytes < 0) {
    throw new RangeError(
      `sharedMemoryBytes must be a non-negative integer, got ${String(sharedMemoryBytes)}`,
    );
  }
  return Object.freeze({
    grid: normalizeDim3(config.grid, 'grid'),
    block: normalizeDim3(config.block, 'block'),
    sharedMemoryBytes,
  });
};
