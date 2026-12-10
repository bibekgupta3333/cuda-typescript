/** Why a {@link GpuResourceWarning} was emitted. */
export type GpuResourceWarningCode = 'GPU_RESOURCE_RELEASE_FAILED' | 'GPU_RESOURCE_LEAKED';

/**
 * A resource problem that must not throw, reported with `process.emitWarning`:
 *
 * - `GPU_RESOURCE_RELEASE_FAILED`: the native release in `dispose()` failed. The
 *   native error is kept unchanged as `cause`.
 * - `GPU_RESOURCE_LEAKED`: a resource was garbage-collected without `dispose()`. Its
 *   native handle is leaked, never freed from the finalizer.
 *
 * Listen with `process.on('warning', (w) => w instanceof GpuResourceWarning && ...)`.
 * It is a warning, not a thrown error, so it does not extend `GpuError`.
 */
export class GpuResourceWarning extends Error {
  public readonly code: GpuResourceWarningCode;
  /** The kind of resource, for example `Buffer`. */
  public readonly resource: string;

  constructor(
    code: GpuResourceWarningCode,
    resource: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'GpuResourceWarning';
    this.code = code;
    this.resource = resource;
    // Format the stack now. Until V8 formats it, the stack keeps every frame's
    // receiver alive, so a listener that keeps this warning would keep the resource.
    this.stack = String(this.stack);
  }
}
