import { GpuError } from './gpu-error.js';

/**
 * The device failed (for example a CUDA sticky context error). Every pending wait
 * rejects with this error and new work is refused until `device.reset()` (WBS 2.10).
 */
export class DeviceLostError extends GpuError {}
