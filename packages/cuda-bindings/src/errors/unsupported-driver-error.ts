import { BackendUnavailableError } from '@cuda-typescript/core';

import type { CudaVersion } from '../version/cuda-version.js';

/** Options for {@link UnsupportedDriverError}. */
export interface UnsupportedDriverErrorOptions {
  /** The driver's version (`cuDriverGetVersion`); 0.0 when it reported 0 (no usable driver). */
  readonly driverVersion: CudaVersion;
  /** The oldest driver version that would work. */
  readonly requiredVersion: CudaVersion;
  /** What needs the newer driver, for example `cuda-typescript` or `memoryPools`. */
  readonly feature: string;
  /** The API that reported the version. Default: `cuDriverGetVersion`. */
  readonly api?: string;
}

/**
 * The installed NVIDIA driver is too old for cuda-typescript, or for one feature
 * (WBS 3.7). A `BackendUnavailableError`, so the registry treats a too-old driver like
 * a missing one; the message names both versions and what to update.
 */
export class UnsupportedDriverError extends BackendUnavailableError {
  /** The driver's version. */
  public readonly driverVersion: CudaVersion;
  /** The oldest driver version that would work. */
  public readonly requiredVersion: CudaVersion;
  /** What needs the newer driver. */
  public readonly feature: string;

  constructor(message: string, options: UnsupportedDriverErrorOptions) {
    super(message, { api: options.api ?? 'cuDriverGetVersion' });
    this.driverVersion = Object.freeze({ ...options.driverVersion });
    this.requiredVersion = Object.freeze({ ...options.requiredVersion });
    this.feature = options.feature;
  }
}
