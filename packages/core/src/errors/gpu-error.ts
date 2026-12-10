/** Options shared by every {@link GpuError}. */
export interface GpuErrorOptions {
  /** The native status code (for example a `CUresult` name or an `NSError` code), kept unchanged. */
  readonly code?: string | number;
  /** The native or public API call that failed, for example `cuMemAlloc`. */
  readonly api?: string;
  /** The underlying error, kept as the standard `cause`. */
  readonly cause?: unknown;
}

/**
 * Base class of every error this library throws for a GPU or backend failure.
 *
 * Argument errors stay standard (`RangeError`, `TypeError`) and abort uses the
 * standard `DOMException` named `AbortError`; none of them extend this class.
 */
export class GpuError extends Error {
  /** The native status code, unchanged (for example `'CUDA_ERROR_OUT_OF_MEMORY'` or `2`). */
  public readonly code: string | number | undefined;
  /** The native or public API call that failed, for example `cuMemAlloc`. */
  public readonly api: string | undefined;

  constructor(message: string, options: GpuErrorOptions = {}) {
    super(message, 'cause' in options ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code;
    this.api = options.api;
  }
}
