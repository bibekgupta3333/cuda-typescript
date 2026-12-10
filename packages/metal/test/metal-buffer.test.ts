import { afterEach, describe, expect, it, vi } from 'vitest';

import { DisposedError, GpuResourceWarning, Stream } from '@cuda-typescript/core';

import { MetalError, NATIVE_ERROR_CODES } from '../src/index.js';
import { COPY_CHUNK_BYTES } from '../src/runtime/host-copy.js';
import { nativeError } from './support/fake-metal-native.js';
import { fakeBackend, flush, VECTOR_ADD } from './support/setup.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MetalBuffer', () => {
  it('round-trips data through write and read, honoring view offsets', async () => {
    const { device } = fakeBackend();
    const buffer = device.allocate(16);
    await buffer.write(new Float32Array([1, 2, 3, 4]));
    const window = new Float32Array(6).subarray(1, 5);
    await expect(buffer.read(window)).resolves.toBe(window);
    expect([...window]).toEqual([1, 2, 3, 4]);
  });

  it('copies more than 1 MiB in chunks', async () => {
    const { device, native } = fakeBackend();
    const buffer = device.allocate(2 * COPY_CHUNK_BYTES + 8);
    const src = new Uint8Array(buffer.byteLength).map((_, i) => i % 251);
    await buffer.write(src);
    const dst = await buffer.read(new Uint8Array(buffer.byteLength));
    expect(dst).toEqual(src);
    expect(native.calls.filter((call) => call === 'bufferWrite')).toHaveLength(3);
    expect(native.calls.filter((call) => call === 'bufferRead')).toHaveLength(3);
  });

  it('rejects, never throws, for argument errors and after dispose', async () => {
    const { device } = fakeBackend();
    const buffer = device.allocate(4);
    const tooBig = buffer.write(new Uint8Array(5));
    await expect(tooBig).rejects.toBeInstanceOf(RangeError);
    await expect(buffer.read(new Uint8Array(5))).rejects.toBeInstanceOf(RangeError);
    await expect(buffer.write('nope' as unknown as Uint8Array)).rejects.toBeInstanceOf(TypeError);
    buffer.dispose();
    await expect(buffer.write(new Uint8Array(1))).rejects.toBeInstanceOf(DisposedError);
    await expect(buffer.read(new Uint8Array(1))).rejects.toBeInstanceOf(DisposedError);
  });

  it('stops a chunked copy when disposed meanwhile', async () => {
    const { device, native } = fakeBackend();
    const buffer = device.allocate(3 * COPY_CHUNK_BYTES);
    const pending = buffer.write(new Uint8Array(buffer.byteLength));
    await Promise.resolve();
    buffer.dispose();
    await expect(pending).rejects.toBeInstanceOf(DisposedError);
    expect(native.calls.filter((call) => call === 'bufferWrite')).toHaveLength(1);
  });

  it('turns a native copy failure into a MetalError', async () => {
    const { device, native } = fakeBackend();
    const buffer = device.allocate(4);
    native.failNext(
      'bufferRead',
      nativeError({
        api: 'MTLBuffer.contents (read)',
        code: NATIVE_ERROR_CODES.outOfRange,
        message: 'range',
      }),
    );
    const error: unknown = await buffer.read(new Uint8Array(4)).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({
      code: NATIVE_ERROR_CODES.outOfRange,
      api: 'MTLBuffer.contents (read)',
    });
  });

  it('waits for launches that use the buffer before copying', async () => {
    const { device, native } = fakeBackend();
    const kernel = await device.compile(VECTOR_ADD);
    const stream = device.createStream();
    const buffer = device.allocate(4);
    stream.launch(kernel, { grid: 1, block: 1 }, buffer);
    let done = false;
    const read = buffer.read(new Uint8Array(4)).then(() => {
      done = true;
    });
    await flush();
    expect(done).toBe(false);
    expect(native.calls).not.toContain('bufferRead');
    expect(native.keepAliveCalls).toEqual([true]);
    native.complete();
    await read;
    expect(native.keepAliveCalls).toEqual([true, false]);
    // A failed launch doesn't fail the copy; synchronize() reports it.
    stream.launch(kernel, { grid: 1, block: 1 }, buffer);
    native.complete({ status: 5, errorCode: 1, errorDomain: 'MTLCommandBufferErrorDomain' });
    await expect(buffer.write(new Uint8Array(4))).resolves.toBeUndefined();
  });

  it('orders a copy after the work of the given stream', async () => {
    const { device, native } = fakeBackend();
    const kernel = await device.compile(VECTOR_ADD);
    const stream = device.createStream();
    const other = device.allocate(4);
    const buffer = device.allocate(4);
    stream.launch(kernel, { grid: 1, block: 1 }, other);
    let done = false;
    const write = buffer.write(new Uint8Array(4), { stream }).then(() => {
      done = true;
    });
    await flush();
    expect(done).toBe(false);
    native.complete();
    await write;
    const foreign = new (class extends Stream {
      public launch(): void {
        // Never called: only used as a foreign stream.
      }
      public synchronize(): Promise<void> {
        return Promise.resolve();
      }
      protected releaseNative(): void {
        // A test double owns no native handle.
      }
    })();
    await expect(buffer.write(new Uint8Array(4), { stream: foreign })).rejects.toBeInstanceOf(
      TypeError,
    );
  });

  it('releases its handle once; a failed release is a warning', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const { device, native } = fakeBackend();
    const buffer = device.allocate(4);
    buffer.dispose();
    buffer.dispose();
    expect(native.released).toHaveLength(1);
    const failing = device.allocate(4);
    const cause = nativeError({
      api: 'release',
      code: NATIVE_ERROR_CODES.invalidHandle,
      message: 'x',
    });
    native.failNext('release', cause);
    expect(() => {
      failing.dispose();
    }).not.toThrow();
    const [warning] = warn.mock.calls[0] ?? [];
    expect(warning).toBeInstanceOf(GpuResourceWarning);
    expect(warning).toMatchObject({
      code: 'GPU_RESOURCE_RELEASE_FAILED',
      resource: 'Buffer',
      cause,
    });
  });
});
