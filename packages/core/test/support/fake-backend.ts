// Minimal CPU fakes of the draft contracts, used only by core's own tests. The shared
// fake backend that every backend test uses is WBS 2.7 (packages/test-kit).
import {
  type Availability,
  Backend,
  Buffer,
  Device,
  Kernel,
  type KernelArg,
  type LaunchConfig,
  type LaunchLimits,
  type NormalizedLaunchConfig,
  type Program,
  Stream,
  normalizeLaunchConfig,
  packKernelArgs,
} from '@cuda-typescript/core';

/** Limits of a typical GPU, so launch tests meet realistic bounds. */
export const FAKE_LIMITS: LaunchLimits = Object.freeze({
  maxThreadsPerBlock: 1024,
  maxBlockDim: [1024, 1024, 64] as const,
  maxGridDim: [2 ** 31 - 1, 65535, 65535] as const,
  maxSharedMemoryBytes: 48 * 1024,
});

/** A kernel body run on the CPU: called once per launch with the normalized config. */
export type CpuKernel = (config: NormalizedLaunchConfig, args: readonly KernelArg[]) => void;

export class FakeBuffer extends Buffer {
  public readonly byteLength: number;
  public readonly bytes: Uint8Array;
  public releases = 0;

  constructor(byteLength: number) {
    super();
    this.byteLength = byteLength;
    this.bytes = new Uint8Array(byteLength);
  }

  public async write(src: ArrayBufferView): Promise<void> {
    await Promise.resolve();
    this.assertNotDisposed();
    this.bytes.set(this.#view(src));
  }

  public async read<T extends ArrayBufferView>(dst: T): Promise<T> {
    await Promise.resolve();
    this.assertNotDisposed();
    this.#view(dst).set(this.bytes.subarray(0, dst.byteLength));
    return dst;
  }

  protected releaseNative(): void {
    this.releases += 1;
  }

  #view(view: ArrayBufferView): Uint8Array {
    if (view.byteLength > this.byteLength) {
      throw new RangeError(`${String(view.byteLength)} bytes exceed the buffer`);
    }
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
}

export class FakeKernel extends Kernel {
  public readonly entryPoint: string;
  public readonly body: CpuKernel;

  constructor(entryPoint: string, body: CpuKernel) {
    super();
    this.entryPoint = entryPoint;
    this.body = body;
  }

  protected releaseNative(): void {
    // Nothing native to release.
  }
}

export class FakeStream extends Stream {
  readonly #pending: (() => void)[] = [];

  public launch(kernel: Kernel, config: LaunchConfig, ...args: KernelArg[]): void {
    this.assertNotDisposed();
    if (!(kernel instanceof FakeKernel)) throw new TypeError('not a fake kernel');
    // Validate like a real backend: launch limits, then arguments (the fake keeps the originals).
    const normalized = normalizeLaunchConfig(config, FAKE_LIMITS);
    packKernelArgs(args);
    this.#pending.push(() => {
      kernel.body(normalized, args);
    });
  }

  public async synchronize(): Promise<void> {
    await Promise.resolve();
    this.assertNotDisposed();
    this.#pending.splice(0).forEach((work) => {
      work();
    });
  }

  protected releaseNative(): void {
    this.#pending.length = 0;
  }
}

export class FakeDevice extends Device {
  readonly #kernels: ReadonlyMap<string, CpuKernel>;

  constructor(kernels: ReadonlyMap<string, CpuKernel> = new Map()) {
    super();
    this.#kernels = kernels;
  }

  public createStream(): Stream {
    this.assertNotDisposed();
    return new FakeStream();
  }

  public allocate(bytes: number): Buffer {
    this.assertNotDisposed();
    if (!Number.isSafeInteger(bytes) || bytes < 1) throw new RangeError('bad size');
    return new FakeBuffer(bytes);
  }

  public async compile(program: Program): Promise<Kernel> {
    await Promise.resolve();
    this.assertNotDisposed();
    // The fake "compiles" MSL by looking up a CPU body for the entry point.
    program.sourceFor('msl');
    const body = this.#kernels.get(program.entryPoint);
    if (body === undefined) throw new Error(`no CPU body for ${program.entryPoint}`);
    return new FakeKernel(program.entryPoint, body);
  }

  protected releaseNative(): void {
    // Nothing native to release.
  }
}

export class FakeBackend extends Backend {
  public readonly name = 'metal';
  public readonly kernelLanguage = 'msl';
  readonly #devices: readonly Device[];

  constructor(devices: readonly Device[]) {
    super();
    this.#devices = devices;
  }

  public isAvailable(): Promise<Availability> {
    return Promise.resolve(
      this.#devices.length > 0 ? { available: true } : { available: false, reason: 'no devices' },
    );
  }

  public devices(): readonly Device[] {
    return this.#devices;
  }
}
