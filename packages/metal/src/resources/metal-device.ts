import {
  type Buffer,
  CompileError,
  Device,
  type Kernel,
  type Program,
  type Stream,
} from '@cuda-typescript/core';

import { nativeErrorDetails, toMetalError } from '../errors/native-errors.js';
import { launchLimitsOf } from '../launch/launch-limits.js';
import type { DeviceLimits } from '../native/metal-native-api.js';
import { MAX_COMMAND_BUFFERS_IN_FLIGHT, type MetalRuntime } from '../runtime/metal-runtime.js';
import type { RetainedHandle } from '../runtime/retained-handle.js';
import { MetalBuffer } from './metal-buffer.js';
import { MetalKernel } from './metal-kernel.js';
import { MetalStream } from './metal-stream.js';

/**
 * An `MTLDevice`. Created by `MetalBackend.devices()`.
 *
 * Resources created from it retain the Metal device themselves, so disposing the
 * device first doesn't invalidate them.
 */
export class MetalDevice extends Device {
  /** `MTLDevice.name`, for example `Apple M4 Pro`. Replaced by `info` in WBS 2.1. */
  public readonly name: string;
  readonly #runtime: MetalRuntime;
  readonly #handle: RetainedHandle;
  #limits: DeviceLimits | undefined;

  constructor(runtime: MetalRuntime, handle: RetainedHandle, name: string) {
    super();
    this.#runtime = runtime;
    this.#handle = handle;
    this.name = name;
  }

  public createStream(): Stream {
    this.assertNotDisposed();
    const queue = this.#call('newCommandQueueWithMaxCommandBufferCount:', () =>
      this.#runtime.native.newCommandQueue(this.#handle.value, MAX_COMMAND_BUFFERS_IN_FLIGHT),
    );
    return new MetalStream(
      this.#runtime,
      this.#runtime.retain(queue, 'Stream'),
      MAX_COMMAND_BUFFERS_IN_FLIGHT,
    );
  }

  public allocate(bytes: number): Buffer {
    this.assertNotDisposed();
    if (!Number.isSafeInteger(bytes) || bytes < 1) {
      throw new RangeError(`bytes must be a positive integer, got ${String(bytes)}`);
    }
    const buffer = this.#call('newBufferWithLength:options:', () =>
      this.#runtime.native.newBuffer(this.#handle.value, bytes),
    );
    return new MetalBuffer(this.#runtime, this.#runtime.retain(buffer, 'Buffer'), bytes);
  }

  // WaitOptions (signal, timeoutMs) are honored from WBS 2.9.
  public async compile(program: Program): Promise<Kernel> {
    this.assertNotDisposed();
    const source = program.sourceFor('msl');
    const { entryPoint } = program;
    this.#limits ??= this.#call('MTLDevice.maxThreadsPerThreadgroup', () =>
      this.#runtime.native.deviceLimits(this.#handle.value),
    );
    const deviceLimits = this.#limits;
    let compiled;
    try {
      compiled = await this.#runtime.native.compilePipeline(this.#handle.value, source, entryPoint);
    } catch (error) {
      const { message, options } = nativeErrorDetails(error, 'compilePipeline');
      throw new CompileError(`Compiling MSL entry point "${entryPoint}" failed: ${message}`, {
        ...options,
        log: message,
      });
    }
    const kernel = new MetalKernel(
      this.#runtime.retain(compiled.handle, 'Kernel'),
      entryPoint,
      launchLimitsOf(deviceLimits, compiled),
    );
    if (this.disposed) {
      // Disposed while compiling: release the pipeline (dispose() reports a failure as
      // a warning) and reject, rather than hand out a kernel of a disposed device.
      kernel.dispose();
      this.assertNotDisposed();
    }
    return kernel;
  }

  protected releaseNative(): void {
    this.#handle.release();
  }

  #call<T>(api: string, call: () => T): T {
    try {
      return call();
    } catch (error) {
      throw toMetalError(error, api);
    }
  }
}
