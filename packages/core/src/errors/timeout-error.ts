import { GpuError, type GpuErrorOptions } from './gpu-error.js';

/**
 * A wait exceeded the caller's `timeoutMs` (WBS 2.9). The GPU work keeps running and
 * its resources stay valid until it completes. A timeout enforced by the system on
 * the GPU itself is a {@link DeviceLostError} instead.
 */
export class TimeoutError extends GpuError {
  /** The caller's timeout, in milliseconds. */
  public readonly timeoutMs: number;

  constructor(timeoutMs: number, options: GpuErrorOptions = {}) {
    super(`Timed out after ${String(timeoutMs)} ms`, options);
    this.timeoutMs = timeoutMs;
  }
}
