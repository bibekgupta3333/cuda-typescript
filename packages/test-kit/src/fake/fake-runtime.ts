import {
  DisposedError,
  type KernelLanguage,
  type Stream,
  type WaitOptions,
} from '@cuda-typescript/core';

import { FakeGpuError } from './fake-gpu-error.js';
import { FakeHandle } from './fake-handle.js';
import { FakeNativeError } from './fake-native-error.js';
import { waitFor } from './wait-for.js';

/** Settings of a {@link FakeRuntime}, resolved from `FakeBackendOptions`. */
export interface FakeRuntimeSettings {
  readonly kernelLanguage: KernelLanguage;
  readonly memoryBytes: number;
  readonly spinIterationsPerMs: number;
  readonly honorWaitOptions: boolean;
}

/**
 * The fake backend's simulated native layer, shared by one backend and everything it
 * creates: handle accounting, simulated device memory, injected release failures and
 * the wait policy.
 */
export class FakeRuntime {
  public readonly settings: FakeRuntimeSettings;
  #liveHandles = 0;
  #allocatedBytes = 0;
  #releaseFault: string | undefined;
  /** Each stream of this runtime and how to wait for its work; weak, so streams can be collected. */
  readonly #streams = new WeakMap<Stream, () => Promise<void>>();

  constructor(settings: FakeRuntimeSettings) {
    this.settings = settings;
  }

  /** Handles opened and not yet freed. */
  public get liveHandleCount(): number {
    return this.#liveHandles;
  }

  /** Bytes of simulated device memory in use. */
  public get allocatedBytes(): number {
    return this.#allocatedBytes;
  }

  /**
   * Opens a handle that owns `bytes` of simulated device memory.
   *
   * @throws FakeGpuError (`FAKE_OUT_OF_MEMORY`) if the memory isn't available.
   */
  public open(bytes = 0, onFree: () => void = () => undefined): FakeHandle {
    if (this.#allocatedBytes + bytes > this.settings.memoryBytes) {
      throw new FakeGpuError(
        `Out of fake device memory: ${String(bytes)} bytes requested, ` +
          `${String(this.settings.memoryBytes - this.#allocatedBytes)} free`,
        { code: 'FAKE_OUT_OF_MEMORY', api: 'allocate' },
      );
    }
    this.#liveHandles += 1;
    this.#allocatedBytes += bytes;
    return new FakeHandle(() => {
      this.#liveHandles -= 1;
      this.#allocatedBytes -= bytes;
      onFree();
    });
  }

  /** Makes the next {@link FakeRuntime.release} fail with `code` and leak its handle. */
  public failNextRelease(code: string): void {
    this.#releaseFault = code;
  }

  /**
   * Releases `handle`, as a resource's `releaseNative()` does.
   *
   * @throws FakeNativeError if a failure was injected; the handle is then leaked, never freed.
   */
  public release(handle: FakeHandle, kind: string): void {
    const code = this.#releaseFault;
    if (code !== undefined) {
      this.#releaseFault = undefined;
      throw new FakeNativeError(`Injected release failure of a ${kind}`, code, 'release');
    }
    handle.release();
  }

  /** Registers a stream of this runtime; `idle` resolves once its work so far has completed. */
  public registerStream(stream: Stream, idle: () => Promise<void>): void {
    this.#streams.set(stream, idle);
  }

  /**
   * Resolves (never rejects) once the work `stream` holds so far has completed, so a
   * copy ordered on it runs after that work.
   *
   * @throws TypeError if `stream` is not a stream of this runtime.
   * @throws DisposedError if `stream` has been disposed.
   */
  public idleOf(stream: Stream): Promise<void> {
    const idle = this.#streams.get(stream);
    if (idle === undefined) throw new TypeError('options.stream is not a stream of this backend');
    if (stream.disposed) throw new DisposedError('Stream');
    return idle();
  }

  /** Waits for `work` under `options`; a runtime that doesn't honor them ignores them. */
  public wait<T>(work: Promise<T>, options: WaitOptions | undefined): Promise<T> {
    return this.settings.honorWaitOptions ? waitFor(work, options) : work;
  }
}
