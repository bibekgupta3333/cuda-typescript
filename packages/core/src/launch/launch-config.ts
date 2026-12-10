import { type Dim3, type NormalizedDim3, normalizeDim3 } from './dim3.js';
import { checkLaunchLimits, type LaunchLimits } from './launch-limits.js';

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
 * Largest dynamic shared memory size: `2^32 - 1` bytes, because `cuLaunchKernel`
 * takes it as a 32-bit `unsigned int`. Applied to every backend, like
 * `MAX_LAUNCH_DIMENSION`.
 *
 * @experimental Draft constant (WBS 2.4).
 */
export const MAX_SHARED_MEMORY_BYTES = 0xffff_ffff;

/**
 * Validates a {@link LaunchConfig} and fills in defaults, so each backend maps one
 * shape to its launch call. Pure: the input is not modified and the result is frozen.
 *
 * Without `limits` only the shape and the 32-bit bounds are checked. Backends pass the
 * limits of the device and kernel, so an oversized launch fails here with a message
 * naming the limit instead of as an opaque native error.
 *
 * @param config - The launch configuration.
 * @param limits - The device and kernel limits to check against.
 * @throws TypeError if `grid` or `block` is not a {@link Dim3}, or `sharedMemoryBytes` is not a number.
 * @throws RangeError if a dimension is not an integer from 1 to `MAX_LAUNCH_DIMENSION`,
 *   `sharedMemoryBytes` is not an integer from 0 to {@link MAX_SHARED_MEMORY_BYTES},
 *   or a value exceeds `limits`.
 * @experimental Draft helper (WBS W1, WBS 2.4).
 */
export const normalizeLaunchConfig = (
  config: LaunchConfig,
  limits?: LaunchLimits,
): NormalizedLaunchConfig => {
  // The default applies only to a missing value; an explicit null is a caller mistake.
  const { sharedMemoryBytes = 0 } = config;
  const normalized: NormalizedLaunchConfig = Object.freeze({
    grid: normalizeDim3(config.grid, 'grid'),
    block: normalizeDim3(config.block, 'block'),
    sharedMemoryBytes: checkSharedMemoryBytes(sharedMemoryBytes),
  });
  if (limits !== undefined) checkLaunchLimits(normalized, limits);
  return normalized;
};

const checkSharedMemoryBytes = (value: unknown): number => {
  if (typeof value !== 'number') throw new TypeError('sharedMemoryBytes must be a number');
  if (!Number.isInteger(value) || value < 0 || value > MAX_SHARED_MEMORY_BYTES) {
    throw new RangeError(
      `sharedMemoryBytes must be an integer from 0 to ${String(MAX_SHARED_MEMORY_BYTES)}, ` +
        `got ${String(value)}`,
    );
  }
  return value;
};
