import { AXES, type NormalizedDim3 } from './dim3.js';
import type { NormalizedLaunchConfig } from './launch-config.js';

/**
 * The launch limits of one kernel on one device. Backends read them from the device
 * and the compiled kernel and pass the tighter of the two to `normalizeLaunchConfig`.
 *
 * | Field                  | CUDA                                                                                    | Metal                                                                   |
 * | ---------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
 * | `maxThreadsPerBlock`   | `MAX_THREADS_PER_BLOCK` (device) and `CU_FUNC_ATTRIBUTE_MAX_THREADS_PER_BLOCK` (kernel) | `maxTotalThreadsPerThreadgroup` of the pipeline                         |
 * | `maxBlockDim`          | `MAX_BLOCK_DIM_X/Y/Z`                                                                   | `maxThreadsPerThreadgroup`                                              |
 * | `maxGridDim`           | `MAX_GRID_DIM_X/Y/Z`                                                                    | `MAX_LAUNCH_DIMENSION` in each axis (to be confirmed on hardware, WBS 4.x) |
 * | `maxSharedMemoryBytes` | dynamic shared memory the kernel may still use (limit minus its static shared memory)   | `maxThreadgroupMemoryLength` minus the pipeline's static threadgroup memory |
 *
 * @experimental Draft contract (WBS 2.4); `Device.info` exposes the device part in WBS 2.1.
 */
export interface LaunchLimits {
  /** Most threads in one block (threadgroup): the product of the block dimensions. */
  readonly maxThreadsPerBlock: number;
  /** Most threads in one block per dimension. */
  readonly maxBlockDim: NormalizedDim3;
  /** Most blocks (threadgroups) in the grid per dimension. */
  readonly maxGridDim: NormalizedDim3;
  /** Most dynamic shared (threadgroup) memory per block, in bytes. */
  readonly maxSharedMemoryBytes: number;
}

/**
 * Checks normalized launch dimensions and shared memory against `limits`. Pure.
 * Internal: callers use `normalizeLaunchConfig(config, limits)`.
 *
 * @throws RangeError naming the first value that exceeds its limit.
 */
export const checkLaunchLimits = (config: NormalizedLaunchConfig, limits: LaunchLimits): void => {
  checkAxes(config.block, limits.maxBlockDim, 'block', 'maxBlockDim');
  const threads = config.block[0] * config.block[1] * config.block[2];
  if (threads > limits.maxThreadsPerBlock) {
    throw new RangeError(
      `block has ${String(threads)} threads (${config.block.join(' x ')}), above the limit ` +
        `of ${String(limits.maxThreadsPerBlock)} (maxThreadsPerBlock)`,
    );
  }
  checkAxes(config.grid, limits.maxGridDim, 'grid', 'maxGridDim');
  if (config.sharedMemoryBytes > limits.maxSharedMemoryBytes) {
    throw new RangeError(
      `sharedMemoryBytes is ${String(config.sharedMemoryBytes)}, above the limit of ` +
        `${String(limits.maxSharedMemoryBytes)} (maxSharedMemoryBytes)`,
    );
  }
};

const AXIS_INDICES = [0, 1, 2] as const;

const checkAxes = (
  dim: NormalizedDim3,
  max: NormalizedDim3,
  label: string,
  limitName: string,
): void => {
  AXIS_INDICES.forEach((i) => {
    const axis = AXES[i];
    if (dim[i] > max[i]) {
      throw new RangeError(
        `${label}.${axis} is ${String(dim[i])}, above the limit of ${String(max[i])} (${limitName}.${axis})`,
      );
    }
  });
};
