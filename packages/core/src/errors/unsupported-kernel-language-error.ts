import { GpuError, type GpuErrorOptions } from './gpu-error.js';

/** A program has no source in a kernel language the backend can compile. */
export class UnsupportedKernelLanguageError extends GpuError {
  /** The kernel languages that were available, frozen. */
  public readonly supported: readonly string[];

  constructor(
    message: string,
    options: GpuErrorOptions & { readonly supported?: readonly string[] } = {},
  ) {
    super(message, options);
    this.supported = Object.freeze([...(options.supported ?? [])]);
  }
}
