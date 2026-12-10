import { GpuError } from '@cuda-typescript/core';

/**
 * A GPU failure reported by the fake backend: out of simulated device memory, or a
 * built-in kernel that accessed memory outside its buffers. The fake's counterpart of
 * `CudaError` and `MetalError`.
 */
export class FakeGpuError extends GpuError {}
