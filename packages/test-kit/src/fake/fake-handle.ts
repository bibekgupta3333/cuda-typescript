/**
 * A simulated native handle with deferred release (the model of WBS 2.11 and ADR 0009):
 * work in flight holds it, and a release requested meanwhile takes effect when the
 * last hold ends. Released at most once.
 */
export class FakeHandle {
  readonly #onFree: () => void;
  #holds = 0;
  #releaseRequested = false;
  #freed = false;

  /** @param onFree - Called once, when the handle is actually freed. */
  constructor(onFree: () => void) {
    this.#onFree = onFree;
  }

  /** Whether the handle has been freed (released and no longer held). */
  public get freed(): boolean {
    return this.#freed;
  }

  /** Keeps the handle alive until the matching {@link FakeHandle.unhold}. */
  public hold(): void {
    this.#holds += 1;
  }

  /** Ends one hold; frees the handle if a release was requested meanwhile. */
  public unhold(): void {
    this.#holds -= 1;
    this.#freeIfDone();
  }

  /** Frees the handle now, or once the last hold ends. Idempotent. */
  public release(): void {
    this.#releaseRequested = true;
    this.#freeIfDone();
  }

  #freeIfDone(): void {
    if (this.#freed || !this.#releaseRequested || this.#holds > 0) return;
    this.#freed = true;
    this.#onFree();
  }
}
