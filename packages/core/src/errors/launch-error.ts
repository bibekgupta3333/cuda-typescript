import { GpuError } from './gpu-error.js';

/** A kernel launch was rejected by the backend. */
export class LaunchError extends GpuError {}
