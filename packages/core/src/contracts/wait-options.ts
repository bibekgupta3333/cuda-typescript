/**
 * Options for every call that waits on the GPU.
 *
 * Draft: the fields are part of the contract now; backends honor them from WBS 2.9.
 *
 * @experimental Draft contract (WBS W1); behavior specified by WBS 2.9.
 */
export interface WaitOptions {
  /** Aborting rejects the wait with a `DOMException` named `AbortError`. The GPU work keeps running. */
  readonly signal?: AbortSignal;
  /** Rejects the wait with a `TimeoutError` after this many milliseconds. The GPU work keeps running. */
  readonly timeoutMs?: number;
}
