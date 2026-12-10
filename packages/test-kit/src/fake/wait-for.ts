import { TimeoutError, type WaitOptions } from '@cuda-typescript/core';

/** The rejection of an aborted wait: a `DOMException` named `AbortError` (WBS 2.9). */
const abortError = (): DOMException =>
  new DOMException('The wait was aborted; the GPU work keeps running', 'AbortError');

/**
 * Waits for `work`, honoring `options` the way the contract asks (WBS 2.9): an abort
 * rejects with a `DOMException` named `AbortError` (at once if the signal is already
 * aborted), and `timeoutMs` rejects with a {@link TimeoutError}. Neither cancels
 * `work`, which keeps running; the caller keeps its resources valid until it settles.
 *
 * Internal to the fake backend; the real backends get their own in WBS 2.9.
 *
 * @throws RangeError (as a rejection) if `timeoutMs` is not a non-negative finite number.
 */
export const waitFor = <T>(work: Promise<T>, options: WaitOptions = {}): Promise<T> => {
  const { signal, timeoutMs } = options;
  if (timeoutMs !== undefined && !(Number.isFinite(timeoutMs) && timeoutMs >= 0)) {
    return Promise.reject(
      new RangeError(`timeoutMs must be a non-negative finite number, got ${String(timeoutMs)}`),
    );
  }
  if (signal?.aborted === true) return Promise.reject(abortError());
  if (signal === undefined && timeoutMs === undefined) return work;
  return new Promise<T>((resolve, reject) => {
    let timer: NodeJS.Timeout | undefined;
    const settle = (finish: () => void): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      finish();
    };
    const onAbort = (): void => {
      settle(() => {
        reject(abortError());
      });
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        settle(() => {
          reject(new TimeoutError(timeoutMs));
        });
      }, timeoutMs);
    }
    // Resolving with the settled `work` adopts its value or its rejection.
    const onSettled = (): void => {
      settle(() => {
        resolve(work);
      });
    };
    work.then(onSettled, onSettled);
  });
};
