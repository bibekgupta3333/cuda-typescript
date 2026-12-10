import { DisposedError } from '../errors/disposed-error.js';

/**
 * Base class of everything that owns a native handle (template method: subclasses
 * implement {@link NativeResource.releaseNative} only).
 *
 * Draft for the walking skeleton (WBS W1): idempotent `dispose()`, `using` support
 * and the use-after-dispose check. The leak warning (`FinalizationRegistry`, WBS 2.2)
 * and deferred release until in-flight work completes (WBS 2.11) come later.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1 and 2.2.
 */
export abstract class NativeResource implements Disposable {
  readonly #kind: string;
  #disposed = false;

  /** @param kind - The contract name used in errors and warnings, for example `Buffer`. */
  protected constructor(kind: string) {
    this.#kind = kind;
  }

  /** Whether `dispose()` has been called. */
  public get disposed(): boolean {
    return this.#disposed;
  }

  /**
   * Releases the native handle. Idempotent and never throws: a failed release is
   * reported with `process.emitWarning` and the handle is not released again (a leak
   * is preferred to a double free).
   */
  public dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    try {
      this.releaseNative();
    } catch (error) {
      process.emitWarning(`${this.#kind} release failed: ${messageOf(error)}`, {
        type: 'GpuResourceWarning',
      });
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

  /** Releases the native handle. Called at most once, by `dispose()`. May throw. */
  protected abstract releaseNative(): void;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
