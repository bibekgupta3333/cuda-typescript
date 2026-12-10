import { Buffer, type CopyOptions } from '@cuda-typescript/core';

import { toMetalError } from '../errors/native-errors.js';
import { bytesOf, copyInChunks } from '../runtime/host-copy.js';
import type { MetalRuntime } from '../runtime/metal-runtime.js';
import type { RetainedHandle } from '../runtime/retained-handle.js';
import { streamIdle } from '../runtime/stream-registry.js';

/**
 * An `MTLBuffer` in shared storage (unified memory). Copies are `memcpy`s to and from
 * `contents`, done once every launch that uses the buffer has completed. Created by
 * `MetalDevice.allocate`.
 */
export class MetalBuffer extends Buffer {
  public readonly byteLength: number;
  readonly #runtime: MetalRuntime;
  readonly #handle: RetainedHandle;
  /** Outcomes of submitted launches that use this buffer and haven't completed. */
  readonly #uses = new Set<Promise<unknown>>();

  constructor(runtime: MetalRuntime, handle: RetainedHandle, byteLength: number) {
    super();
    this.#runtime = runtime;
    this.#handle = handle;
    this.byteLength = byteLength;
  }

  /**
   * The buffer handle, for the stream that encodes a launch using this buffer.
   *
   * @throws {@link DisposedError} if the buffer has been disposed.
   */
  public bufferHandle(): RetainedHandle {
    this.assertNotDisposed();
    return this.#handle;
  }

  /** Makes copies wait for `outcome`, the completion of a launch that uses this buffer. */
  public trackUse(outcome: Promise<unknown>): void {
    this.#uses.add(outcome);
    void outcome.then(() => this.#uses.delete(outcome));
  }

  public async write(src: ArrayBufferView, options?: CopyOptions): Promise<void> {
    this.assertNotDisposed();
    const bytes = bytesOf(src, 'src');
    this.#checkLength(bytes.byteLength, 'src');
    await this.#awaitPriorWork(options);
    await this.#copy(
      bytes,
      (offset, chunk) => {
        this.#runtime.native.bufferWrite(this.#handle.value, offset, chunk);
      },
      'bufferWrite',
    );
  }

  public async read<T extends ArrayBufferView>(dst: T, options?: CopyOptions): Promise<T> {
    this.assertNotDisposed();
    const bytes = bytesOf(dst, 'dst');
    this.#checkLength(bytes.byteLength, 'dst');
    await this.#awaitPriorWork(options);
    await this.#copy(
      bytes,
      (offset, chunk) => {
        this.#runtime.native.bufferRead(this.#handle.value, offset, chunk);
      },
      'bufferRead',
    );
    return dst;
  }

  protected releaseNative(): void {
    this.#handle.release();
  }

  #checkLength(byteLength: number, label: string): void {
    if (byteLength > this.byteLength) {
      throw new RangeError(
        `${label} is ${String(byteLength)} bytes, larger than the buffer (${String(this.byteLength)} bytes)`,
      );
    }
  }

  /** Waits for launches that use this buffer and, if given, for the stream's work. */
  async #awaitPriorWork(options: CopyOptions | undefined): Promise<void> {
    const waits: Promise<unknown>[] = [...this.#uses];
    if (options?.stream !== undefined) waits.push(streamIdle(options.stream));
    if (waits.length > 0) await this.#runtime.dispatcher.keepAliveWhile(Promise.all(waits));
  }

  async #copy(
    bytes: Uint8Array,
    copyChunk: (offset: number, chunk: Uint8Array) => void,
    api: string,
  ): Promise<void> {
    await copyInChunks(
      bytes.byteLength,
      (offset, length) => {
        try {
          copyChunk(offset, bytes.subarray(offset, offset + length));
        } catch (error) {
          throw toMetalError(error, api);
        }
      },
      // The buffer may be disposed while the copy waits or yields.
      () => {
        this.assertNotDisposed();
      },
    );
  }
}
