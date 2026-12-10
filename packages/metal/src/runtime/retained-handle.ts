import { GpuResourceWarning } from '@cuda-typescript/core';

import type { NativeHandle } from '../native/metal-native-api.js';

/**
 * A native handle whose release waits until no queued launch holds it.
 *
 * A launch that waits in JS for a command-buffer slot keeps strong references to its
 * resources (spike S2, Q7); the native handles must stay valid until it is encoded,
 * even if the user disposes the resources first. Once encoded, the command buffer
 * retains the Metal objects itself, so releasing the handle then is safe.
 */
export class RetainedHandle {
  readonly #value: NativeHandle;
  readonly #kind: string;
  readonly #release: (handle: NativeHandle) => void;
  #holds = 0;
  #releaseRequested = false;
  #released = false;

  /** @param kind - The contract name of the owning resource, used in warnings. */
  constructor(value: NativeHandle, kind: string, release: (handle: NativeHandle) => void) {
    this.#value = value;
    this.#kind = kind;
    this.#release = release;
  }

  /** The native handle. Valid until the handle is released. */
  public get value(): NativeHandle {
    return this.#value;
  }

  /** Whether the native handle has been released. */
  public get released(): boolean {
    return this.#released;
  }

  /** Keeps the native handle valid until the matching {@link RetainedHandle.unhold}. */
  public hold(): void {
    this.#holds += 1;
  }

  /**
   * Ends one {@link RetainedHandle.hold}. Performs a release requested meanwhile; a
   * failure there is reported as a warning, because the caller can't act on it.
   */
  public unhold(): void {
    this.#holds -= 1;
    if (this.#holds > 0 || !this.#releaseRequested || this.#released) return;
    this.#releaseNowOrWarn('deferred release');
  }

  /**
   * Releases the handle like {@link RetainedHandle.release}, but reports a failure as a
   * `GPU_RESOURCE_RELEASE_FAILED` warning instead of throwing. For rollback paths,
   * where a release failure must not replace the error being reported.
   */
  public releaseOrWarn(): void {
    if (this.#releaseRequested) return;
    this.#releaseRequested = true;
    if (this.#holds === 0) this.#releaseNowOrWarn('release');
  }

  /**
   * Releases the native handle now, or once the last hold ends. Idempotent.
   *
   * @throws the native error if an immediate release fails (the caller reports it).
   */
  public release(): void {
    if (this.#releaseRequested) return;
    this.#releaseRequested = true;
    if (this.#holds === 0) this.#releaseNow();
  }

  #releaseNowOrWarn(what: string): void {
    try {
      this.#releaseNow();
    } catch (error) {
      // Same report as a failed release in NativeResource.dispose(): native error as cause.
      process.emitWarning(
        new GpuResourceWarning(
          'GPU_RESOURCE_RELEASE_FAILED',
          this.#kind,
          `${this.#kind} ${what} failed: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        ),
      );
    }
  }

  #releaseNow(): void {
    // Marked first: a failed release is never retried (a leak beats a double free).
    this.#released = true;
    this.#release(this.#value);
  }
}
