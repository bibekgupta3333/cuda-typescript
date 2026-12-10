import { setImmediate as nextTurn } from 'node:timers/promises';

import {
  type Buffer,
  CompileError,
  Device,
  type Kernel,
  type Program,
  type Stream,
  type WaitOptions,
} from '@cuda-typescript/core';

import { BUILTIN_KERNELS } from './builtin-kernels.js';
import { FakeBuffer, FREED_MEMORY_BYTE } from './fake-buffer.js';
import type { FakeHandle } from './fake-handle.js';
import { FakeKernel } from './fake-kernel.js';
import type { FakeRuntime } from './fake-runtime.js';
import { FakeStream } from './fake-stream.js';

/**
 * A simulated GPU. It "compiles" a program by looking its entry point up among the
 * built-in kernels, so only the shared suite's kernels run. Created by
 * `FakeBackend.devices()`.
 *
 * Resources created from it hold their own handles, so disposing the device first
 * doesn't invalidate them (as on Metal).
 */
export class FakeDevice extends Device {
  /** The device's position in `FakeBackend.devices()`. */
  public readonly ordinal: number;
  readonly #runtime: FakeRuntime;
  readonly #handle: FakeHandle;

  constructor(runtime: FakeRuntime, handle: FakeHandle, ordinal: number) {
    super();
    this.#runtime = runtime;
    this.#handle = handle;
    this.ordinal = ordinal;
  }

  public createStream(): Stream {
    this.assertNotDisposed();
    return new FakeStream(this.#runtime, this.#runtime.open());
  }

  public allocate(bytes: number): Buffer {
    this.assertNotDisposed();
    if (!Number.isSafeInteger(bytes) || bytes < 1) {
      throw new RangeError(`bytes must be a positive integer, got ${String(bytes)}`);
    }
    // Reserve the simulated memory first: a failed allocation creates nothing.
    const memory: { bytes?: Uint8Array } = {};
    const handle = this.#runtime.open(bytes, () => memory.bytes?.fill(FREED_MEMORY_BYTE));
    memory.bytes = new Uint8Array(bytes);
    return new FakeBuffer(this.#runtime, handle, memory.bytes);
  }

  public async compile(program: Program, options?: WaitOptions): Promise<Kernel> {
    this.assertNotDisposed();
    const source = program.sourceFor(this.#runtime.settings.kernelLanguage);
    const compiling = nextTurn().then(() => this.#build(source, program.entryPoint));
    let kernel: Kernel;
    try {
      kernel = await this.#runtime.wait(compiling, options);
    } catch (error) {
      // The caller stopped waiting, but the compile finishes: release what it produces.
      compiling.then(
        (abandoned) => {
          abandoned.dispose();
        },
        () => undefined,
      );
      throw error;
    }
    if (this.disposed) {
      // Disposed while compiling: don't hand out a kernel of a disposed device.
      kernel.dispose();
      this.assertNotDisposed();
    }
    return kernel;
  }

  protected releaseNative(): void {
    this.#runtime.release(this.#handle, 'Device');
  }

  /** @throws CompileError if the entry point is not in the source or not a built-in kernel. */
  #build(source: string, entryPoint: string): Kernel {
    const declared = source.includes(entryPoint);
    const builtin = declared ? BUILTIN_KERNELS.get(entryPoint) : undefined;
    if (builtin === undefined) {
      const problem = declared
        ? `"${entryPoint}" is not a built-in kernel of the fake backend ` +
          `(it runs: ${[...BUILTIN_KERNELS.keys()].join(', ')})`
        : `no kernel named "${entryPoint}" in the source`;
      const log = `fake-compiler: error: ${problem}`;
      throw new CompileError(`Compiling entry point "${entryPoint}" failed: ${log}`, {
        code: 'FAKE_COMPILE_FAILED',
        api: 'compile',
        log,
      });
    }
    return new FakeKernel(this.#runtime, this.#runtime.open(), entryPoint, builtin);
  }
}
