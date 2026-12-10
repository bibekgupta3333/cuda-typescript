import { DisposedError } from '../errors/disposed-error.js';
import { GpuResourceWarning } from './gpu-resource-warning.js';

/**
 * Base class of everything that owns a native handle (template method: subclasses
 * implement {@link NativeResource.releaseNative} only).
 *
 * - `dispose()` and `[Symbol.dispose]()` are idempotent and never throw, so `using`
 *   releases the resource.
 * - Public methods call {@link NativeResource.assertNotDisposed} first, so a disposed
 *   resource throws {@link DisposedError}.
 * - A failed release is reported as a {@link GpuResourceWarning} with the native error
 *   as `cause`, and is never retried: a leak is preferred to a double free.
 * - A resource that is garbage-collected without `dispose()` is reported as a
 *   {@link GpuResourceWarning} (`GPU_RESOURCE_LEAKED`). The finalizer only warns: it
 *   never frees native memory, because work still queued on the GPU may use it, and
 *   a leak is preferred to a use-after-free.
 *
 * Deferred release (WBS 2.11, ADR 0009) will make `releaseNative` queue the release
 * until in-flight work completes; `dispose()` itself stays synchronous.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1.
 */
export abstract class NativeResource implements Disposable {
  /**
   * Shared by every resource. The held value is only the kind: it must never
   * reference the resource or its native handle, or the resource could not be
   * collected and the finalizer could reach memory that is still in use.
   */
  static readonly #leaks = new FinalizationRegistry<string>((kind) => {
    process.emitWarning(
      new GpuResourceWarning(
        'GPU_RESOURCE_LEAKED',
        kind,
        `${kind} was garbage-collected without dispose(); its native handle was leaked, not released. Call dispose() or declare it with \`using\`.`,
      ),
    );
  });

  readonly #kind: string;
  #disposed = false;

  /** @param kind - The contract name used in errors and warnings, for example `Buffer`. */
  protected constructor(kind: string) {
    this.#kind = kind;
    // The resource is its own unregister token; registries hold tokens weakly.
    NativeResource.#leaks.register(this, kind, this);
  }

  /** Whether `dispose()` has been called. */
  public get disposed(): boolean {
    return this.#disposed;
  }

  /**
   * Releases the native handle. Idempotent and never throws: a failed release is
   * reported as a {@link GpuResourceWarning} and the handle is not released again.
   */
  public dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    NativeResource.#leaks.unregister(this);
    try {
      this.releaseNative();
    } catch (error) {
      process.emitWarning(
        new GpuResourceWarning(
          'GPU_RESOURCE_RELEASE_FAILED',
          this.#kind,
          `${this.#kind} release failed: ${messageOf(error)}`,
          { cause: error },
        ),
      );
    }
  }

  /** Same as {@link NativeResource.dispose}, so `using` releases the resource. */
  public [Symbol.dispose](): void {
    this.dispose();
  }

  /**
   * Call first in every public method that uses the native handle.
   *
   * @throws {@link DisposedError} if `dispose()` has been called.
   */
  protected assertNotDisposed(): void {
    if (this.#disposed) throw new DisposedError(this.#kind);
  }

  /**
   * Releases the native handle. Called at most once, by `dispose()`, never by the
   * leak finalizer. May throw; `dispose()` turns the error into a warning.
   */
  protected abstract releaseNative(): void;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
