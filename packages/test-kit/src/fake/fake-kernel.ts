import { Kernel } from '@cuda-typescript/core';

import type { BuiltinKernel } from './builtin-kernels.js';
import type { FakeHandle } from './fake-handle.js';
import type { FakeRuntime } from './fake-runtime.js';

/** A compiled built-in kernel. Created by `FakeDevice.compile`. */
export class FakeKernel extends Kernel {
  public readonly entryPoint: string;
  readonly #runtime: FakeRuntime;
  readonly #handle: FakeHandle;
  readonly #builtin: BuiltinKernel;

  constructor(
    runtime: FakeRuntime,
    handle: FakeHandle,
    entryPoint: string,
    builtin: BuiltinKernel,
  ) {
    super();
    this.#runtime = runtime;
    this.#handle = handle;
    this.entryPoint = entryPoint;
    this.#builtin = builtin;
  }

  /**
   * The CPU function this kernel runs, for the stream that launches it.
   *
   * @throws {@link DisposedError} if the kernel has been disposed.
   */
  public builtin(): BuiltinKernel {
    this.assertNotDisposed();
    return this.#builtin;
  }

  protected releaseNative(): void {
    this.#runtime.release(this.#handle, 'Kernel');
  }
}
