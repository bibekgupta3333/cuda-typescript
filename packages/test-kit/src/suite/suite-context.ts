import {
  type Backend,
  type Buffer,
  type CopyOptions,
  type Device,
  type Kernel,
  NativeResource,
  type Program,
  type Stream,
} from '@cuda-typescript/core';
import { afterAll, afterEach, beforeAll, it, type TestAPI } from 'vitest';

import { spinU32 } from '../reference/affine-u32.js';
import {
  type BackendSuiteHarness,
  DEFAULT_SPIN_ITERATIONS,
  SUITE_FEATURES,
  type SuiteFeature,
} from './backend-suite-harness.js';
import { SUITE_PROGRAMS } from './suite-programs.js';

/** Start value of the buffer the `spin` kernel works on. */
const SPIN_SEED = 0x1234_5678;

/** Cases of one feature: `it`, or `it.fails` when the backend lists the feature as a gap. */
export interface FeatureCases {
  readonly it: TestAPI;
  /** Appended to the section title, naming the gap's follow-up; empty without a gap. */
  readonly titleSuffix: string;
}

/**
 * State the suite's cases share: the backend under test, its first device, compiled
 * kernels, and the resources each case creates, which are disposed after it.
 */
export class SuiteContext {
  public readonly harness: BackendSuiteHarness;
  /** Iterations of each `spin` launch. */
  public readonly spinIterations: number;
  #backend: Backend | undefined;
  readonly #kernels = new Map<Program, Promise<Kernel>>();
  /** Resources of the running case, disposed after it in reverse order. */
  readonly #scope: Disposable[] = [];
  /** Backends a case created with {@link SuiteContext.freshBackend}; their devices are disposed after it. */
  readonly #freshBackends: Backend[] = [];

  constructor(harness: BackendSuiteHarness) {
    this.harness = harness;
    this.spinIterations = harness.spinIterations ?? DEFAULT_SPIN_ITERATIONS;
  }

