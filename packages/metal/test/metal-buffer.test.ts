import { afterEach, describe, expect, it, vi } from 'vitest';

import { DisposedError, GpuResourceWarning, Stream } from '@cuda-typescript/core';

import { MetalError, NATIVE_ERROR_CODES } from '../src/index.js';
import { COPY_CHUNK_BYTES } from '../src/runtime/host-copy.js';
import { FAULT_CODES, injectedError } from './support/fake-metal-native.js';
import { fakeBackend, flush, VECTOR_ADD } from './support/setup.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MetalBuffer', () => {
  it('round-trips data through write and read, honoring view offsets', async () => {
    using context = fakeBackend();
    using buffer = context.device.allocate(16);
    await buffer.write(new Float32Array([1, 2, 3, 4]));
    const window = new Float32Array(6).subarray(1, 5);
    await expect(buffer.read(window)).resolves.toBe(window);
    expect([...window]).toEqual([1, 2, 3, 4]);
  });

  it('copies more than 1 MiB in chunks', async () => {
    using context = fakeBackend();
    using buffer = context.device.allocate(2 * COPY_CHUNK_BYTES + 8);
    const src = new Uint8Array(buffer.byteLength).map((_, i) => i % 251);
    await buffer.write(src);
    const dst = await buffer.read(new Uint8Array(buffer.byteLength));
    expect(dst).toEqual(src);
    expect(context.native.faults.callCount('bufferWrite')).toBe(3);
    expect(context.native.faults.callCount('bufferRead')).toBe(3);
  });

  it('rejects, never throws, for argument errors and after dispose', async () => {
    using context = fakeBackend();
    const buffer = context.device.allocate(4);
    const tooBig = buffer.write(new Uint8Array(5));
    await expect(tooBig).rejects.toBeInstanceOf(RangeError);
    await expect(buffer.read(new Uint8Array(5))).rejects.toBeInstanceOf(RangeError);
    await expect(buffer.write('nope' as unknown as Uint8Array)).rejects.toBeInstanceOf(TypeError);
    buffer.dispose();
    await expect(buffer.write(new Uint8Array(1))).rejects.toBeInstanceOf(DisposedError);
    await expect(buffer.read(new Uint8Array(1))).rejects.toBeInstanceOf(DisposedError);
  });

  it('stops a chunked copy when disposed meanwhile', async () => {
    using context = fakeBackend();
    const buffer = context.device.allocate(3 * COPY_CHUNK_BYTES);
    const pending = buffer.write(new Uint8Array(buffer.byteLength));
    await Promise.resolve();
    buffer.dispose();
    await expect(pending).rejects.toBeInstanceOf(DisposedError);
    expect(context.native.faults.callCount('bufferWrite')).toBe(1);
  });

  it('waits for launches that use the buffer before copying', async () => {
    using context = fakeBackend();
    const { device, native } = context;
    using kernel = await device.compile(VECTOR_ADD);
    using stream = device.createStream();
    using buffer = device.allocate(4);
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
    await expect(stream.synchronize()).rejects.toBeInstanceOf(MetalError);
  });

  it('orders a copy after the work of the given stream', async () => {
    using context = fakeBackend();
    const { device, native } = context;
    using kernel = await device.compile(VECTOR_ADD);
    using stream = device.createStream();
    using other = device.allocate(4);
    using buffer = device.allocate(4);
    stream.launch(kernel, { grid: 1, block: 1 }, other);
    let done = false;
    const write = buffer.write(new Uint8Array(4), { stream }).then(() => {
      done = true;
    });
    await flush();
    expect(done).toBe(false);
    native.complete();
    await write;
    using foreign = new (class extends Stream {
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

  it('releases its handle once', () => {
    using context = fakeBackend();
    const buffer = context.device.allocate(4);
    buffer.dispose();
    buffer.dispose();
    expect(context.native.released).toHaveLength(1);
  });
});

// WBS 10.5a: every native failure MetalBuffer handles.
describe('MetalBuffer native failures', () => {
  it.each(
    FAULT_CODES.flatMap((code) => [
      ['bufferWrite', 'MTLBuffer.contents (write)', code] as const,
      ['bufferRead', 'MTLBuffer.contents (read)', code] as const,
    ]),
  )('turns a failed %s (%s, %s) into MetalError', async (method, api, code) => {
    using context = fakeBackend();
    using buffer = context.device.allocate(4);
    const injected = injectedError(api, code);
    context.native.failNext(method, injected);
    const copy =
      method === 'bufferWrite'
        ? buffer.write(new Uint8Array(4))
        : buffer.read(new Uint8Array(4)).then(() => undefined);
    const error: unknown = await copy.catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({ api, code, cause: injected });
    context.native.faults.assertAllFired();
    // The buffer is still usable.
    await expect(buffer.write(new Uint8Array([1, 2, 3, 4]))).resolves.toBeUndefined();
  });

  it('stops a chunked copy at the chunk that fails', async () => {
    using context = fakeBackend();
    using buffer = context.device.allocate(3 * COPY_CHUNK_BYTES);
    const injected = injectedError('MTLBuffer.contents (write)', NATIVE_ERROR_CODES.outOfRange);
    context.native.faults.fail('bufferWrite', { error: injected }, { skip: 1 });
    await expect(buffer.write(new Uint8Array(buffer.byteLength))).rejects.toMatchObject({
      cause: injected,
    });
    expect(context.native.faults.callCount('bufferWrite')).toBe(2);
  });

  it.each(FAULT_CODES)(
    'rejects a copy with MetalError when the keep-alive ref fails (%s)',
    async (code) => {
      using context = fakeBackend();
      const { device, native } = context;
      using kernel = await device.compile(VECTOR_ADD);
      using stream = device.createStream();
      using buffer = device.allocate(4);
      stream.launch(kernel, { grid: 1, block: 1 }, buffer);
      const injected = injectedError('setKeepAlive', code);
      native.failNext('setKeepAlive', injected);
      const error: unknown = await buffer
        .read(new Uint8Array(4))
        .catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(MetalError);
      expect(error).toMatchObject({ api: 'setKeepAlive', code, cause: injected });
      expect(native.calls).not.toContain('bufferRead');
      // The wait count was not left raised: the next wait refs again.
      native.complete();
      await expect(buffer.read(new Uint8Array(4))).resolves.toBeInstanceOf(Uint8Array);
      expect(native.keepAliveCalls).toEqual([true, false]);
      await stream.synchronize();
    },
  );

  it('warns, and keeps the copy result, when the keep-alive unref fails', async () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    using context = fakeBackend();
    const { device, native } = context;
    using kernel = await device.compile(VECTOR_ADD);
    using stream = device.createStream();
    using buffer = device.allocate(4);
    stream.launch(kernel, { grid: 1, block: 1 }, buffer);
    const read = buffer.read(new Uint8Array(4));
    await flush();
    const injected = injectedError('setKeepAlive', NATIVE_ERROR_CODES.notInitialized);
    native.failNext('setKeepAlive', injected);
    native.complete();
    await expect(read).resolves.toBeInstanceOf(Uint8Array);
    const [warning] = warn.mock.calls[0] ?? [];
    expect(warning).toBeInstanceOf(MetalError);
    expect(warning).toMatchObject({ api: 'setKeepAlive', cause: injected });
    native.faults.assertAllFired();
  });

  it.each(FAULT_CODES)('warns when its handle fails to release (%s)', (code) => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    using context = fakeBackend();
    const buffer = context.device.allocate(4);
    const injected = injectedError('release', code);
    context.native.failNext('release', injected);
    expect(() => {
      buffer.dispose();
    }).not.toThrow();
    const [warning] = warn.mock.calls[0] ?? [];
    expect(warning).toBeInstanceOf(GpuResourceWarning);
    expect(warning).toMatchObject({
      code: 'GPU_RESOURCE_RELEASE_FAILED',
      resource: 'Buffer',
      cause: injected,
    });
    // Never retried: a leak is preferred to a double free.
    buffer.dispose();
    expect(context.native.faults.callCount('release')).toBe(1);
  });
});
