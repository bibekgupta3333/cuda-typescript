import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  Buffer,
  CompileError,
  DisposedError,
  GpuResourceWarning,
  Kernel,
  Program,
  Stream,
  UnsupportedKernelLanguageError,
} from '@cuda-typescript/core';

import { MetalError, NATIVE_ERROR_CODES } from '../src/index.js';
import { FAULT_CODES, injectedError, nativeError } from './support/fake-metal-native.js';
import { fakeBackend, VECTOR_ADD } from './support/setup.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const thrownBy = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('MetalDevice', () => {
  it('allocates shared buffers of the requested size', () => {
    using context = fakeBackend();
    using buffer = context.device.allocate(16);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.byteLength).toBe(16);
    expect(context.native.calls).toContain('newBuffer');
  });

  it.each([0, -1, 1.5, Number.NaN, 2 ** 53])('rejects allocate(%s) with RangeError', (bytes) => {
    using context = fakeBackend();
    expect(() => context.device.allocate(bytes)).toThrow(RangeError);
    expect(context.native.calls).not.toContain('newBuffer');
  });

  it('creates streams', () => {
    using context = fakeBackend();
    using stream = context.device.createStream();
    expect(stream).toBeInstanceOf(Stream);
  });

  it('compiles the MSL source of a program into a kernel', async () => {
    using context = fakeBackend();
    using kernel = await context.device.compile(VECTOR_ADD);
    expect(kernel).toBeInstanceOf(Kernel);
    expect(kernel.entryPoint).toBe('vectorAdd');
    expect(context.native.compileSource).toBe(VECTOR_ADD.sourceFor('msl'));
  });

  it('rejects, never throws, for a program without MSL source', async () => {
    using context = fakeBackend();
    const cudaOnly = new Program(
      { cuda: 'extern "C" __global__ void k() {}' },
      { entryPoint: 'k' },
    );
    const pending = context.device.compile(cudaOnly);
    await expect(pending).rejects.toBeInstanceOf(UnsupportedKernelLanguageError);
  });

  it('refuses work after dispose, which is idempotent', async () => {
    using context = fakeBackend();
    const { device, native } = context;
    device.dispose();
    device.dispose();
    expect(native.released).toHaveLength(1);
    expect(() => device.allocate(4)).toThrow(DisposedError);
    expect(() => device.createStream()).toThrow(DisposedError);
    await expect(device.compile(VECTOR_ADD)).rejects.toBeInstanceOf(DisposedError);
  });

  it('releases the pipeline and rejects if disposed while compiling', async () => {
    using context = fakeBackend();
    const pending = context.device.compile(VECTOR_ADD);
    context.device.dispose();
    await expect(pending).rejects.toBeInstanceOf(DisposedError);
    expect(context.native.liveHandleCount()).toBe(0);
  });
});

// WBS 10.5a: every native failure MetalDevice handles, with every injectable code. Each
// failure keeps the code, domain and API, chains the native error, and creates nothing.
describe('MetalDevice native failures', () => {
  it.each(FAULT_CODES)('turns a failed allocation (%s) into MetalError', (code) => {
    using context = fakeBackend();
    const injected = injectedError('newBufferWithLength:options:', code);
    context.native.failNext('newBuffer', injected);
    const live = context.native.liveHandleCount();
    const error = thrownBy(() => context.device.allocate(8));
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({
      api: 'newBufferWithLength:options:',
      code,
      domain: (injected as { domain?: string }).domain,
      cause: injected,
    });
    expect(context.native.liveHandleCount()).toBe(live);
    context.native.faults.assertAllFired();
  });

  it.each(FAULT_CODES)('turns a failed queue creation (%s) into MetalError', (code) => {
    using context = fakeBackend();
    const injected = injectedError('newCommandQueueWithMaxCommandBufferCount:', code);
    context.native.failNext('newCommandQueue', injected);
    const live = context.native.liveHandleCount();
    const error = thrownBy(() => context.device.createStream());
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({ code, cause: injected });
    expect(context.native.liveHandleCount()).toBe(live);
    // The device still works.
    using stream = context.device.createStream();
    expect(stream).toBeInstanceOf(Stream);
  });

  it.each(FAULT_CODES)(
    'rejects compile with MetalError when the device limits fail (%s), then retries',
    async (code) => {
      using context = fakeBackend();
      const injected = injectedError('MTLDevice.maxThreadsPerThreadgroup', code);
      context.native.failNext('deviceLimits', injected);
      const error: unknown = await context.device
        .compile(VECTOR_ADD)
        .catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(MetalError);
      expect(error).toMatchObject({ code, cause: injected });
      expect(context.native.calls).not.toContain('compilePipeline');
      // The failed read was not cached.
      using kernel = await context.device.compile(VECTOR_ADD);
      expect(kernel).toBeInstanceOf(Kernel);
      expect(context.native.faults.callCount('deviceLimits')).toBe(2);
    },
  );

  it.each(FAULT_CODES)(
    'rejects a failed compile (%s) with CompileError carrying the log, code and domain',
    async (code) => {
      using context = fakeBackend();
      const injected = injectedError('newLibraryWithSource:options:error:', code);
      context.native.failNext('compilePipeline', injected);
      const live = context.native.liveHandleCount();
      const error: unknown = await context.device
        .compile(VECTOR_ADD)
        .catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(CompileError);
      expect(error).toMatchObject({
        code,
        api: 'newLibraryWithSource:options:error:',
        log: expect.stringContaining('injected fault') as string,
        message: expect.stringContaining('"vectorAdd"') as string,
        cause: injected,
      });
      expect(context.native.liveHandleCount()).toBe(live);
    },
  );

  it('rejects, not throws, when compilePipeline throws synchronously (bad argument)', async () => {
    using context = fakeBackend();
    const injected = nativeError({
      api: 'compilePipeline',
      code: NATIVE_ERROR_CODES.invalidHandle,
      message: 'no live device with handle 1',
    });
    context.native.faults.fail('compilePipeline', { error: injected, settle: 'throw' });
    const pending = context.device.compile(VECTOR_ADD);
    const error: unknown = await pending.catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(CompileError);
    expect(error).toMatchObject({ code: NATIVE_ERROR_CODES.invalidHandle, cause: injected });
    context.native.faults.assertAllFired();
  });

  it('warns, and still rejects with DisposedError, when the pipeline of a disposed device fails to release', async () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    using context = fakeBackend();
    const pending = context.device.compile(VECTOR_ADD);
    context.device.dispose();
    const injected = injectedError('release', NATIVE_ERROR_CODES.invalidHandle);
    context.native.failNext('release', injected);
    await expect(pending).rejects.toBeInstanceOf(DisposedError);
    const [warning] = warn.mock.calls[0] ?? [];
    expect(warning).toBeInstanceOf(GpuResourceWarning);
    expect(warning).toMatchObject({ resource: 'Kernel', cause: injected });
    // The pipeline is leaked, never released twice.
    expect(context.native.liveHandleCount()).toBe(1);
  });

  it('warns when the device handle fails to release', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    using context = fakeBackend();
    const injected = injectedError('release', NATIVE_ERROR_CODES.invalidHandle);
    context.native.failNext('release', injected);
    expect(() => {
      context.device.dispose();
    }).not.toThrow();
    const [warning] = warn.mock.calls[0] ?? [];
    expect(warning).toMatchObject({
      code: 'GPU_RESOURCE_RELEASE_FAILED',
      resource: 'Device',
      cause: injected,
    });
    expect(context.native.faults.callCount('release')).toBe(1);
  });
});
