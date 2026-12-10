import {
  type Dim3,
  type LaunchConfig,
  type LaunchLimits,
  MAX_LAUNCH_DIMENSION,
  MAX_SHARED_MEMORY_BYTES,
  type NormalizedDim3,
} from '@cuda-typescript/core';
import fc from 'fast-check';

import { arbSafeInteger } from './integers.js';

/** One valid launch dimension, from 1 to `max` (default `MAX_LAUNCH_DIMENSION`). */
export const arbDimension = (max: number = MAX_LAUNCH_DIMENSION): fc.Arbitrary<number> =>
  arbSafeInteger(1, max);

/**
 * A valid {@link Dim3} in every accepted form (a count, or a tuple of one to three
 * counts), with each dimension at most `max` (default `MAX_LAUNCH_DIMENSION`).
 */
export const arbDim3 = (max: number = MAX_LAUNCH_DIMENSION): fc.Arbitrary<Dim3> => {
  const dimension = arbDimension(max);
  return fc.oneof(
    dimension,
    fc.tuple(dimension),
    fc.tuple(dimension, dimension),
    fc.tuple(dimension, dimension, dimension),
  );
};

/** A full three-axis extent with each axis from 1 to its entry in `max`. */
export const arbNormalizedDim3 = (max: NormalizedDim3): fc.Arbitrary<NormalizedDim3> =>
  fc.tuple(arbDimension(max[0]), arbDimension(max[1]), arbDimension(max[2]));

/**
 * Device and kernel launch limits, from tiny (1 thread) to the 32-bit bounds, so
 * properties also meet limits no real GPU has.
 */
export const arbLaunchLimits = (): fc.Arbitrary<LaunchLimits> =>
  fc.record({
    maxThreadsPerBlock: arbSafeInteger(1, 4096),
    maxBlockDim: arbNormalizedDim3([4096, 4096, 4096]),
    maxGridDim: arbNormalizedDim3([
      MAX_LAUNCH_DIMENSION,
      MAX_LAUNCH_DIMENSION,
      MAX_LAUNCH_DIMENSION,
    ]),
    maxSharedMemoryBytes: arbSafeInteger(0, MAX_SHARED_MEMORY_BYTES),
  });

/**
 * A launch configuration that fits `limits`: each block axis within `maxBlockDim`
 * and the block's thread count within `maxThreadsPerBlock`.
 */
export const arbLaunchConfigWithin = (limits: LaunchLimits): fc.Arbitrary<LaunchConfig> => {
  const [maxX, maxY, maxZ] = limits.maxBlockDim;
  const threads = limits.maxThreadsPerBlock;
  const block = arbDimension(Math.min(maxX, threads)).chain((x) =>
    arbDimension(Math.min(maxY, Math.floor(threads / x))).chain((y) =>
      arbDimension(Math.min(maxZ, Math.floor(threads / (x * y)))).map((z): NormalizedDim3 => [
        x,
        y,
        z,
      ]),
    ),
  );
  return fc.record({
    grid: arbNormalizedDim3(limits.maxGridDim),
    block,
    sharedMemoryBytes: arbSafeInteger(0, limits.maxSharedMemoryBytes),
  });
};
