import {
  type Availability,
  Backend,
  BackendUnavailableError,
  type Device,
  type KernelLanguage,
} from '@cuda-typescript/core';

import { FakeDevice } from './fake-device.js';
import { FakeRuntime } from './fake-runtime.js';

/** Options for {@link FakeBackend}. Every field is optional. */
export interface FakeBackendOptions {
  /** Registry name. Default `'fake'`. */
  readonly name?: string;
  /** The kernel language it "compiles", which picks a `Program`'s source. Default `'cuda-cpp'`. */
  readonly kernelLanguage?: KernelLanguage;
  /** Number of devices. Default 1. */
  readonly deviceCount?: number;
  /** When set, `isAvailable()` reports this reason and `devices()` throws. */
  readonly unavailableReason?: string;
  /** Simulated device memory shared by all devices, in bytes. Default 1 GiB. */
  readonly memoryBytes?: number;
  /** Speed of the `spin` built-in, which sets its simulated duration. Default 100,000 iterations per ms. */
  readonly spinIterationsPerMs?: number;
  /**
   * Whether waits honor `WaitOptions` (abort and timeout, WBS 2.9). Default `true`.
   * `false` imitates a backend that doesn't implement them yet, to test that the
   * shared suite catches it.
   */
  readonly honorWaitOptions?: boolean;
}

const DEFAULT_MEMORY_BYTES = 2 ** 30;
const DEFAULT_SPIN_ITERATIONS_PER_MS = 100_000;

/**
 * An in-memory CPU backend for tests (WBS 2.7). It implements every contract with
 * simulated device memory, in-order streams whose work completes asynchronously, and
 * deferred release; it "compiles" only the built-in kernels of the shared suite
 * (`vectorAdd`, `affine`, `spin`, `echoScalars`). It passes the shared backend suite in
 * every PR, so core and the umbrella package can be tested against it without a GPU.
 *
 * Fault injection: {@link FakeBackend.failNextRelease}.
 */
export class FakeBackend extends Backend {
  public readonly name: string;
  public readonly kernelLanguage: KernelLanguage;
  readonly #runtime: FakeRuntime;
  readonly #deviceCount: number;
  readonly #unavailableReason: string | undefined;
  #devices: readonly Device[] | undefined;

  /** @throws RangeError if a numeric option is out of range. */
  constructor(options: FakeBackendOptions = {}) {
    super();
    const {
      name = 'fake',
      kernelLanguage = 'cuda-cpp',
      deviceCount = 1,
      unavailableReason,
      memoryBytes = DEFAULT_MEMORY_BYTES,
      spinIterationsPerMs = DEFAULT_SPIN_ITERATIONS_PER_MS,
      honorWaitOptions = true,
    } = options;
    if (!Number.isSafeInteger(deviceCount) || deviceCount < 1) {
      throw new RangeError(`deviceCount must be a positive integer, got ${String(deviceCount)}`);
    }
    if (!Number.isSafeInteger(memoryBytes) || memoryBytes < 0) {
      throw new RangeError(
        `memoryBytes must be a non-negative integer, got ${String(memoryBytes)}`,
      );
    }
    if (!(Number.isFinite(spinIterationsPerMs) && spinIterationsPerMs > 0)) {
      throw new RangeError(
        `spinIterationsPerMs must be a positive number, got ${String(spinIterationsPerMs)}`,
      );
    }
    this.name = name;
    this.kernelLanguage = kernelLanguage;
    this.#deviceCount = deviceCount;
    this.#unavailableReason = unavailableReason;
    this.#runtime = new FakeRuntime({
      kernelLanguage,
      memoryBytes,
      spinIterationsPerMs,
      honorWaitOptions,
    });
  }

  /** Simulated native handles (devices, streams, buffers, kernels) not yet freed. */
  public get liveHandleCount(): number {
    return this.#runtime.liveHandleCount;
  }

  /** Bytes of simulated device memory not yet freed. */
  public get allocatedBytes(): number {
    return this.#runtime.allocatedBytes;
  }

  public isAvailable(): Promise<Availability> {
    const reason = this.#unavailableReason;
    return Promise.resolve(
      reason === undefined ? { available: true } : { available: false, reason },
    );
  }

  public devices(): readonly Device[] {
    const reason = this.#unavailableReason;
    if (reason !== undefined) {
      throw new BackendUnavailableError(`Fake backend unavailable: ${reason}`, {
        reasons: { [this.name]: reason },
      });
    }
    this.#devices ??= Object.freeze(
      Array.from(
        { length: this.#deviceCount },
        (_, ordinal) => new FakeDevice(this.#runtime, this.#runtime.open(), ordinal),
      ),
    );
    return this.#devices;
  }

  /**
   * Makes the next native release of any resource of this backend fail: `dispose()`
   * then emits a `GpuResourceWarning` whose `cause` is a `FakeNativeError` with `code`,
   * and the handle is leaked. One-shot.
   *
   * @returns `code`, the native code the failure carries.
   */
  public failNextRelease(code = 'FAKE_RELEASE_FAILED'): string {
    this.#runtime.failNextRelease(code);
    return code;
  }
}
