import { GpuError, type GpuErrorOptions } from '@cuda-typescript/core';

/**
 * Options for a {@link MetalError}.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export interface MetalErrorOptions extends GpuErrorOptions {
  /** The `NSError` domain (for example `MTLCommandBufferErrorDomain`), kept unchanged. */
  readonly domain?: string;
}

/**
 * A Metal call failed. `code` is the `NSError` code (or an `ERR_METAL_*` code for a
 * nil result without an `NSError`), `domain` the `NSError` domain, `api` the Metal call.
 *
 * @experimental Walking skeleton (WBS W2); finalized in WBS 4.5.
 */
export class MetalError extends GpuError {
  public readonly domain: string | undefined;

  constructor(message: string, options: MetalErrorOptions = {}) {
    super(message, options);
    this.domain = options.domain;
  }
}
