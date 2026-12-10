import { BackendUnavailableError } from '@cuda-typescript/core';

import type { LibraryCandidate } from './candidates.js';
import type { NvidiaLibrary } from './nvidia-libraries.js';

/** One candidate the pathfinder tried, and why it was rejected. */
export interface LibrarySearchAttempt {
  readonly candidate: LibraryCandidate;
  /** `not found`, or `load failed: <loader message>` for a file or name the loader rejected. */
  readonly outcome: string;
}

/** Options for {@link LibraryNotFoundError}. */
export interface LibraryNotFoundErrorOptions {
  readonly library: NvidiaLibrary;
  /** `platform/arch` of the search, for example `linux/x64`. */
  readonly target: string;
  readonly attempts: readonly LibrarySearchAttempt[];
  /** The loader errors, if any candidate existed but failed to load. */
  readonly cause?: unknown;
}

const describeAttempt = ({ candidate, outcome }: LibrarySearchAttempt): string =>
  `  - ${candidate.path} (${candidate.via}): ${outcome}`;

const messageFor = ({ library, target, attempts }: LibraryNotFoundErrorOptions): string =>
  attempts.length === 0
    ? `Cannot load the NVIDIA library "${library}": CUDA is not available on ${target} and no override path was given.`
    : [
        `Cannot load the NVIDIA library "${library}" on ${target}. Tried, in order:`,
        ...attempts.map(describeAttempt),
      ].join('\n');

/**
 * An NVIDIA library (`libcuda`, `libnvrtc`, `libnvJitLink`) was not found or did
 * not load. The message lists every location tried, in order, with the reason
 * each was rejected. It extends `BackendUnavailableError` because without the
 * library the CUDA backend can't run.
 */
export class LibraryNotFoundError extends BackendUnavailableError {
  public readonly library: NvidiaLibrary;
  /** Every candidate tried, in search order. */
  public readonly attempts: readonly LibrarySearchAttempt[];

  constructor(options: LibraryNotFoundErrorOptions) {
    super(messageFor(options), 'cause' in options ? { cause: options.cause } : {});
    this.library = options.library;
    this.attempts = Object.freeze([...options.attempts]);
  }
}
