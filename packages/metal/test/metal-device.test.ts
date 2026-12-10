import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  Buffer,
  CompileError,
  DisposedError,
  Kernel,
  Program,
  Stream,
  UnsupportedKernelLanguageError,
} from '@cuda-typescript/core';

import { MetalError, NATIVE_ERROR_CODES } from '../src/index.js';
import { nativeError } from './support/fake-metal-native.js';
import { fakeBackend, VECTOR_ADD } from './support/setup.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MetalDevice', () => {
  it('allocates shared buffers of the requested size', () => {
    const { device, native } = fakeBackend();
    const buffer = device.allocate(16);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.byteLength).toBe(16);
    expect(native.calls).toContain('newBuffer');
  });

  it.each([0, -1, 1.5, Number.NaN, 2 ** 53])('rejects allocate(%s) with RangeError', (bytes) => {
    const { device } = fakeBackend();
    expect(() => device.allocate(bytes)).toThrow(RangeError);
  });

  it('turns a failed allocation into a MetalError with the native code', () => {
    const { device, native } = fakeBackend();
    const cause = nativeError({
      api: 'newBufferWithLength:options:',
      code: NATIVE_ERROR_CODES.nilResult,
      message: 'returned nil (out of memory?)',
    });
    native.failNext('newBuffer', cause);
    const error = (() => {
      try {
        device.allocate(8);
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({
      api: 'newBufferWithLength:options:',
      code: NATIVE_ERROR_CODES.nilResult,
      cause,
    });
  });

  it('creates streams, and reports a failed queue creation', () => {
    const { device, native } = fakeBackend();
    expect(device.createStream()).toBeInstanceOf(Stream);
    native.failNext(
      'newCommandQueue',
      nativeError({
        api: 'newCommandQueueWithMaxCommandBufferCount:',
        code: 'ERR_METAL_NIL_RESULT',
        message: 'nil',
      }),
    );
    expect(() => device.createStream()).toThrow(MetalError);
  });

  it('compiles the MSL source of a program into a kernel', async () => {
    const { device, native } = fakeBackend();
    const kernel = await device.compile(VECTOR_ADD);
    expect(kernel).toBeInstanceOf(Kernel);
    expect(kernel.entryPoint).toBe('vectorAdd');
    expect(native.compileSource).toBe(VECTOR_ADD.sourceFor('msl'));
  });

  it('rejects a compile failure with CompileError carrying the log, code and domain', async () => {
    const { device, native } = fakeBackend();
    const cause = nativeError({
      api: 'newLibraryWithSource:options:error:',
      code: 3,
      domain: 'MTLLibraryErrorDomain',
      message: 'program_source:1:1: error: unknown type name',
    });
    native.failNext('compilePipeline', cause);
    const error: unknown = await device.compile(VECTOR_ADD).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(CompileError);
    expect(error).toMatchObject({
      code: 3,
      api: 'newLibraryWithSource:options:error:',
      log: expect.stringContaining('unknown type name') as string,
      message: expect.stringContaining('"vectorAdd"') as string,
      cause,
    });
  });

  it('rejects, never throws, for a program without MSL source', async () => {
    const { device } = fakeBackend();
    const cudaOnly = new Program(
      { cuda: 'extern "C" __global__ void k() {}' },
      { entryPoint: 'k' },
    );
    const pending = device.compile(cudaOnly);
    await expect(pending).rejects.toBeInstanceOf(UnsupportedKernelLanguageError);
  });

  it('refuses work after dispose, which is idempotent', async () => {
    const { device, native } = fakeBackend();
    device.dispose();
    device.dispose();
    expect(native.released).toHaveLength(1);
    expect(() => device.allocate(4)).toThrow(DisposedError);
    expect(() => device.createStream()).toThrow(DisposedError);
    await expect(device.compile(VECTOR_ADD)).rejects.toBeInstanceOf(DisposedError);
  });

  it('releases the pipeline and rejects if disposed while compiling', async () => {
    const { device, native } = fakeBackend();
    const pending = device.compile(VECTOR_ADD);
    device.dispose();
    await expect(pending).rejects.toBeInstanceOf(DisposedError);
    expect(native.liveHandleCount()).toBe(0);
  });
});
