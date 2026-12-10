import { type GpuError, LaunchError, type NormalizedDim3 } from '@cuda-typescript/core';

import { completionError, nativeErrorDetails } from '../errors/native-errors.js';
import type { CompletionRecord } from '../native/metal-native-api.js';
import type { MetalRuntime } from './metal-runtime.js';
import type { RetainedHandle } from './retained-handle.js';

/**
 * A validated launch, ready to encode: the handles it needs and its argument bytes.
 */
export interface PreparedLaunch {
  readonly pipeline: RetainedHandle;
  /** Buffer handles and packed scalars, in kernel-parameter order. */
  readonly args: readonly (RetainedHandle | Uint8Array)[];
  readonly grid: NormalizedDim3;
  readonly block: NormalizedDim3;
  readonly sharedMemoryBytes: number;
}

/** How a launch ended: `undefined` on success, else the error its command buffer reported. */
export type LaunchOutcome = GpuError | undefined;

interface Entry {
  readonly launch: PreparedLaunch;
  readonly handles: readonly RetainedHandle[];
  readonly settle: (outcome: LaunchOutcome) => void;
}

/**
 * Back-pressure for one command queue (ADR 0009, spike S2 Q2): at most `maxInFlight`
 * command buffers are committed, so `commandBuffer` never blocks the JS thread. Further
 * launches wait in a FIFO that holds their handles ({@link RetainedHandle.hold}) and are
 * encoded as completions free slots. Nothing awaits between taking a launch and
 * encoding it.
 */
export class SubmissionQueue {
  readonly #runtime: MetalRuntime;
  readonly #queue: RetainedHandle;
  readonly #maxInFlight: number;
  readonly #waiting: Entry[] = [];
  #inFlight = 0;

  constructor(runtime: MetalRuntime, queue: RetainedHandle, maxInFlight: number) {
    this.#runtime = runtime;
    this.#queue = queue;
    this.#maxInFlight = maxInFlight;
  }

  /**
   * Encodes `launch` now if a slot is free and nothing is waiting, else queues it.
   * Resolves (never rejects) with the launch's outcome once its command buffer completes.
   *
   * @throws {@link LaunchError} if encoding it now fails. A queued launch that fails to
   *   encode later resolves with that error instead.
   */
  public submit(launch: PreparedLaunch): Promise<LaunchOutcome> {
    const handles = [
      this.#queue,
      launch.pipeline,
      ...launch.args.filter((arg): arg is RetainedHandle => !(arg instanceof Uint8Array)),
    ];
    for (const handle of handles) handle.hold();
    const { promise, resolve } = Promise.withResolvers<LaunchOutcome>();
    const entry: Entry = { launch, handles, settle: resolve };
    if (this.#inFlight < this.#maxInFlight && this.#waiting.length === 0) {
      this.#encode(entry);
    } else {
      this.#waiting.push(entry);
    }
    return promise;
  }

  #encode(entry: Entry): void {
    const { native, dispatcher } = this.#runtime;
    const { launch } = entry;
    const id = dispatcher.expect((record) => {
      this.#complete(entry, record);
    });
    this.#inFlight += 1;
    try {
      native.dispatch(
        this.#queue.value,
        launch.pipeline.value,
        launch.args.map((arg) => (arg instanceof Uint8Array ? arg : arg.value)),
        launch.grid,
        launch.block,
        launch.sharedMemoryBytes,
        id,
      );
    } catch (error) {
      dispatcher.cancel(id);
      this.#inFlight -= 1;
      const { message, options } = nativeErrorDetails(error, 'dispatch');
      throw new LaunchError(message, options);
    } finally {
      // Committed command buffers retain their resources; the handles may go now.
      for (const handle of entry.handles) handle.unhold();
    }
  }

  #complete(entry: Entry, record: CompletionRecord): void {
    this.#inFlight -= 1;
    entry.settle(completionError(record));
    this.#encodeWaiting();
  }

  #encodeWaiting(): void {
    while (this.#inFlight < this.#maxInFlight) {
      const entry = this.#waiting.shift();
      if (entry === undefined) return;
      try {
        this.#encode(entry);
      } catch (error) {
        entry.settle(error as LaunchError);
      }
    }
  }
}
