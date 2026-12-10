import { setImmediate as yieldToEventLoop } from 'node:timers/promises';

/**
 * Largest host copy done in one step. ADR 0009: larger copies go in chunks of this
 * size with a yield to the event loop between them, so each step stays well under the
 * 10 ms drift budget (WBS 10.8).
 */
export const COPY_CHUNK_BYTES = 1024 * 1024;

/**
 * The bytes of `view`, without copying.
 *
 * @throws TypeError if `view` is not an `ArrayBufferView`.
 */
export const bytesOf = (view: ArrayBufferView, label: string): Uint8Array => {
  if (!ArrayBuffer.isView(view)) throw new TypeError(`${label} must be an ArrayBufferView`);
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
};

/**
 * Calls `copyChunk(offset, length)` over `[0, byteLength)` in {@link COPY_CHUNK_BYTES}
 * steps, yielding to the event loop between steps. `beforeChunk` runs first in every
 * step and may throw to stop the copy (for example after `dispose()`).
 */
export const copyInChunks = async (
  byteLength: number,
  copyChunk: (offset: number, length: number) => void,
  beforeChunk: () => void,
): Promise<void> => {
  for (let offset = 0; offset < byteLength; offset += COPY_CHUNK_BYTES) {
    if (offset > 0) await yieldToEventLoop();
    beforeChunk();
    copyChunk(offset, Math.min(COPY_CHUNK_BYTES, byteLength - offset));
  }
};
