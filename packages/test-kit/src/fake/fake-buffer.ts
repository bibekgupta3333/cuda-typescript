import { Buffer, type CopyOptions, type Stream } from '@cuda-typescript/core';

import type { FakeHandle } from './fake-handle.js';
import type { FakeRuntime } from './fake-runtime.js';

/** Byte the fake writes over freed memory, so a use after free reads garbage, as on a GPU. */
export const FREED_MEMORY_BYTE = 0xde;

/**
 * Simulated device memory: a `Uint8Array` on the host. Copies are ordered after every
 * launch that uses the buffer and, with `options.stream`, after that stream's work.
 * Created by `FakeDevice.allocate`.
 */
export class FakeBuffer extends Buffer {
  public readonly byteLength: number;
  readonly #runtime: FakeRuntime;
  readonly #handle: FakeHandle;
  readonly #memory: Uint8Array;
  /** Launches that use this buffer and haven't completed. They never reject. */
  readonly #uses = new Set<Promise<void>>();

  constructor(runtime: FakeRuntime, handle: FakeHandle, memory: Uint8Array) {
    super();
    this.#runtime = runtime;
    this.#handle = handle;
    this.#memory = memory;
    this.byteLength = memory.byteLength;
  }

  /**
   * Reserves the buffer's memory for a launch: the memory stays valid, even after
   * `dispose()`, until the launch passed to {@link FakeBuffer.releaseAfter} completes.
   *
   * @throws {@link DisposedError} if the buffer has been disposed.
   */
  public acquire(): DataView {
    this.assertNotDisposed();
    this.#handle.hold();
    return new DataView(this.#memory.buffer, this.#memory.byteOffset, this.#memory.byteLength);
  }

  /** Ends an {@link FakeBuffer.acquire} when `launch` settles, and orders copies after it. */
  public releaseAfter(launch: Promise<void>): void {
    this.#uses.add(launch);
    void launch.finally(() => {
      this.#uses.delete(launch);
      this.#handle.unhold();
    });
  }

  public async write(src: ArrayBufferView, options?: CopyOptions): Promise<void> {
    this.assertNotDisposed();
    const bytes = this.#bytesOf(src, 'src');
    await this.#copy(options, () => {
      this.#memory.set(bytes);
    });
  }

  public async read<T extends ArrayBufferView>(dst: T, options?: CopyOptions): Promise<T> {
    this.assertNotDisposed();
    const bytes = this.#bytesOf(dst, 'dst');
    await this.#copy(options, () => {
      bytes.set(this.#memory.subarray(0, bytes.byteLength));
    });
    return dst;
  }

  protected releaseNative(): void {
    this.#runtime.release(this.#handle, 'Buffer');
  }

  #bytesOf(view: ArrayBufferView, label: string): Uint8Array {
    if (!ArrayBuffer.isView(view)) throw new TypeError(`${label} must be an ArrayBufferView`);
    if (view.byteLength > this.byteLength) {
      throw new RangeError(
        `${label} is ${String(view.byteLength)} bytes, larger than the buffer (${String(this.byteLength)} bytes)`,
      );
    }
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }

  /**
   * Runs `copy` once the prior work is done. The copy is work in flight like a launch:
   * an abort or timeout rejects the wait, but the copy still happens, on memory held
   * valid until then.
   */
  async #copy(options: CopyOptions | undefined, copy: () => void): Promise<void> {
    const prior = this.#priorWork(options?.stream);
    this.#handle.hold();
    const done = prior.then(copy).finally(() => {
      this.#handle.unhold();
    });
    await this.#runtime.wait(done, options);
  }

  #priorWork(stream: Stream | undefined): Promise<unknown> {
    const waits: Promise<unknown>[] = [...this.#uses];
    if (stream !== undefined) waits.push(this.#runtime.idleOf(stream));
    return Promise.all(waits);
  }
}
