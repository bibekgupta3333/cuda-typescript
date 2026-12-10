import { type LaunchLimits, MAX_LAUNCH_DIMENSION } from '@cuda-typescript/core';

import type { CompiledPipeline, DeviceLimits } from '../native/metal-native-api.js';

/**
 * The core {@link LaunchLimits} of one pipeline on one device (the WBS 2.4 mapping). Pure.
 * Metal has no per-axis grid limit below the 32-bit bound, so `maxGridDim` is
 * {@link MAX_LAUNCH_DIMENSION} on each axis (to be confirmed on hardware, WBS 4.4).
 */
export const launchLimitsOf = (device: DeviceLimits, pipeline: CompiledPipeline): LaunchLimits =>
  Object.freeze({
    maxThreadsPerBlock: pipeline.maxTotalThreadsPerThreadgroup,
    maxBlockDim: device.maxThreadsPerThreadgroup,
    maxGridDim: Object.freeze([
      MAX_LAUNCH_DIMENSION,
      MAX_LAUNCH_DIMENSION,
      MAX_LAUNCH_DIMENSION,
    ] as const),
    maxSharedMemoryBytes: Math.max(
      0,
      device.maxThreadgroupMemoryLength - pipeline.staticThreadgroupMemoryLength,
    ),
  });
