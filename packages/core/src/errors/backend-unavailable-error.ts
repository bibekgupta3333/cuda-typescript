import { GpuError, type GpuErrorOptions } from './gpu-error.js';

/** No usable backend, or the requested backend can't run on this host. */
export class BackendUnavailableError extends GpuError {
  /** Why each backend was unavailable, keyed by backend name. */
  public readonly reasons: Readonly<Record<string, string>>;

  constructor(
    message: string,
    options: GpuErrorOptions & { readonly reasons?: Readonly<Record<string, string>> } = {},
  ) {
    super(message, options);
    this.reasons = Object.freeze({ ...options.reasons });
  }
}