  /** The backend under test, shared by the cases. */
  public get backend(): Backend {
    if (this.#backend === undefined) throw new Error('SuiteContext used outside a test');
    return this.#backend;
  }

  /** Device 0 of the backend under test. */
  public get device(): Device {
    return this.backend.device(0);
  }

  /** Registers the hooks that create the backend and clean up after each case. Call in a `describe`. */
  public install(): void {
    beforeAll(() => {
      this.#backend = this.harness.createBackend();
    });
    afterEach(() => {
      this.#endCase();
    });
    afterAll(async () => {
      await this.#endSuite();
    });
  }

  /** Disposes `resource` after the running case (again, if the case already did: dispose is idempotent). */
  public track<T extends Disposable>(resource: T): T {
    this.#scope.push(resource);
    return resource;
  }

  /** A new stream on device 0, disposed after the case. */
  public stream(): Stream {
    return this.track(this.device.createStream());
  }

  /** A new buffer on device 0, disposed after the case. */
  public allocate(bytes: number): Buffer {
    return this.track(this.device.allocate(bytes));
  }

  /** A new buffer holding a copy of `data`, disposed after the case. */
  public async upload(data: ArrayBufferView): Promise<Buffer> {
    const buffer = this.allocate(data.byteLength);
    await buffer.write(data);
    return buffer;
  }

  /** Reads the first `length` `u32` values of `buffer`. */
  public async readU32(buffer: Buffer, length = 1, options: CopyOptions = {}): Promise<number[]> {
    return [...(await buffer.read(new Uint32Array(length), options))];
  }

  /** `program` compiled once for the whole suite. Don't dispose it; use {@link SuiteContext.compile}. */
  public kernel(program: Program): Promise<Kernel> {
    let kernel = this.#kernels.get(program);
    if (kernel === undefined) {
      kernel = this.device.compile(program);
      this.#kernels.set(program, kernel);
    }
    return kernel;
  }

  /** `program` compiled for this case only, disposed after it. */
  public async compile(program: Program): Promise<Kernel> {
    return this.track(await this.device.compile(program));
  }

  /** A new backend from the harness, whose devices are disposed after the case. */
  public freshBackend(): Backend {
    const backend = this.harness.createBackend();
    this.#freshBackends.push(backend);
    return backend;
  }

  /**
   * A buffer holding the spin seed and the compiled `spin` kernel, ready for
   * {@link SuiteContext.launchSpin}. Await it before launching, so compiling doesn't
   * eat into the time the spin keeps the stream busy.
   */
  public async spinSetup(): Promise<{ readonly kernel: Kernel; readonly buffer: Buffer }> {
    const [kernel, buffer] = await Promise.all([
      this.kernel(SUITE_PROGRAMS.spin),
      this.upload(new Uint32Array([SPIN_SEED])),
    ]);
    return { kernel, buffer };
  }

  /** Enqueues one long `spin` launch on `stream`. */
  public launchSpin(
    stream: Stream,
    setup: { readonly kernel: Kernel; readonly buffer: Buffer },
  ): void {
    stream.launch(setup.kernel, { grid: 1, block: 1 }, setup.buffer, {
      type: 'u32',
      value: this.spinIterations,
    });
  }

  /** The value a buffer from {@link SuiteContext.spinSetup} holds after one spin. */
  public spinResult(): number {
    return spinU32(SPIN_SEED, this.spinIterations);
  }

  /** The test function for cases of `feature`: `it.fails` if the backend lists it as a gap. */
  public casesOf(feature: SuiteFeature): FeatureCases {
    const followUp = this.harness.gaps?.[feature];
    if (followUp === undefined) return { it, titleSuffix: '' };
    return {
      it: it.fails as TestAPI,
      titleSuffix: ` [known gap, expected to fail until ${followUp}: ${SUITE_FEATURES[feature]}]`,
    };
  }

  /**
   * The rejection reason of the promise `call` returns. Fails the case if `call` throws
   * synchronously (methods that return a Promise never do) or the promise resolves; a
   * resolved resource is disposed after the case.
   */
  public async rejectionOf(call: () => Promise<unknown>): Promise<unknown> {
    let promise: Promise<unknown>;
    try {
      promise = call();
    } catch (error) {
      throw new Error('expected a rejection, but the call threw synchronously', { cause: error });
    }
    let value: unknown;
    try {
      value = await promise;
    } catch (error) {
      return error;
    }
    if (value instanceof NativeResource) this.track(value);
    throw new Error('expected a rejection, but the promise resolved');
  }

  #endCase(): void {
    this.#scope
      .splice(0)
      .reverse()
      .forEach((resource) => {
        resource[Symbol.dispose]();
      });
    this.#freshBackends.splice(0).forEach((backend) => {
      disposeDevices(backend);
    });
  }

  async #endSuite(): Promise<void> {
    const kernels = await Promise.allSettled(this.#kernels.values());
    kernels.forEach((kernel) => {
      if (kernel.status === 'fulfilled') kernel.value.dispose();
    });
    this.#kernels.clear();
    if (this.#backend !== undefined) disposeDevices(this.#backend);
  }
}

/** Disposes every device of `backend`. */
const disposeDevices = (backend: Backend): void => {
  backend.devices().forEach((device) => {
    device.dispose();
  });
};

/**
 * The error `call` throws. Fails the case if it doesn't throw.
 */
export const thrownBy = (call: () => unknown): unknown => {
  try {
    call();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
};

/** Index of the first byte where `actual` and `expected` differ, or -1 if they are equal. */
export const firstDifference = (actual: ArrayBufferView, expected: ArrayBufferView): number => {
  const a = new Uint8Array(actual.buffer, actual.byteOffset, actual.byteLength);
  const b = new Uint8Array(expected.buffer, expected.byteOffset, expected.byteLength);
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return i;
  }
  return -1;
};
