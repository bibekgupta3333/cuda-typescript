import { GpuError, type GpuErrorOptions } from './gpu-error.js';

/** A kernel program failed to compile. `log` holds the compiler output. */
export class CompileError extends GpuError {
  /** The compiler's output; empty when the backend provided none. */
  public readonly log: string;

  constructor(message: string, options: GpuErrorOptions & { readonly log?: string } = {}) {
    super(message, options);
    this.log = options.log ?? '';
  }
}
