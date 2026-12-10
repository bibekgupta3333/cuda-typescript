import type { Stream } from '@cuda-typescript/core';

/**
 * Maps each Metal stream to the function that resolves when its submitted work has
 * completed, so a buffer copy can order itself after a stream (`CopyOptions.stream`)
 * without importing the stream class (which imports the buffer class).
 */
const IDLE = new WeakMap<Stream, () => Promise<void>>();

/** Records how to wait for `stream`'s work. Called by the Metal stream's constructor. */
export const registerStream = (stream: Stream, idle: () => Promise<void>): void => {
  IDLE.set(stream, idle);
};

/**
 * Resolves when the work submitted to `stream` so far has completed (never rejects;
 * its errors are reported by `stream.synchronize()`).
 *
 * @throws TypeError if `stream` was not created by the Metal backend.
 */
export const streamIdle = (stream: Stream): Promise<void> => {
  const idle = IDLE.get(stream);
  if (idle === undefined) throw new TypeError('The stream was not created by the Metal backend');
  return idle();
};
