import { GpuError, type GpuErrorOptions } from './gpu-error.js';

/** A resource was used after `dispose()`. */
export class DisposedError extends GpuError {
  /** The kind of resource, for example `Buffer`. */
  public readonly resource: string;

  constructor(resource: string, options: GpuErrorOptions = {}) {
    super(`${resource} has been disposed`, options);
    this.resource = resource;
  }
}
