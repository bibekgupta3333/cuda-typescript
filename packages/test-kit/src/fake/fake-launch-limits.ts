import type { LaunchLimits } from '@cuda-typescript/core';

/**
 * The launch limits of every fake device and kernel: those of a typical CUDA GPU, so
 * launch validation meets realistic bounds.
 */
export const FAKE_LAUNCH_LIMITS: LaunchLimits = Object.freeze({
  maxThreadsPerBlock: 1024,
  maxBlockDim: Object.freeze([1024, 1024, 64] as const),
  maxGridDim: Object.freeze([2 ** 31 - 1, 65_535, 65_535] as const),
  maxSharedMemoryBytes: 48 * 1024,
});
